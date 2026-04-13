// DM business logic (F013)
// Phase 2.8: Merged from services/chat/src/services/dm-service.ts
// Direct Messages - 1:1 and group conversations

import {
  db,
  actors,
  dmConversations,
  dmParticipants,
  dmMessages,
} from "@commune/db";
import {
  lookupMessageNonce,
  assertNonceInsert,
  logNonceContentMismatch,
  NonceRaceError,
} from "../../platform/nonceDedup";
import { getLogger } from "@commune/utils/logger";
import type {
  DMConversationRecord,
  DMParticipantRecord,
  DMMessageRecord,
} from "@commune/db";
import { eq, and, lt, gt, desc, sql, inArray } from "drizzle-orm";
import type {
  DMConversationPreview,
  DMConversationWithParticipants,
  DMMessageWithAuthor,
  DMParticipantWithUser,
  PresenceStatus,
  ReactionSummary,
  Attachment,
  LinkPreview,
} from "@commune/types";
import {
  publishDMMessageNew,
  publishDMMessageUpdated,
  publishDMMessageDeleted,
  publishDMConversationNew,
} from "./dm-pubsub";
import { getDMReactionsForMessages } from "../reactions/dm-service";
import { fetchPreviewsForMessage } from "../messages/link-preview-service";
import { type Result, ok, err } from "../../platform/result";
import type { MetricsCounter } from "@commune/gateway-shared";

const log = getLogger(["commune", "gateway", "dms"]);

let dmsCounter: MetricsCounter | null = null;
export function setDmsMetrics(c: MetricsCounter) {
  dmsCounter = c;
}

// Error types
export type DMErrorCode =
  | "NOT_PARTICIPANT"
  | "CONVERSATION_NOT_FOUND"
  | "MESSAGE_NOT_FOUND"
  | "USER_NOT_FOUND"
  | "INVALID_INPUT"
  | "MAX_PARTICIPANTS"
  | "ALREADY_EXISTS"
  | "CANNOT_REMOVE_SELF"
  | "NOT_GROUP_DM"
  | "PERMISSION_DENIED";

export type DMResult<T> = Result<T, DMErrorCode>;

// Constants
const MAX_PARTICIPANTS = 10;
const MIN_PARTICIPANTS = 2;
const MAX_MESSAGE_LENGTH = 2000;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

// ============ Permission Helpers ============

/**
 * Check if a user is a participant in a conversation
 */
export async function checkParticipant(
  userId: string,
  conversationId: string,
): Promise<DMResult<true>> {
  const participant = await db.query.dmParticipants.findFirst({
    where: and(
      eq(dmParticipants.conversationId, conversationId),
      eq(dmParticipants.userId, userId),
    ),
  });

  if (!participant) {
    return err(
      "NOT_PARTICIPANT",
      "You are not a participant in this conversation",
    );
  }

  return ok(true);
}

/**
 * Get participant IDs for a conversation (for broadcasting)
 */
export async function getParticipantIds(
  conversationId: string,
): Promise<string[]> {
  const participants = await db
    .select({ userId: dmParticipants.userId })
    .from(dmParticipants)
    .where(eq(dmParticipants.conversationId, conversationId));

  return participants.map((p) => p.userId);
}

// ============ Data Transformation Helpers ============

function messageToPublic(
  record: DMMessageRecord,
  author: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  },
  attachments: Attachment[] = [],
  reactions: ReactionSummary[] = [],
  linkPreviews?: LinkPreview[] | null,
): DMMessageWithAuthor {
  return {
    id: record.id,
    conversationId: record.conversationId,
    authorId: record.authorId,
    content: record.deletedAt ? "[deleted]" : record.content,
    editedAt: record.editedAt,
    deletedAt: record.deletedAt,
    createdAt: record.createdAt,
    author: {
      id: author.id,
      username: author.username,
      displayName: author.displayName || author.username,
      avatarUrl: author.avatarUrl,
    },
    attachments: record.deletedAt ? [] : attachments,
    reactions: record.deletedAt ? [] : reactions,
    // F015: Include link previews from DB or passed value
    linkPreviews: record.deletedAt
      ? undefined
      : linkPreviews || record.linkPreviews || undefined,
  };
}

async function buildConversationPreview(
  conversation: DMConversationRecord,
  currentUserId: string,
): Promise<DMConversationPreview> {
  // Get participants with user info
  const participantsData = await db
    .select({
      participant: dmParticipants,
      user: {
        id: actors.id,
        username: actors.username,
        displayName: actors.displayName,
        avatarUrl: actors.avatarUrl,
        status: actors.status,
      },
    })
    .from(dmParticipants)
    .innerJoin(actors, eq(dmParticipants.userId, actors.id))
    .where(eq(dmParticipants.conversationId, conversation.id));

  // Count unread messages
  const currentUserParticipant = participantsData.find(
    (p) => p.participant.userId === currentUserId,
  );
  let unreadCount = 0;
  if (currentUserParticipant?.participant.lastReadAt) {
    const unread = await db
      .select({ count: sql<number>`count(*)` })
      .from(dmMessages)
      .where(
        and(
          eq(dmMessages.conversationId, conversation.id),
          gt(
            dmMessages.createdAt,
            currentUserParticipant.participant.lastReadAt,
          ),
        ),
      );
    unreadCount = unread[0]?.count || 0;
  }

  return {
    id: conversation.id,
    isGroup: conversation.isGroup,
    name: conversation.name,
    iconUrl: conversation.iconUrl,
    creatorId: conversation.creatorId,
    lastMessageAt: conversation.lastMessageAt,
    lastMessagePreview: conversation.lastMessagePreview,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    participants: participantsData.map((p) => ({
      id: p.user.id,
      username: p.user.username,
      displayName: p.user.displayName,
      avatarUrl: p.user.avatarUrl,
      status: (p.user.status || "offline") as PresenceStatus,
    })),
    unreadCount,
  };
}

async function buildConversationWithParticipants(
  conversation: DMConversationRecord,
): Promise<DMConversationWithParticipants> {
  const participantsData = await db
    .select({
      participant: dmParticipants,
      user: {
        id: actors.id,
        username: actors.username,
        displayName: actors.displayName,
        avatarUrl: actors.avatarUrl,
        status: actors.status,
      },
    })
    .from(dmParticipants)
    .innerJoin(actors, eq(dmParticipants.userId, actors.id))
    .where(eq(dmParticipants.conversationId, conversation.id));

  const participants: DMParticipantWithUser[] = participantsData.map((p) => ({
    conversationId: p.participant.conversationId,
    userId: p.participant.userId,
    joinedAt: p.participant.joinedAt,
    lastReadAt: p.participant.lastReadAt,
    mutedUntil: p.participant.mutedUntil,
    user: {
      id: p.user.id,
      username: p.user.username,
      displayName: p.user.displayName,
      avatarUrl: p.user.avatarUrl,
      status: (p.user.status || "offline") as PresenceStatus,
    },
  }));

  return {
    id: conversation.id,
    isGroup: conversation.isGroup,
    name: conversation.name,
    iconUrl: conversation.iconUrl,
    creatorId: conversation.creatorId,
    lastMessageAt: conversation.lastMessageAt,
    lastMessagePreview: conversation.lastMessagePreview,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    participants,
  };
}

// ============ Conversation Operations ============

/**
 * Create a new DM conversation
 */
export async function createConversation(
  creatorId: string,
  participantIds: string[],
  name?: string,
): Promise<DMResult<DMConversationWithParticipants>> {
  try {
    // Validate participant count
    const allParticipantIds = [...new Set([creatorId, ...participantIds])];

    if (allParticipantIds.length < MIN_PARTICIPANTS) {
      return err("INVALID_INPUT", "DM requires at least 2 participants");
    }

    if (allParticipantIds.length > MAX_PARTICIPANTS) {
      return err(
        "MAX_PARTICIPANTS",
        `Maximum ${MAX_PARTICIPANTS} participants allowed`,
      );
    }

    // Verify all users exist
    const existingUsers = await db
      .select({ id: actors.id })
      .from(actors)
      .where(inArray(actors.id, allParticipantIds));

    if (existingUsers.length !== allParticipantIds.length) {
      return err("USER_NOT_FOUND", "One or more users not found");
    }

    const isGroup = allParticipantIds.length > 2;

    // Create conversation
    const [newConversation] = await db
      .insert(dmConversations)
      .values({
        isGroup,
        name: isGroup ? name || null : null,
        creatorId,
      })
      .returning();

    if (!newConversation) {
      return err("INVALID_INPUT", "Failed to create conversation");
    }

    // Add all participants
    await db.insert(dmParticipants).values(
      allParticipantIds.map((userId) => ({
        conversationId: newConversation.id,
        userId,
      })),
    );

    const conversationWithParticipants =
      await buildConversationWithParticipants(newConversation);

    // Build preview from already-loaded data (avoid re-querying participants)
    const preview: DMConversationPreview = {
      id: newConversation.id,
      isGroup: newConversation.isGroup,
      name: newConversation.name,
      iconUrl: newConversation.iconUrl,
      creatorId: newConversation.creatorId,
      lastMessageAt: newConversation.lastMessageAt,
      lastMessagePreview: newConversation.lastMessagePreview,
      createdAt: newConversation.createdAt,
      updatedAt: newConversation.updatedAt,
      participants: conversationWithParticipants.participants.map((p) => ({
        id: p.user.id,
        username: p.user.username,
        displayName: p.user.displayName,
        avatarUrl: p.user.avatarUrl,
        status: p.user.status,
      })),
      unreadCount: 0, // New conversation has no unread messages
    };
    await publishDMConversationNew(preview, allParticipantIds);

    return ok(conversationWithParticipants);
  } catch (error) {
    log.error("Failed to create DM conversation", { error });
    return err("INVALID_INPUT", "Failed to create conversation");
  }
}

/**
 * Find existing 1:1 DM or create new one
 */
export async function findOrCreateDM(
  userId: string,
  targetUserId: string,
): Promise<DMResult<DMConversationWithParticipants>> {
  try {
    if (userId === targetUserId) {
      return err("INVALID_INPUT", "Cannot create DM with yourself");
    }

    // Check if target user exists
    const targetUser = await db.query.actors.findFirst({
      where: eq(actors.id, targetUserId),
    });

    if (!targetUser) {
      return err("USER_NOT_FOUND", "User not found");
    }

    // Find existing 1:1 conversation between these two users in a single query:
    // join the user's participations → non-group conversations → target user's participations
    const existing = await db
      .select({ conversation: dmConversations })
      .from(dmParticipants)
      .innerJoin(
        dmConversations,
        and(
          eq(dmParticipants.conversationId, dmConversations.id),
          eq(dmConversations.isGroup, false),
        ),
      )
      .where(eq(dmParticipants.userId, userId))
      .innerJoin(
        sql`dm_participants AS dp2`,
        sql`dp2.conversation_id = ${dmConversations.id} AND dp2.user_id = ${targetUserId}`,
      )
      .limit(1);

    if (existing.length > 0 && existing[0]) {
      return ok(
        await buildConversationWithParticipants(existing[0].conversation),
      );
    }

    // No existing DM found, create new one
    return createConversation(userId, [targetUserId]);
  } catch (error) {
    log.error("Failed to find or create DM", { error });
    return err("INVALID_INPUT", "Failed to find or create DM");
  }
}

/**
 * Get conversation by ID
 */
export async function getConversation(
  conversationId: string,
  userId: string,
): Promise<DMResult<DMConversationWithParticipants>> {
  try {
    // Check if user is participant
    const participantCheck = await checkParticipant(userId, conversationId);
    if (!participantCheck.ok) return participantCheck;

    const conversation = await db.query.dmConversations.findFirst({
      where: eq(dmConversations.id, conversationId),
    });

    if (!conversation) {
      return err("CONVERSATION_NOT_FOUND", "Conversation not found");
    }

    return ok(await buildConversationWithParticipants(conversation));
  } catch (error) {
    log.error("Failed to get conversation", { error });
    return err("INVALID_INPUT", "Failed to get conversation");
  }
}

/**
 * Get user's DM conversations
 */
export async function getUserConversations(
  userId: string,
  options: { limit?: number; before?: string } = {},
): Promise<
  DMResult<{ conversations: DMConversationPreview[]; hasMore: boolean }>
> {
  const limit = Math.min(options.limit || DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

  try {
    // Get conversation IDs for this user
    const userParticipations = await db
      .select({ conversationId: dmParticipants.conversationId })
      .from(dmParticipants)
      .where(eq(dmParticipants.userId, userId));

    if (userParticipations.length === 0) {
      return ok({ conversations: [], hasMore: false });
    }

    const conversationIds = userParticipations.map((p) => p.conversationId);

    // Build query conditions
    const conditions = [inArray(dmConversations.id, conversationIds)];

    // Cursor pagination by lastMessageAt
    if (options.before) {
      const beforeConversation = await db.query.dmConversations.findFirst({
        where: eq(dmConversations.id, options.before),
      });
      if (beforeConversation?.lastMessageAt) {
        conditions.push(
          lt(dmConversations.lastMessageAt, beforeConversation.lastMessageAt),
        );
      }
    }

    // Fetch conversations (limit + 1 to check hasMore)
    const fetchLimit = limit + 1;
    const conversations = await db
      .select()
      .from(dmConversations)
      .where(and(...conditions))
      .orderBy(desc(dmConversations.lastMessageAt))
      .limit(fetchLimit);

    const hasMore = conversations.length > limit;
    const resultConversations = hasMore
      ? conversations.slice(0, limit)
      : conversations;

    // Batch-load participants for all conversations in one query
    const conversationIdsForPreview = resultConversations.map((c) => c.id);
    const allParticipantsData = await db
      .select({
        participant: dmParticipants,
        user: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
          status: actors.status,
        },
      })
      .from(dmParticipants)
      .innerJoin(actors, eq(dmParticipants.userId, actors.id))
      .where(inArray(dmParticipants.conversationId, conversationIdsForPreview));

    // Group participants by conversation
    const participantsByConversation = new Map<
      string,
      typeof allParticipantsData
    >();
    for (const p of allParticipantsData) {
      const convId = p.participant.conversationId;
      const list = participantsByConversation.get(convId) || [];
      list.push(p);
      participantsByConversation.set(convId, list);
    }

    // Batch-load unread counts: one query for all conversations
    const lastReadByConversation = new Map<string, Date | null>();
    for (const p of allParticipantsData) {
      if (p.participant.userId === userId) {
        lastReadByConversation.set(
          p.participant.conversationId,
          p.participant.lastReadAt,
        );
      }
    }

    // Build unread counts in bulk using a single query with CASE WHEN
    const conversationsWithLastRead = conversationIdsForPreview.filter((id) =>
      lastReadByConversation.get(id),
    );
    const unreadCountMap = new Map<string, number>();

    if (conversationsWithLastRead.length > 0) {
      const unreadRows = await db
        .select({
          conversationId: dmMessages.conversationId,
          count: sql<number>`count(*)`,
        })
        .from(dmMessages)
        .where(
          and(
            inArray(dmMessages.conversationId, conversationsWithLastRead),
            sql`${dmMessages.createdAt} > ANY(
              SELECT dp.last_read_at FROM dm_participants dp
              WHERE dp.conversation_id = ${dmMessages.conversationId}
              AND dp.user_id = ${userId}
            )`,
          ),
        )
        .groupBy(dmMessages.conversationId);

      for (const row of unreadRows) {
        unreadCountMap.set(row.conversationId, row.count);
      }
    }

    // Build previews without extra queries
    const previews: DMConversationPreview[] = resultConversations.map((c) => {
      const participantsForConv = participantsByConversation.get(c.id) || [];
      return {
        id: c.id,
        isGroup: c.isGroup,
        name: c.name,
        iconUrl: c.iconUrl,
        creatorId: c.creatorId,
        lastMessageAt: c.lastMessageAt,
        lastMessagePreview: c.lastMessagePreview,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        participants: participantsForConv.map((p) => ({
          id: p.user.id,
          username: p.user.username,
          displayName: p.user.displayName,
          avatarUrl: p.user.avatarUrl,
          status: (p.user.status || "offline") as PresenceStatus,
        })),
        unreadCount: unreadCountMap.get(c.id) || 0,
      };
    });

    return ok({ conversations: previews, hasMore });
  } catch (error) {
    log.error("Failed to get user conversations", { error });
    return err("INVALID_INPUT", "Failed to get conversations");
  }
}

/**
 * Update group DM name
 */
export async function updateGroupName(
  conversationId: string,
  userId: string,
  name: string,
): Promise<DMResult<DMConversationWithParticipants>> {
  try {
    // Check if user is participant
    const participantCheck = await checkParticipant(userId, conversationId);
    if (!participantCheck.ok) return participantCheck;

    const conversation = await db.query.dmConversations.findFirst({
      where: eq(dmConversations.id, conversationId),
    });

    if (!conversation) {
      return err("CONVERSATION_NOT_FOUND", "Conversation not found");
    }

    if (!conversation.isGroup) {
      return err("NOT_GROUP_DM", "Cannot rename 1:1 DM");
    }

    // Update name
    const [updated] = await db
      .update(dmConversations)
      .set({ name, updatedAt: new Date() })
      .where(eq(dmConversations.id, conversationId))
      .returning();

    if (!updated) {
      return err("INVALID_INPUT", "Failed to update name");
    }

    return ok(await buildConversationWithParticipants(updated));
  } catch (error) {
    log.error("Failed to update group name", { error });
    return err("INVALID_INPUT", "Failed to update group name");
  }
}

// ============ Message Operations ============

/**
 * Fetch a stored DM message row by ID and build the public view for return
 * from a nonce retry-hit path. F062.
 */
async function fetchStoredDmMessageForReturn(messageId: string): Promise<{
  record: DMMessageRecord;
  publicView: DMMessageWithAuthor;
} | null> {
  const record = await db.query.dmMessages.findFirst({
    where: eq(dmMessages.id, messageId),
  });
  if (!record) return null;
  const author = await db.query.actors.findFirst({
    where: eq(actors.id, record.authorId),
  });
  if (!author) return null;
  const publicView = messageToPublic(
    record,
    author,
    [],
    [],
    record.linkPreviews,
  );
  return { record, publicView };
}

/**
 * Send a DM message
 */
export async function sendDMMessage(
  conversationId: string,
  authorId: string,
  content: string,
  nonce?: string,
  fileIds?: string[],
): Promise<
  DMResult<{ message: DMMessageWithAuthor; participantIds: string[] }>
> {
  try {
    // Validate content
    if (!content || content.trim().length === 0) {
      return err("INVALID_INPUT", "Message content cannot be empty");
    }

    if (content.length > MAX_MESSAGE_LENGTH) {
      return err(
        "INVALID_INPUT",
        `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters`,
      );
    }

    // Check if user is participant
    const participantCheck = await checkParticipant(authorId, conversationId);
    if (!participantCheck.ok) return participantCheck;

    // F062: nonce idempotency pre-check. On hit, return the stored row
    // and skip all the expensive work. See messages/service.ts for the
    // full rationale.
    if (nonce) {
      const lookup = await lookupMessageNonce({
        scopeType: "dm",
        scopeId: conversationId,
        authorId,
        nonce,
      });
      if (lookup.kind === "hit" && lookup.messageId) {
        const stored = await fetchStoredDmMessageForReturn(lookup.messageId);
        if (stored) {
          logNonceContentMismatch(log, {
            nonce,
            scopeType: "dm",
            scopeId: conversationId,
            storedContent: stored.record.content,
            incomingContent: content.trim(),
          });
          const participantIds = await getParticipantIds(conversationId);
          return ok({ message: stored.publicView, participantIds });
        }
      }
    }

    // Get author info
    const author = await db.query.actors.findFirst({
      where: eq(actors.id, authorId),
    });

    if (!author) {
      return err("USER_NOT_FOUND", "Author not found");
    }

    // F015: Fetch link previews (with timeout protection)
    let linkPreviews: LinkPreview[] | null = null;
    try {
      linkPreviews = await fetchPreviewsForMessage(content.trim());
    } catch (error) {
      log.error("Failed to fetch link previews", { error });
      // Continue without previews
    }

    // Create message with link previews.
    // F062 dual-path: without nonce, plain insert (no tx overhead). With
    // nonce, wrap in a transaction so a unique-constraint race rolls back
    // the message insert.
    let newMessage: DMMessageRecord | undefined;
    if (!nonce) {
      const [created] = await db
        .insert(dmMessages)
        .values({
          conversationId,
          authorId,
          content: content.trim(),
          linkPreviews: linkPreviews, // F015
        })
        .returning();
      newMessage = created;
    } else {
      try {
        newMessage = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(dmMessages)
            .values({
              conversationId,
              authorId,
              content: content.trim(),
              linkPreviews: linkPreviews,
            })
            .returning();
          if (!created) {
            throw new Error("Failed to create DM message row");
          }
          await assertNonceInsert(tx, {
            scopeType: "dm",
            scopeId: conversationId,
            authorId,
            nonce,
            messageId: created.id,
          });
          return created;
        });
      } catch (txError) {
        if (txError instanceof NonceRaceError) {
          const winnerLookup = await lookupMessageNonce({
            scopeType: "dm",
            scopeId: conversationId,
            authorId,
            nonce,
          });
          if (winnerLookup.kind === "hit" && winnerLookup.messageId) {
            const stored = await fetchStoredDmMessageForReturn(
              winnerLookup.messageId,
            );
            if (stored) {
              logNonceContentMismatch(log, {
                nonce,
                scopeType: "dm",
                scopeId: conversationId,
                storedContent: stored.record.content,
                incomingContent: content.trim(),
              });
              const participantIds = await getParticipantIds(conversationId);
              return ok({ message: stored.publicView, participantIds });
            }
          }
          return err("INVALID_INPUT", "Nonce race resolution failed — retry");
        }
        throw txError;
      }
    }

    if (!newMessage) {
      return err("INVALID_INPUT", "Failed to create message");
    }

    // Update conversation last message
    const preview = content.trim().substring(0, 100);
    await db
      .update(dmConversations)
      .set({
        lastMessageAt: newMessage.createdAt,
        lastMessagePreview: preview,
        updatedAt: new Date(),
      })
      .where(eq(dmConversations.id, conversationId));

    // TODO: Handle file attachments when dm-file-service is implemented
    const attachments: Attachment[] = [];

    const messageWithAuthor = messageToPublic(
      newMessage,
      author,
      attachments,
      [],
      linkPreviews,
    );

    // Get participant IDs for broadcasting
    const participantIds = await getParticipantIds(conversationId);

    // Publish message:new event
    await publishDMMessageNew(
      conversationId,
      participantIds,
      messageWithAuthor,
      nonce,
    );

    dmsCounter?.inc({ type: "message" });

    return ok({ message: messageWithAuthor, participantIds });
  } catch (error) {
    log.error("Failed to send DM message", { error });
    return err("INVALID_INPUT", "Failed to send message");
  }
}

/**
 * Get messages in a conversation
 */
export async function getDMMessages(
  conversationId: string,
  userId: string,
  options: { limit?: number; before?: string; after?: string } = {},
): Promise<DMResult<{ messages: DMMessageWithAuthor[]; hasMore: boolean }>> {
  const limit = Math.min(options.limit || DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

  try {
    // Check if user is participant
    const participantCheck = await checkParticipant(userId, conversationId);
    if (!participantCheck.ok) return participantCheck;

    // Build query conditions
    const conditions = [eq(dmMessages.conversationId, conversationId)];

    // Cursor pagination
    if (options.before) {
      const beforeMessage = await db.query.dmMessages.findFirst({
        where: eq(dmMessages.id, options.before),
      });
      if (beforeMessage) {
        conditions.push(lt(dmMessages.createdAt, beforeMessage.createdAt));
      }
    }

    // Fetch messages with author info (limit + 1 to check hasMore)
    const fetchLimit = limit + 1;
    const messageRecords = await db
      .select({
        message: dmMessages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
      })
      .from(dmMessages)
      .innerJoin(actors, eq(dmMessages.authorId, actors.id))
      .where(and(...conditions))
      .orderBy(desc(dmMessages.createdAt))
      .limit(fetchLimit);

    const hasMore = messageRecords.length > limit;
    const resultMessages = hasMore
      ? messageRecords.slice(0, limit)
      : messageRecords;

    // Batch load reactions
    const messageIds = resultMessages.map((r) => r.message.id);
    const reactionsMap = await getDMReactionsForMessages(messageIds, userId);

    // TODO: Batch load attachments when dm-file-service is implemented
    const attachmentsMap = new Map<string, Attachment[]>();

    // Transform to public type (reverse to get oldest first)
    const publicMessages = resultMessages
      .map((record) =>
        messageToPublic(
          record.message,
          record.author,
          attachmentsMap.get(record.message.id) || [],
          reactionsMap.get(record.message.id) || [],
        ),
      )
      .reverse();

    // Update last read timestamp
    await db
      .update(dmParticipants)
      .set({ lastReadAt: new Date() })
      .where(
        and(
          eq(dmParticipants.conversationId, conversationId),
          eq(dmParticipants.userId, userId),
        ),
      );

    return ok({ messages: publicMessages, hasMore });
  } catch (error) {
    log.error("Failed to get DM messages", { error });
    return err("INVALID_INPUT", "Failed to get messages");
  }
}

/**
 * Edit a DM message
 */
export async function editDMMessage(
  messageId: string,
  userId: string,
  content: string,
): Promise<
  DMResult<{ message: DMMessageWithAuthor; participantIds: string[] }>
> {
  try {
    // Validate content
    if (!content || content.trim().length === 0) {
      return err("INVALID_INPUT", "Message content cannot be empty");
    }

    if (content.length > MAX_MESSAGE_LENGTH) {
      return err(
        "INVALID_INPUT",
        `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters`,
      );
    }

    // Get message
    const message = await db.query.dmMessages.findFirst({
      where: eq(dmMessages.id, messageId),
    });

    if (!message) {
      return err("MESSAGE_NOT_FOUND", "Message not found");
    }

    // Check if user is the author
    if (message.authorId !== userId) {
      return err("NOT_PARTICIPANT", "You can only edit your own messages");
    }

    // Check if message is deleted
    if (message.deletedAt) {
      return err("INVALID_INPUT", "Cannot edit a deleted message");
    }

    // Get author info
    const author = await db.query.actors.findFirst({
      where: eq(actors.id, userId),
    });

    if (!author) {
      return err("USER_NOT_FOUND", "Author not found");
    }

    // Update message
    const [updated] = await db
      .update(dmMessages)
      .set({
        content: content.trim(),
        editedAt: new Date(),
      })
      .where(eq(dmMessages.id, messageId))
      .returning();

    if (!updated) {
      return err("INVALID_INPUT", "Failed to update message");
    }

    const messageWithAuthor = messageToPublic(updated, author, [], []);

    // Get participant IDs for broadcasting
    const participantIds = await getParticipantIds(message.conversationId);

    // Publish message:updated event
    await publishDMMessageUpdated(
      message.conversationId,
      participantIds,
      messageWithAuthor,
    );

    return ok({ message: messageWithAuthor, participantIds });
  } catch (error) {
    log.error("Failed to edit DM message", { error });
    return err("INVALID_INPUT", "Failed to edit message");
  }
}

/**
 * Delete a DM message (soft delete)
 */
export async function deleteDMMessage(
  messageId: string,
  userId: string,
): Promise<DMResult<{ conversationId: string; participantIds: string[] }>> {
  try {
    // Get message
    const message = await db.query.dmMessages.findFirst({
      where: eq(dmMessages.id, messageId),
    });

    if (!message) {
      return err("MESSAGE_NOT_FOUND", "Message not found");
    }

    // Check if user is the author
    if (message.authorId !== userId) {
      return err("NOT_PARTICIPANT", "You can only delete your own messages");
    }

    // Soft delete
    await db
      .update(dmMessages)
      .set({ deletedAt: new Date() })
      .where(eq(dmMessages.id, messageId));

    // Get participant IDs for broadcasting
    const participantIds = await getParticipantIds(message.conversationId);

    // Publish message:deleted event
    await publishDMMessageDeleted(
      message.conversationId,
      participantIds,
      messageId,
    );

    return ok({ conversationId: message.conversationId, participantIds });
  } catch (error) {
    log.error("Failed to delete DM message", { error });
    return err("INVALID_INPUT", "Failed to delete message");
  }
}

// ============ Group DM Participant Management ============

/**
 * Add a participant to a group DM
 */
export async function addParticipant(
  conversationId: string,
  adderId: string,
  userIdToAdd: string,
): Promise<DMResult<DMConversationWithParticipants>> {
  try {
    // Check if adder is participant
    const participantCheck = await checkParticipant(adderId, conversationId);
    if (!participantCheck.ok) return participantCheck;

    // Get conversation
    const conversation = await db.query.dmConversations.findFirst({
      where: eq(dmConversations.id, conversationId),
    });

    if (!conversation) {
      return err("CONVERSATION_NOT_FOUND", "Conversation not found");
    }

    if (!conversation.isGroup) {
      return err("NOT_GROUP_DM", "Cannot add participants to 1:1 DM");
    }

    // Only the group DM creator can add participants
    if (adderId !== conversation.creatorId) {
      return err(
        "PERMISSION_DENIED",
        "Only the group creator can add participants",
      );
    }

    // Check if user exists
    const userToAdd = await db.query.actors.findFirst({
      where: eq(actors.id, userIdToAdd),
    });

    if (!userToAdd) {
      return err("USER_NOT_FOUND", "User not found");
    }

    // Check if already a participant
    const existingParticipant = await db.query.dmParticipants.findFirst({
      where: and(
        eq(dmParticipants.conversationId, conversationId),
        eq(dmParticipants.userId, userIdToAdd),
      ),
    });

    if (existingParticipant) {
      return err("ALREADY_EXISTS", "User is already a participant");
    }

    // Check max participants
    const currentParticipants = await db
      .select({ count: sql<number>`count(*)` })
      .from(dmParticipants)
      .where(eq(dmParticipants.conversationId, conversationId));

    if ((currentParticipants[0]?.count || 0) >= MAX_PARTICIPANTS) {
      return err(
        "MAX_PARTICIPANTS",
        `Maximum ${MAX_PARTICIPANTS} participants allowed`,
      );
    }

    // Add participant
    await db.insert(dmParticipants).values({
      conversationId,
      userId: userIdToAdd,
    });

    return ok(await buildConversationWithParticipants(conversation));
  } catch (error) {
    log.error("Failed to add participant", { error });
    return err("INVALID_INPUT", "Failed to add participant");
  }
}

/**
 * Remove a participant from a group DM (or leave)
 */
export async function removeParticipant(
  conversationId: string,
  removerId: string,
  userIdToRemove: string,
): Promise<DMResult<{ left: boolean }>> {
  try {
    // Check if remover is participant
    const participantCheck = await checkParticipant(removerId, conversationId);
    if (!participantCheck.ok) return participantCheck;

    // Get conversation
    const conversation = await db.query.dmConversations.findFirst({
      where: eq(dmConversations.id, conversationId),
    });

    if (!conversation) {
      return err("CONVERSATION_NOT_FOUND", "Conversation not found");
    }

    if (!conversation.isGroup) {
      return err("NOT_GROUP_DM", "Cannot leave 1:1 DM");
    }

    // Can only remove yourself (leave) or if you're the creator
    if (removerId !== userIdToRemove && removerId !== conversation.creatorId) {
      return err("NOT_PARTICIPANT", "Only the group creator can remove others");
    }

    // Remove participant
    await db
      .delete(dmParticipants)
      .where(
        and(
          eq(dmParticipants.conversationId, conversationId),
          eq(dmParticipants.userId, userIdToRemove),
        ),
      );

    return ok({ left: removerId === userIdToRemove });
  } catch (error) {
    log.error("Failed to remove participant", { error });
    return err("INVALID_INPUT", "Failed to remove participant");
  }
}
