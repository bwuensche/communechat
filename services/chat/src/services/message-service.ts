// Message business logic (F004a)
// Extracted to Chat Service

import { db, messages, channels, users, members } from "@commune/db";
import type { MessageRecord } from "@commune/db";
import { eq, and, lt, gt, desc, asc, isNull, inArray } from "drizzle-orm";
import {
  checkChannelPermission,
  getChannelPermissions,
  hasPermission,
} from "../lib/permissions";
import { Permissions } from "@commune/types";
import type { Attachment } from "../lib/file-client";
import {
  linkFilesToMessage as linkFilesViaGateway,
  getAttachmentsForMessages as getAttachmentsViaGateway,
} from "../lib/file-client";
import { getReactionsForMessages } from "./reaction-service";
import { fetchPreviewsForMessage } from "./link-preview-service";
import { getFirstUnreadMessageId as getFirstUnread } from "./read-state-service";
import * as agentStatusService from "./agent-status-service";
import type {
  ReactionSummary,
  LinkPreview,
  ComponentMessage,
} from "@commune/types";
import { validateComponents } from "../lib/component-validation";

// Error types
export type MessageErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "MESSAGE_NOT_FOUND"
  | "NOT_AUTHOR"
  | "MESSAGE_DELETED"
  | "INVALID_INPUT";

export interface MessageError {
  code: MessageErrorCode;
  message: string;
}

export type MessageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: MessageError };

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
}

/**
 * Get channel with server info
 */
async function getChannelWithServer(
  channelId: string,
): Promise<MessageResult<{ channelId: string; serverId: string }>> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  return {
    ok: true,
    value: { channelId: channel.id, serverId: channel.serverId },
  };
}

/**
 * Wrapper for channel permission check that converts to MessageResult type
 */
async function checkChannelPerm(
  userId: string,
  channelId: string,
  required: bigint,
  errorMessage: string,
): Promise<MessageResult<true>> {
  const result = await checkChannelPermission(
    userId,
    channelId,
    required,
    errorMessage,
  );
  if (!result.ok) {
    return {
      ok: false,
      error: { code: result.error.code, message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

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
  };
}

// ============ Mention Extraction (F036) ============

/**
 * Extract @mentions from message content
 * Returns usernames (without @) and whether @everyone was mentioned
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
      if (username.toLowerCase() === "everyone") {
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
    .select({ id: users.id })
    .from(users)
    .innerJoin(members, eq(users.id, members.userId))
    .where(
      and(eq(members.serverId, serverId), inArray(users.username, usernames)),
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
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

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

    // Get author info
    const author = await db.query.users.findFirst({
      where: eq(users.id, authorId),
    });

    if (!author) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Author not found" },
      };
    }

    // F015: Fetch link previews (with timeout protection)
    let linkPreviews: LinkPreview[] | null = null;
    try {
      linkPreviews = await fetchPreviewsForMessage(content);
    } catch (error) {
      console.error("Failed to fetch link previews:", error);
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
        return {
          ok: false,
          error: {
            code: "INVALID_INPUT",
            message: `Invalid components: ${validation.errors[0]?.message}`,
          },
        };
      }
    }

    // Create message with link previews and mentions
    const [newMessage] = await db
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

    if (!newMessage) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create message" },
      };
    }

    // Link files to message if provided (via Gateway file service)
    let attachments: Attachment[] = [];
    if (fileIds && fileIds.length > 0) {
      const linkResult = await linkFilesViaGateway(fileIds, newMessage.id);
      if (linkResult.ok && linkResult.value) {
        attachments = linkResult.value;
      } else {
        console.error("Failed to link files to message:", linkResult.error);
      }
    }

    // Auto-clear agent status when bot/agent sends a message (fire-and-forget)
    if (author.userType === "bot" || author.userType === "agent") {
      agentStatusService.clearStatus(channelId, authorId).catch(() => {});
    }

    // New messages have no reactions yet
    return {
      ok: true,
      value: messageToPublic(newMessage, author, attachments, [], linkPreviews),
    };
  } catch (error) {
    console.error("Failed to create message:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to create message" },
    };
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
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(and(...conditions))
      .orderBy(desc(messages.createdAt))
      .limit(fetchLimit);

    // Check if there are more messages
    const hasMore = messageRecords.length > limit;
    const resultMessages = hasMore
      ? messageRecords.slice(0, limit)
      : messageRecords;

    // Batch load attachments and reactions for all messages
    const messageIds = resultMessages.map((r) => r.message.id);
    const [attachmentsMap, reactionsMap] = await Promise.all([
      getAttachmentsViaGateway(messageIds),
      getReactionsForMessages(messageIds, userId),
    ]);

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

    // F035: Get first unread message ID for initial fetch only
    let firstUnreadMessageId: string | null | undefined;
    if (isInitialFetch) {
      const unreadResult = await getFirstUnread(channelId, userId);
      if (unreadResult.ok) {
        firstUnreadMessageId = unreadResult.value;
      }
    }

    return {
      ok: true,
      value: { messages: publicMessages, hasMore, firstUnreadMessageId },
    };
  } catch (error) {
    console.error("Failed to get messages:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Failed to fetch messages";
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: errorMessage },
    };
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
      return {
        ok: false,
        error: {
          code: "MESSAGE_NOT_FOUND",
          message: "Target message not found",
        },
      };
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
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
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
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(and(...afterConditions))
      .orderBy(asc(messages.createdAt))
      .limit(half + 1); // +1 to check hasMore

    // Fetch the target message itself with author
    const targetRecords = await db
      .select({
        message: messages,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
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

    // Batch load attachments and reactions
    const messageIds = allRecords.map((r) => r.message.id);
    const [attachmentsMap, reactionsMap] = await Promise.all([
      getAttachmentsViaGateway(messageIds),
      getReactionsForMessages(messageIds, userId),
    ]);

    // Transform to public type
    const publicMessages = allRecords.map((record) =>
      messageToPublic(
        record.message,
        record.author,
        attachmentsMap.get(record.message.id) || [],
        reactionsMap.get(record.message.id) || [],
      ),
    );

    return {
      ok: true,
      value: { messages: publicMessages, hasMore, hasPrevious },
    };
  } catch (error) {
    console.error("Failed to get messages around:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Failed to fetch messages";
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: errorMessage },
    };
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
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Find message with author
    const messageRecord = await db
      .select({
        message: messages,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(eq(messages.id, messageId))
      .limit(1);

    const record = messageRecord[0];
    if (!record) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    const { message, author } = record;

    // Check if message is deleted
    if (message.deletedAt) {
      return {
        ok: false,
        error: {
          code: "MESSAGE_DELETED",
          message: "Cannot edit a deleted message",
        },
      };
    }

    // Check if user is the author
    if (message.authorId !== userId) {
      return {
        ok: false,
        error: {
          code: "NOT_AUTHOR",
          message: "You can only edit your own messages",
        },
      };
    }

    // GenUI: Validate components if present
    if (components) {
      const validation = validateComponents(components);
      if (!validation.ok) {
        return {
          ok: false,
          error: {
            code: "INVALID_INPUT",
            message: `Invalid components: ${validation.errors[0]?.message}`,
          },
        };
      }
    }

    // Update message
    const [updated] = await db
      .update(messages)
      .set({
        content,
        editedAt: new Date(),
        ...(components !== undefined ? { components: components } : {}),
      })
      .where(eq(messages.id, messageId))
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    // Get attachments and reactions for the message
    const [attachmentsMap, reactionsMap] = await Promise.all([
      getAttachmentsViaGateway([messageId]),
      getReactionsForMessages([messageId], userId),
    ]);
    const attachments = attachmentsMap.get(messageId) || [];
    const reactions = reactionsMap.get(messageId) || [];

    return {
      ok: true,
      value: messageToPublic(updated, author, attachments, reactions),
    };
  } catch (error) {
    console.error("Failed to update message:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to update message" },
    };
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
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
    }

    // Check if already deleted
    if (message.deletedAt) {
      return {
        ok: false,
        error: {
          code: "MESSAGE_DELETED",
          message: "Message is already deleted",
        },
      };
    }

    // Get channel info
    const channelResult = await getChannelWithServer(message.channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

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
        return {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            message:
              "You can only delete your own messages or need MANAGE_MESSAGES permission",
          },
        };
      }
    }

    // Soft delete message
    await db
      .update(messages)
      .set({ deletedAt: new Date() })
      .where(eq(messages.id, messageId));

    return {
      ok: true,
      value: { channelId: message.channelId, serverId },
    };
  } catch (error) {
    console.error("Failed to delete message:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to delete message" },
    };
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
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(eq(messages.id, messageId))
      .limit(1);

    const record = messageRecord[0];
    if (!record) {
      return {
        ok: false,
        error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
      };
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

    // Get attachments and reactions for the message
    const [attachmentsMap, reactionsMap] = await Promise.all([
      getAttachmentsViaGateway([messageId]),
      getReactionsForMessages([messageId], userId),
    ]);
    const attachments = attachmentsMap.get(messageId) || [];
    const reactions = reactionsMap.get(messageId) || [];

    return {
      ok: true,
      value: messageToPublic(message, author, attachments, reactions),
    };
  } catch (error) {
    console.error("Failed to get message:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch message" },
    };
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
