// Message business logic (F004a)
// Merged from Chat Service (authoritative implementation)

import { db, messages, actors, members } from "@commune/db";
import type { MessageRecord } from "@commune/db";
import { eq, and, lt, gt, desc, asc, isNull, inArray } from "drizzle-orm";
import { getLogger } from "@commune/utils/logger";
import {
  lookupMessageNonce,
  assertNonceInsert,
  logNonceContentMismatch,
  NonceRaceError,
} from "../../platform/nonceDedup";
import type { MetricsCounter } from "@commune/gateway-shared";
import {
  getChannelPermissions,
  hasPermission,
} from "../../platform/permissions";
import { logBackgroundError } from "../../platform/background-tasks";
import { createAuditLog } from "../admin/audit-service";
import { type Result, ok, err } from "../../platform/result";
import {
  getChannelWithServer as getChannelWithServerShared,
  checkChannelPerm as checkChannelPermShared,
  checkMemberAccess,
} from "../../platform/data-helpers";
import { Permissions } from "@commune/types";
import type { Attachment, ArtifactRef } from "@commune/types";
import {
  linkFilesToMessage,
  getAttachmentsForMessages,
} from "../files/service";
import { getReactionsForMessages } from "../reactions/service";
import {
  validateArtifactRefs,
  linkArtifactRefsToMessage,
  getArtifactRefsForMessages,
} from "../agents/artifact-service";
import { fetchPreviewsForMessage } from "./link-preview-service";
import { getFirstUnreadMessageId as getFirstUnread } from "../read-state/service";
import * as agentStatusService from "./agent-status-service";
import type {
  ReactionSummary,
  LinkPreview,
  ComponentMessage,
  ComponentBlock,
} from "@commune/types";
import {
  validateComponents,
  validateBlock,
  type ValidationError,
} from "./component-validation";

const log = getLogger(["commune", "gateway", "messages"]);

let messagesCounter: MetricsCounter | null = null;
export function setMessagesMetrics(c: MetricsCounter) {
  messagesCounter = c;
}

// Error types
export type MessageErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "MESSAGE_NOT_FOUND"
  | "NOT_AUTHOR"
  | "MESSAGE_DELETED"
  | "INVALID_INPUT";

export type MessageResult<T> = Result<T, MessageErrorCode>;

// Public message type with author info
export interface MessageWithAuthor {
  id: string;
  channelId: string;
  content: string;
  editedAt: Date | null;
  createdAt: Date;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  attachments: Attachment[];
  reactions: ReactionSummary[];
  linkPreviews?: LinkPreview[]; // F015
  // F016: Pin status
  pinnedAt: Date | null;
  pinnedBy: string | null;
  // F036: Mention tracking
  mentionsUserIds?: string[];
  mentionsEveryone?: boolean;
  // GenUI: Component message
  components?: ComponentMessage;
  // F058: Referenced artifacts
  artifactRefs?: ArtifactRef[];
}

/**
 * Get channel with server info (delegates to shared helper)
 */
const getChannelWithServer = getChannelWithServerShared;

/**
 * Channel permission check (delegates to shared helper)
 */
const checkChannelPerm = checkChannelPermShared;

/**
 * Transform database record to public type with author
 */
function messageToPublic(
  record: MessageRecord,
  author: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  },
  attachments: Attachment[] = [],
  reactions: ReactionSummary[] = [],
  linkPreviews?: LinkPreview[] | null,
  artifactRefs?: ArtifactRef[],
): MessageWithAuthor {
  return {
    id: record.id,
    channelId: record.channelId,
    content: record.deletedAt ? "[deleted]" : record.content,
    editedAt: record.editedAt,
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
    // F016: Include pin status
    pinnedAt: record.pinnedAt,
    pinnedBy: record.pinnedBy,
    // F036: Include mention data
    mentionsUserIds: record.deletedAt ? undefined : record.mentionsUserIds,
    mentionsEveryone: record.deletedAt ? undefined : record.mentionsEveryone,
    // GenUI: Include components
    components: record.deletedAt
      ? undefined
      : (record.components as ComponentMessage | undefined) || undefined,
    // F058: Include artifact references
    artifactRefs:
      record.deletedAt || !artifactRefs?.length ? undefined : artifactRefs,
  };
}

// ============ F062: Nonce dedup helpers ============

/**
 * Fetch a stored message row by ID and build the public view needed to
 * return it from createMessage's retry-hit or race-resolution paths.
 * Includes author lookup, attachments, reactions, and artifact refs so the
 * shape matches a freshly-created response. Returns null if the row no
 * longer exists (hard-deleted while the nonce row lingers).
 */
async function fetchStoredMessageForReturn(
  messageId: string,
): Promise<{ record: MessageRecord; publicView: MessageWithAuthor } | null> {
  const record = await db.query.messages.findFirst({
    where: eq(messages.id, messageId),
  });
  if (!record) return null;

  // Author lookup, attachments, reactions, and artifact refs are all
  // independent — fan them out in parallel. Previously the author lookup
  // ran sequentially before the other three, adding ~one DB round-trip of
  // latency to every retry-hit response.
  const [author, attachmentsMap, reactionsMap, artifactRefsMap] =
    await Promise.all([
      db.query.users.findFirst({ where: eq(actors.id, record.authorId) }),
      getAttachmentsForMessages([record.id]),
      getReactionsForMessages([record.id], record.authorId),
      getArtifactRefsForMessages([record.id]),
    ]);
  if (!author) return null;

  const publicView = messageToPublic(
    record,
    author,
    attachmentsMap.get(record.id) ?? [],
    reactionsMap.get(record.id) ?? [],
    record.linkPreviews,
    artifactRefsMap.get(record.id),
  );

  return { record, publicView };
}

// ============ Mention Extraction (F036) ============

/**
 * Extract @mentions from message content
 * Returns usernames (without @) and whether @everyone was mentioned.
 * `@all` is treated as an alias for `@everyone` (case-insensitive).
 * Exported for testing
 */
export function extractMentions(content: string): {
  usernames: string[];
  mentionsEveryone: boolean;
} {
  // Match @username patterns (alphanumeric + underscores, 1-32 chars)
  const mentionRegex = /@([a-zA-Z0-9_]{1,32})/g;
  const matches = content.matchAll(mentionRegex);

  const usernames: string[] = [];
  let mentionsEveryone = false;

  for (const match of matches) {
    const username = match[1];
    if (username) {
      const lower = username.toLowerCase();
      if (lower === "everyone" || lower === "all") {
        mentionsEveryone = true;
      } else {
        // Avoid duplicates
        if (!usernames.includes(username)) {
          usernames.push(username);
        }
      }
    }
  }

  return { usernames, mentionsEveryone };
}

/**
 * Resolve usernames to user IDs within a server context
 * Only resolves users who are members of the server
 */
async function resolveUsernamesToIds(
  usernames: string[],
  serverId: string,
): Promise<string[]> {
  if (usernames.length === 0) {
    return [];
  }

  // Find users by username who are also members of the server
  const resolvedUsers = await db
    .select({ id: actors.id })
    .from(actors)
    .innerJoin(members, eq(actors.id, members.userId))
    .where(
      and(eq(members.serverId, serverId), inArray(actors.username, usernames)),
    );

  return resolvedUsers.map((u) => u.id);
}

/**
 * Extract and resolve mentions from message content
 * Returns user IDs and whether @everyone was mentioned
 */
async function extractAndResolveMentions(
  content: string,
  serverId: string,
): Promise<{ mentionsUserIds: string[]; mentionsEveryone: boolean }> {
  const { usernames, mentionsEveryone } = extractMentions(content);
  const mentionsUserIds = await resolveUsernamesToIds(usernames, serverId);
  return { mentionsUserIds, mentionsEveryone };
}

/**
 * Apply block-level updates to a ComponentMessage by matching block IDs.
 * Shallow-merges update fields into matched blocks. Unknown IDs are silently skipped.
 */
export function applyBlockUpdates(
  components: ComponentMessage,
  updates: Array<{ id: string; [key: string]: unknown }>,
): ComponentMessage {
  const blocks = [...components.blocks];
  for (const update of updates) {
    const idx = blocks.findIndex((b) => b.id === update.id);
    if (idx === -1) continue;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- destructuring to exclude id from rest spread
    const { id: _id, ...fields } = update;
    // eslint-disable-next-line security/detect-object-injection -- idx from findIndex on own array, -1 guarded above
    blocks[idx] = { ...blocks[idx], ...fields } as ComponentBlock;
  }
  return { ...components, blocks };
}

// ============ Message Operations ============

/**
 * Create a new message
 */
export async function createMessage(
  channelId: string,
  authorId: string,
  content: string,
  fileIds?: string[],
  components?: ComponentMessage,
  artifactIds?: string[],
  nonce?: string,
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // F062: nonce idempotency pre-check. If the client supplied a nonce and
    // we already have a row for (channel, author, nonce), short-circuit
    // before doing any expensive work (perm check, previews, mentions,
    // components) and return the stored row. A retried POST is a no-op.
    if (nonce) {
      const lookup = await lookupMessageNonce({
        scopeType: "channel",
        scopeId: channelId,
        authorId,
        nonce,
      });
      if (lookup.kind === "hit" && lookup.messageId) {
        const stored = await fetchStoredMessageForReturn(lookup.messageId);
        if (stored) {
          // Content mismatch detection — a retry is expected to carry the
          // same content; a mismatch is a client bug. Log the hash diff
          // (never the raw bodies — PII), return the STORED row anyway so
          // the retry contract is honored.
          logNonceContentMismatch(log, {
            nonce,
            scopeType: "channel",
            scopeId: channelId,
            storedContent: stored.record.content,
            incomingContent: content,
          });
          return ok(stored.publicView);
        }
        // Dangling nonce row (winner message was hard-deleted) — fall
        // through to a fresh insert. The cleanup job drops orphaned rows.
      }
    }

    // Check SEND_MESSAGES permission (channel-level)
    const permCheck = await checkChannelPerm(
      authorId,
      channelId,
      Permissions.SEND_MESSAGES,
      "You do not have permission to send messages in this channel",
    );
    if (!permCheck.ok) return permCheck;

    // Check ATTACH_FILES permission if files are being uploaded
    if (fileIds && fileIds.length > 0) {
      const attachCheck = await checkChannelPerm(
        authorId,
        channelId,
        Permissions.ATTACH_FILES,
        "You do not have permission to attach files",
      );
      if (!attachCheck.ok) return attachCheck;
    }

    // F058: Validate artifact references if provided
    if (artifactIds && artifactIds.length > 0) {
      const artifactCheck = await validateArtifactRefs(
        artifactIds,
        serverId,
        authorId,
      );
      if (!artifactCheck.ok) {
        const code = artifactCheck.error.code as MessageErrorCode;
        return err(code, artifactCheck.error.message);
      }
    }

    // Get author info
    const author = await db.query.users.findFirst({
      where: eq(actors.id, authorId),
    });

    if (!author) {
      return err("INVALID_INPUT", "Author not found");
    }

    // F015: Fetch link previews (with timeout protection)
    let linkPreviews: LinkPreview[] | null = null;
    try {
      linkPreviews = await fetchPreviewsForMessage(content);
    } catch (error) {
      log.error("Failed to fetch link previews", { error });
      // Continue without previews
    }

    // F036: Extract and resolve mentions
    const { mentionsUserIds, mentionsEveryone: rawMentionsEveryone } =
      await extractAndResolveMentions(content, serverId);

    // Check MENTION_EVERYONE permission - silently strip if denied
    let mentionsEveryone = rawMentionsEveryone;
    if (mentionsEveryone) {
      const chanPermsResult = await getChannelPermissions(authorId, channelId);
      if (chanPermsResult.ok) {
        if (
          !hasPermission(chanPermsResult.value, Permissions.MENTION_EVERYONE)
        ) {
          mentionsEveryone = false;
        }
      } else {
        // If we can't check, strip the flag for safety
        mentionsEveryone = false;
      }
    }

    // GenUI: Validate components if present
    if (components) {
      const validation = validateComponents(components);
      if (!validation.ok) {
        return err(
          "INVALID_INPUT",
          `Invalid components: ${validation.errors[0]?.message}`,
        );
      }
    }

    // Create message with link previews and mentions.
    //
    // F062 dual-path: WITHOUT a nonce, we keep the original plain insert
    // (no transaction overhead, no test-mock churn — the no-nonce path is
    // the common case). WITH a nonce, we wrap the message insert + nonce
    // row insert in a single transaction so they commit atomically. A
    // unique-constraint race on the nonce row throws NonceRaceError,
    // rolling back the message insert, and we resolve by looking up the
    // winner outside the transaction.
    let newMessage: MessageRecord | undefined;

    if (!nonce) {
      const [created] = await db
        .insert(messages)
        .values({
          channelId,
          authorId,
          content,
          linkPreviews: linkPreviews, // F015: Store previews in DB
          mentionsUserIds, // F036: Store mentioned user IDs
          mentionsEveryone, // F036: Store @everyone flag
          ...(components ? { components } : {}), // GenUI
        })
        .returning();
      newMessage = created;
    } else {
      try {
        newMessage = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(messages)
            .values({
              channelId,
              authorId,
              content,
              linkPreviews: linkPreviews,
              mentionsUserIds,
              mentionsEveryone,
              ...(components ? { components } : {}),
            })
            .returning();

          if (!created) {
            throw new Error("Failed to create message row");
          }

          // Throws NonceRaceError on unique-constraint violation — the
          // surrounding transaction rolls back, so the message row is NOT
          // persisted on a race. The outer catch resolves by fetching the
          // winner via the nonce lookup.
          await assertNonceInsert(tx, {
            scopeType: "channel",
            scopeId: channelId,
            authorId,
            nonce,
            messageId: created.id,
          });

          return created;
        });
      } catch (txError) {
        if (txError instanceof NonceRaceError) {
          const winnerLookup = await lookupMessageNonce({
            scopeType: "channel",
            scopeId: channelId,
            authorId,
            nonce,
          });
          if (winnerLookup.kind === "hit" && winnerLookup.messageId) {
            const stored = await fetchStoredMessageForReturn(
              winnerLookup.messageId,
            );
            if (stored) {
              logNonceContentMismatch(log, {
                nonce,
                scopeType: "channel",
                scopeId: channelId,
                storedContent: stored.record.content,
                incomingContent: content,
              });
              return ok(stored.publicView);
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

    // Link files to message if provided
    let attachments: Attachment[] = [];
    if (fileIds && fileIds.length > 0) {
      const linkResult = await linkFilesToMessage(fileIds, newMessage.id);
      if (linkResult.ok) {
        attachments = linkResult.value;
      } else {
        log.error("Failed to link files to message", {
          error: linkResult.error,
        });
      }
    }

    // F058: Link artifact references to message if provided
    let artifactRefs: ArtifactRef[] | undefined;
    if (artifactIds && artifactIds.length > 0) {
      await linkArtifactRefsToMessage(artifactIds, newMessage.id);
      const refsMap = await getArtifactRefsForMessages([newMessage.id]);
      artifactRefs = refsMap.get(newMessage.id);
    }

    // Auto-clear agent status when an agent sends a message (fire-and-forget)
    if (author.actorType === "agent") {
      agentStatusService
        .clearStatus(channelId, authorId)
        .catch(logBackgroundError("agent-status-clear"));
    }

    // F051: Queue embedding for vector search (fire-and-forget)
    import("../embeddings/embedding-service")
      .then((mod) => mod.queueEmbedding("message", newMessage.id))
      .catch(logBackgroundError("message-embedding-queue"));

    messagesCounter?.inc({ type: "created" });

    // New messages have no reactions yet
    return ok(
      messageToPublic(
        newMessage,
        author,
        attachments,
        [],
        linkPreviews,
        artifactRefs,
      ),
    );
  } catch (error) {
    log.error("Failed to create message", { error });
    return err("INVALID_INPUT", "Failed to create message");
  }
}

/**
 * Get messages for a channel with cursor-based pagination
 * F035: Also returns firstUnreadMessageId for initial fetch (no before/after)
 */
export async function getMessages(
  channelId: string,
  userId: string,
  options: {
    limit?: number;
    before?: string;
    after?: string;
    authorId?: string;
    around?: string;
  } = {},
): Promise<
  MessageResult<{
    messages: MessageWithAuthor[];
    hasMore: boolean;
    hasPrevious?: boolean;
    firstUnreadMessageId?: string | null;
  }>
> {
  const { limit = 50, before, after, authorId, around } = options;
  const isInitialFetch = !before && !after && !around;

  try {
    // Check VIEW_CHANNELS permission (channel-level)
    const viewCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.VIEW_CHANNELS,
      "You do not have permission to view this channel",
    );
    if (!viewCheck.ok) return viewCheck;

    // "around" mode: fetch messages surrounding a target message
    if (around) {
      return getMessagesAround(channelId, userId, around, limit, authorId);
    }

    // Build query conditions
    // Exclude thread replies - they should only appear in their thread view
    const conditions = [
      eq(messages.channelId, channelId),
      isNull(messages.threadId),
    ];

    // Author filter
    if (authorId) {
      conditions.push(eq(messages.authorId, authorId));
    }

    // Cursor-based pagination
    if (before) {
      const beforeMessage = await db.query.messages.findFirst({
        where: eq(messages.id, before),
      });
      if (beforeMessage) {
        conditions.push(lt(messages.createdAt, beforeMessage.createdAt));
      }
    }

    if (after) {
      const afterMessage = await db.query.messages.findFirst({
        where: eq(messages.id, after),
      });
      if (afterMessage) {
        conditions.push(gt(messages.createdAt, afterMessage.createdAt));
      }
    }

    // Fetch messages with author info (limit + 1 to check hasMore)
    const fetchLimit = limit + 1;
    const messageRecords = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
      .where(and(...conditions))
      .orderBy(desc(messages.createdAt))
      .limit(fetchLimit);

    // Check if there are more messages
    const hasMore = messageRecords.length > limit;
    const resultMessages = hasMore
      ? messageRecords.slice(0, limit)
      : messageRecords;

    // Batch load attachments, reactions, and artifact refs for all messages
    const messageIds = resultMessages.map((r) => r.message.id);
    const [attachmentsMap, reactionsMap, artifactRefsMap] = await Promise.all([
      getAttachmentsForMessages(messageIds),
      getReactionsForMessages(messageIds, userId),
      getArtifactRefsForMessages(messageIds),
    ]);

    // Transform to public type (reverse to get oldest first)
    const publicMessages = resultMessages
      .map((record) =>
        messageToPublic(
          record.message,
          record.author,
          attachmentsMap.get(record.message.id) || [],
          reactionsMap.get(record.message.id) || [],
          undefined,
          artifactRefsMap.get(record.message.id),
        ),
      )
      .reverse();

    // F035: Get first unread message ID for initial fetch only
    let firstUnreadMessageId: string | null | undefined;
    if (isInitialFetch) {
      const unreadResult = await getFirstUnread(channelId, userId);
      if (unreadResult.ok) {
        firstUnreadMessageId = unreadResult.value;
      }
    }

    return ok({ messages: publicMessages, hasMore, firstUnreadMessageId });
  } catch (error) {
    log.error("Failed to get messages", { error });
    const errorMessage =
      error instanceof Error ? error.message : "Failed to fetch messages";
    return err("INVALID_INPUT", errorMessage);
  }
}

/**
 * Get messages around a target message (for jump-to-message)
 * Fetches half before and half after the target message's timestamp
 */
async function getMessagesAround(
  channelId: string,
  userId: string,
  aroundMessageId: string,
  limit: number,
  authorId?: string,
): Promise<
  MessageResult<{
    messages: MessageWithAuthor[];
    hasMore: boolean;
    hasPrevious?: boolean;
    firstUnreadMessageId?: string | null;
  }>
> {
  try {
    // Look up the target message's createdAt
    const targetMessage = await db.query.messages.findFirst({
      where: eq(messages.id, aroundMessageId),
    });

    if (!targetMessage) {
      return err("MESSAGE_NOT_FOUND", "Target message not found");
    }

    const half = Math.floor(limit / 2);

    // Base conditions for both queries
    const baseConditions = [
      eq(messages.channelId, channelId),
      isNull(messages.threadId),
    ];
    if (authorId) {
      baseConditions.push(eq(messages.authorId, authorId));
    }

    // Fetch messages before the target (including the target itself)
    const beforeConditions = [
      ...baseConditions,
      lt(messages.createdAt, targetMessage.createdAt),
    ];
    const beforeRecords = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
      .where(and(...beforeConditions))
      .orderBy(desc(messages.createdAt))
      .limit(half + 1); // +1 to check hasPrevious

    // Fetch messages after the target
    const afterConditions = [
      ...baseConditions,
      gt(messages.createdAt, targetMessage.createdAt),
    ];
    const afterRecords = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
      .where(and(...afterConditions))
      .orderBy(asc(messages.createdAt))
      .limit(half + 1); // +1 to check hasMore

    // Fetch the target message itself with author
    const targetRecords = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
      .where(eq(messages.id, aroundMessageId))
      .limit(1);

    // Check pagination bounds
    const hasPrevious = beforeRecords.length > half;
    const hasMore = afterRecords.length > half;

    // Trim to limit
    const trimmedBefore = hasPrevious
      ? beforeRecords.slice(0, half)
      : beforeRecords;
    const trimmedAfter = hasMore ? afterRecords.slice(0, half) : afterRecords;

    // Combine: before (reversed to chronological) + target + after
    const allRecords = [
      ...trimmedBefore.reverse(),
      ...targetRecords,
      ...trimmedAfter,
    ];

    // Batch load attachments, reactions, and artifact refs
    const messageIds = allRecords.map((r) => r.message.id);
    const [attachmentsMap, reactionsMap, artifactRefsMap] = await Promise.all([
      getAttachmentsForMessages(messageIds),
      getReactionsForMessages(messageIds, userId),
      getArtifactRefsForMessages(messageIds),
    ]);

    // Transform to public type
    const publicMessages = allRecords.map((record) =>
      messageToPublic(
        record.message,
        record.author,
        attachmentsMap.get(record.message.id) || [],
        reactionsMap.get(record.message.id) || [],
        undefined,
        artifactRefsMap.get(record.message.id),
      ),
    );

    return ok({ messages: publicMessages, hasMore, hasPrevious });
  } catch (error) {
    log.error("Failed to get messages around", { error });
    const errorMessage =
      error instanceof Error ? error.message : "Failed to fetch messages";
    return err("INVALID_INPUT", errorMessage);
  }
}

/**
 * Update a message (author only)
 */
export async function updateMessage(
  messageId: string,
  userId: string,
  content: string,
  components?: ComponentMessage,
  blockUpdates?: Array<{ id: string; [key: string]: unknown }>,
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Find message with author
    const messageRecord = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
      .where(eq(messages.id, messageId))
      .limit(1);

    const record = messageRecord[0];
    if (!record) {
      return err("MESSAGE_NOT_FOUND", "Message not found");
    }

    const { message, author } = record;

    // Check server membership before allowing edit
    const channelResult = await getChannelWithServer(message.channelId);
    if (!channelResult.ok) return channelResult;
    const memberCheck = await checkMemberAccess(
      userId,
      channelResult.value.serverId,
    );
    if (!memberCheck.ok) return err("NOT_MEMBER", memberCheck.error.message);

    // Check if message is deleted
    if (message.deletedAt) {
      return err("MESSAGE_DELETED", "Cannot edit a deleted message");
    }

    // Check if user is the author
    if (message.authorId !== userId) {
      return err("NOT_AUTHOR", "You can only edit your own messages");
    }

    // GenUI: Apply block-level updates if provided
    let finalComponents = components;
    if (blockUpdates && blockUpdates.length > 0) {
      const existingComponents = message.components as
        | ComponentMessage
        | undefined;
      if (existingComponents) {
        const merged = applyBlockUpdates(existingComponents, blockUpdates);
        // Validate each updated block individually
        for (const update of blockUpdates) {
          const block = merged.blocks.find((b) => b.id === update.id);
          if (block) {
            const blockErrors: ValidationError[] = [];
            validateBlock(block, `blockUpdates[${update.id}]`, blockErrors);
            if (blockErrors.length > 0) {
              return err(
                "INVALID_INPUT",
                `Invalid block update: ${blockErrors[0]?.message}`,
              );
            }
          }
        }
        finalComponents = merged;
      }
    }

    // GenUI: Validate components if present
    if (finalComponents) {
      const validation = validateComponents(finalComponents);
      if (!validation.ok) {
        return err(
          "INVALID_INPUT",
          `Invalid components: ${validation.errors[0]?.message}`,
        );
      }
    }

    // Update message
    const [updated] = await db
      .update(messages)
      .set({
        content,
        editedAt: new Date(),
        ...(finalComponents !== undefined
          ? { components: finalComponents }
          : {}),
      })
      .where(eq(messages.id, messageId))
      .returning();

    if (!updated) {
      return err("MESSAGE_NOT_FOUND", "Message not found");
    }

    // Get attachments, reactions, and artifact refs for the message
    const [attachmentsMap, reactionsMap, artifactRefsMap] = await Promise.all([
      getAttachmentsForMessages([messageId]),
      getReactionsForMessages([messageId], userId),
      getArtifactRefsForMessages([messageId]),
    ]);
    const attachments = attachmentsMap.get(messageId) || [];
    const reactions = reactionsMap.get(messageId) || [];
    const artifactRefs = artifactRefsMap.get(messageId);

    // F051: Re-embed on edit (fire-and-forget)
    import("../embeddings/embedding-service")
      .then((mod) => mod.queueEmbedding("message", messageId))
      .catch(logBackgroundError("message-embedding-requeue"));

    messagesCounter?.inc({ type: "updated" });

    return ok(
      messageToPublic(
        updated,
        author,
        attachments,
        reactions,
        undefined,
        artifactRefs,
      ),
    );
  } catch (error) {
    log.error("Failed to update message", { error });
    return err("INVALID_INPUT", "Failed to update message");
  }
}

/**
 * Delete a message (soft delete - author or MANAGE_MESSAGES)
 */
export async function deleteMessage(
  messageId: string,
  userId: string,
): Promise<MessageResult<{ channelId: string; serverId: string }>> {
  try {
    // Find message
    const message = await db.query.messages.findFirst({
      where: eq(messages.id, messageId),
    });

    if (!message) {
      return err("MESSAGE_NOT_FOUND", "Message not found");
    }

    // Check if already deleted
    if (message.deletedAt) {
      return err("MESSAGE_DELETED", "Message is already deleted");
    }

    // Get channel info
    const channelResult = await getChannelWithServer(message.channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check server membership before allowing any delete
    const memberCheck = await checkMemberAccess(userId, serverId);
    if (!memberCheck.ok) return err("NOT_MEMBER", memberCheck.error.message);

    // Check if user is author or has MANAGE_MESSAGES permission (channel-level)
    const isAuthor = message.authorId === userId;

    if (!isAuthor) {
      const permCheck = await checkChannelPerm(
        userId,
        message.channelId,
        Permissions.MANAGE_MESSAGES,
        "You do not have permission to manage messages",
      );
      if (!permCheck.ok) {
        return err(
          "PERMISSION_DENIED",
          "You can only delete your own messages or need MANAGE_MESSAGES permission",
        );
      }
    }

    // Soft delete message
    await db
      .update(messages)
      .set({ deletedAt: new Date() })
      .where(eq(messages.id, messageId));

    // F051: Remove embedding on delete (fire-and-forget)
    import("../embeddings/embedding-service")
      .then((mod) => mod.removeEmbedding("message", messageId))
      .catch(logBackgroundError("message-embedding-remove"));

    messagesCounter?.inc({ type: "deleted" });

    // Audit log for moderator deleting another user's message
    if (!isAuthor) {
      createAuditLog(serverId, userId, "MESSAGE_DELETE_MOD", {
        targetType: "message",
        targetId: messageId,
        changes: {
          before: { content: message.content, authorId: message.authorId },
        },
      }).catch((auditErr) => {
        log.error("Failed to write mod-delete audit log", { error: auditErr });
      });
    }

    return ok({ channelId: message.channelId, serverId });
  } catch (error) {
    log.error("Failed to delete message", { error });
    return err("INVALID_INPUT", "Failed to delete message");
  }
}

/**
 * Get a single message by ID
 */
export async function getMessage(
  messageId: string,
  userId: string,
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Find message with author
    const messageRecord = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
      .where(eq(messages.id, messageId))
      .limit(1);

    const record = messageRecord[0];
    if (!record) {
      return err("MESSAGE_NOT_FOUND", "Message not found");
    }

    const { message, author } = record;

    // Check VIEW_CHANNELS permission (channel-level)
    const viewCheck = await checkChannelPerm(
      userId,
      message.channelId,
      Permissions.VIEW_CHANNELS,
      "You do not have permission to view this channel",
    );
    if (!viewCheck.ok) return viewCheck;

    // Get attachments, reactions, and artifact refs for the message
    const [attachmentsMap, reactionsMap, artifactRefsMap] = await Promise.all([
      getAttachmentsForMessages([messageId]),
      getReactionsForMessages([messageId], userId),
      getArtifactRefsForMessages([messageId]),
    ]);
    const attachments = attachmentsMap.get(messageId) || [];
    const reactions = reactionsMap.get(messageId) || [];
    const artifactRefs = artifactRefsMap.get(messageId);

    return ok(
      messageToPublic(
        message,
        author,
        attachments,
        reactions,
        undefined,
        artifactRefs,
      ),
    );
  } catch (error) {
    log.error("Failed to get message", { error });
    return err("INVALID_INPUT", "Failed to fetch message");
  }
}

/**
 * Get channel info including serverId (for WebSocket handlers and routes)
 */
export async function getChannelInfo(
  channelId: string,
): Promise<MessageResult<{ channelId: string; serverId: string }>> {
  return getChannelWithServer(channelId);
}

/**
 * Get the authorId for a message (lightweight, no permission checks).
 * Used by component-handlers to include messageAuthorId in published events.
 */
export async function getMessageAuthorId(
  messageId: string,
): Promise<MessageResult<{ authorId: string }>> {
  try {
    const record = await db.query.messages.findFirst({
      where: eq(messages.id, messageId),
      columns: { authorId: true, deletedAt: true },
    });
    if (!record || record.deletedAt) {
      return err("MESSAGE_NOT_FOUND", "Message not found");
    }
    return ok({ authorId: record.authorId });
  } catch (error) {
    log.error("Failed to get message author", { error });
    return err("INVALID_INPUT", "Failed to fetch message author");
  }
}
