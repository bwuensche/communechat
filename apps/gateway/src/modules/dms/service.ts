// DM business logic (F013)
// Phase 2.8: Merged from services/chat/src/services/dm-service.ts
// Direct Messages - 1:1 and group conversations

import {
  db,
  users,
  dmConversations,
  dmParticipants,
  dmMessages,
} from "@commune/db";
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
  | "NOT_GROUP_DM";

export interface DMError {
  code: DMErrorCode;
  message: string;
}

export type DMResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: DMError };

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
    return {
      ok: false,
      error: {
        code: "NOT_PARTICIPANT",
        message: "You are not a participant in this conversation",
      },
    };
  }

  return { ok: true, value: true };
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
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        status: users.status,
      },
    })
    .from(dmParticipants)
    .innerJoin(users, eq(dmParticipants.userId, users.id))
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
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        status: users.status,
      },
    })
    .from(dmParticipants)
    .innerJoin(users, eq(dmParticipants.userId, users.id))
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
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "DM requires at least 2 participants",
        },
      };
    }

    if (allParticipantIds.length > MAX_PARTICIPANTS) {
      return {
        ok: false,
        error: {
          code: "MAX_PARTICIPANTS",
          message: `Maximum ${MAX_PARTICIPANTS} participants allowed`,
        },
      };
    }

    // Verify all users exist
    const existingUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, allParticipantIds));

    if (existingUsers.length !== allParticipantIds.length) {
      return {
        ok: false,
        error: {
          code: "USER_NOT_FOUND",
          message: "One or more users not found",
        },
      };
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
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Failed to create conversation",
        },
      };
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

    // Publish conversation:new event to all participants
    const preview = await buildConversationPreview(newConversation, creatorId);
    await publishDMConversationNew(preview, allParticipantIds);

    return { ok: true, value: conversationWithParticipants };
  } catch (error) {
    console.error("Failed to create DM conversation:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to create conversation",
      },
    };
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
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Cannot create DM with yourself",
        },
      };
    }

    // Check if target user exists
    const targetUser = await db.query.users.findFirst({
      where: eq(users.id, targetUserId),
    });

    if (!targetUser) {
      return {
        ok: false,
        error: { code: "USER_NOT_FOUND", message: "User not found" },
      };
    }

    // Find existing 1:1 conversation between these two users
    // A 1:1 DM is a non-group conversation where both users are participants
    const userConversations = await db
      .select({ conversationId: dmParticipants.conversationId })
      .from(dmParticipants)
      .where(eq(dmParticipants.userId, userId));

    const userConversationIds = userConversations.map((c) => c.conversationId);

    if (userConversationIds.length > 0) {
      // Find conversations that are:
      // 1. Not group DMs
      // 2. Have exactly 2 participants
      // 3. Include the target user
      for (const conversationId of userConversationIds) {
        const conversation = await db.query.dmConversations.findFirst({
          where: and(
            eq(dmConversations.id, conversationId),
            eq(dmConversations.isGroup, false),
          ),
        });

        if (!conversation) continue;

        // Check if target user is also in this conversation
        const targetParticipant = await db.query.dmParticipants.findFirst({
          where: and(
            eq(dmParticipants.conversationId, conversationId),
            eq(dmParticipants.userId, targetUserId),
          ),
        });

        if (targetParticipant) {
          // Found existing DM
          return {
            ok: true,
            value: await buildConversationWithParticipants(conversation),
          };
        }
      }
    }

    // No existing DM found, create new one
    return createConversation(userId, [targetUserId]);
  } catch (error) {
    console.error("Failed to find or create DM:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to find or create DM" },
    };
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
      return {
        ok: false,
        error: {
          code: "CONVERSATION_NOT_FOUND",
          message: "Conversation not found",
        },
      };
    }

    return {
      ok: true,
      value: await buildConversationWithParticipants(conversation),
    };
  } catch (error) {
    console.error("Failed to get conversation:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to get conversation" },
    };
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
      return { ok: true, value: { conversations: [], hasMore: false } };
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

    // Build previews
    const previews = await Promise.all(
      resultConversations.map((c) => buildConversationPreview(c, userId)),
    );

    return {
      ok: true,
      value: { conversations: previews, hasMore },
    };
  } catch (error) {
    console.error("Failed to get user conversations:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to get conversations" },
    };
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
      return {
        ok: false,
        error: {
          code: "CONVERSATION_NOT_FOUND",
          message: "Conversation not found",
        },
      };
    }

    if (!conversation.isGroup) {
      return {
        ok: false,
        error: { code: "NOT_GROUP_DM", message: "Cannot rename 1:1 DM" },
      };
    }

    // Update name
    const [updated] = await db
      .update(dmConversations)
      .set({ name, updatedAt: new Date() })
      .where(eq(dmConversations.id, conversationId))
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to update name" },
      };
    }

    return {
      ok: true,
      value: await buildConversationWithParticipants(updated),
    };
  } catch (error) {
    console.error("Failed to update group name:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to update group name" },
    };
  }
}

// ============ Message Operations ============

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
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Message content cannot be empty",
        },
      };
    }

    if (content.length > MAX_MESSAGE_LENGTH) {
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters`,
        },
      };
    }

    // Check if user is participant
    const participantCheck = await checkParticipant(authorId, conversationId);
    if (!participantCheck.ok) return participantCheck;

    // Get author info
    const author = await db.query.users.findFirst({
      where: eq(users.id, authorId),
    });

    if (!author) {
      return {
        ok: false,
        error: { code: "USER_NOT_FOUND", message: "Author not found" },
      };
    }

    // F015: Fetch link previews (with timeout protection)
    let linkPreviews: LinkPreview[] | null = null;
    try {
      linkPreviews = await fetchPreviewsForMessage(content.trim());
    } catch (error) {
      console.error("Failed to fetch link previews:", error);
      // Continue without previews
    }

    // Create message with link previews
    const [newMessage] = await db
      .insert(dmMessages)
      .values({
        conversationId,
        authorId,
        content: content.trim(),
        linkPreviews: linkPreviews, // F015: Store previews in DB
      })
      .returning();

    if (!newMessage) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create message" },
      };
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

    return {
      ok: true,
      value: { message: messageWithAuthor, participantIds },
    };
  } catch (error) {
    console.error("Failed to send DM message:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to send message" },
    };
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
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(dmMessages)
      .innerJoin(users, eq(dmMessages.authorId, users.id))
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

    return {
      ok: true,
      value: { messages: publicMessages, hasMore },
    };
  } catch (error) {
    console.error("Failed to get DM messages:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to get messages" },
    };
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
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Message content cannot be empty",
        },
      };
    }

    if (content.length > MAX_MESSAGE_LENGTH) {
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters`,
        },
      };
    }

    // Get message
    const message = await db.query.dmMessages.findFirst({
      where: eq(dmMessages.id, messageId),
    });

    if (!message) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    // Check if user is the author
    if (message.authorId !== userId) {
      return {
        ok: false,
        error: {
          code: "NOT_PARTICIPANT",
          message: "You can only edit your own messages",
        },
      };
    }

    // Check if message is deleted
    if (message.deletedAt) {
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Cannot edit a deleted message",
        },
      };
    }

    // Get author info
    const author = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!author) {
      return {
        ok: false,
        error: { code: "USER_NOT_FOUND", message: "Author not found" },
      };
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
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to update message" },
      };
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

    return {
      ok: true,
      value: { message: messageWithAuthor, participantIds },
    };
  } catch (error) {
    console.error("Failed to edit DM message:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to edit message" },
    };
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
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    // Check if user is the author
    if (message.authorId !== userId) {
      return {
        ok: false,
        error: {
          code: "NOT_PARTICIPANT",
          message: "You can only delete your own messages",
        },
      };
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

    return {
      ok: true,
      value: { conversationId: message.conversationId, participantIds },
    };
  } catch (error) {
    console.error("Failed to delete DM message:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to delete message" },
    };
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
      return {
        ok: false,
        error: {
          code: "CONVERSATION_NOT_FOUND",
          message: "Conversation not found",
        },
      };
    }

    if (!conversation.isGroup) {
      return {
        ok: false,
        error: {
          code: "NOT_GROUP_DM",
          message: "Cannot add participants to 1:1 DM",
        },
      };
    }

    // Check if user exists
    const userToAdd = await db.query.users.findFirst({
      where: eq(users.id, userIdToAdd),
    });

    if (!userToAdd) {
      return {
        ok: false,
        error: { code: "USER_NOT_FOUND", message: "User not found" },
      };
    }

    // Check if already a participant
    const existingParticipant = await db.query.dmParticipants.findFirst({
      where: and(
        eq(dmParticipants.conversationId, conversationId),
        eq(dmParticipants.userId, userIdToAdd),
      ),
    });

    if (existingParticipant) {
      return {
        ok: false,
        error: {
          code: "ALREADY_EXISTS",
          message: "User is already a participant",
        },
      };
    }

    // Check max participants
    const currentParticipants = await db
      .select({ count: sql<number>`count(*)` })
      .from(dmParticipants)
      .where(eq(dmParticipants.conversationId, conversationId));

    if ((currentParticipants[0]?.count || 0) >= MAX_PARTICIPANTS) {
      return {
        ok: false,
        error: {
          code: "MAX_PARTICIPANTS",
          message: `Maximum ${MAX_PARTICIPANTS} participants allowed`,
        },
      };
    }

    // Add participant
    await db.insert(dmParticipants).values({
      conversationId,
      userId: userIdToAdd,
    });

    return {
      ok: true,
      value: await buildConversationWithParticipants(conversation),
    };
  } catch (error) {
    console.error("Failed to add participant:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to add participant" },
    };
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
      return {
        ok: false,
        error: {
          code: "CONVERSATION_NOT_FOUND",
          message: "Conversation not found",
        },
      };
    }

    if (!conversation.isGroup) {
      return {
        ok: false,
        error: { code: "NOT_GROUP_DM", message: "Cannot leave 1:1 DM" },
      };
    }

    // Can only remove yourself (leave) or if you're the creator
    if (removerId !== userIdToRemove && removerId !== conversation.creatorId) {
      return {
        ok: false,
        error: {
          code: "NOT_PARTICIPANT",
          message: "Only the group creator can remove others",
        },
      };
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

    return {
      ok: true,
      value: { left: removerId === userIdToRemove },
    };
  } catch (error) {
    console.error("Failed to remove participant:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to remove participant" },
    };
  }
}
