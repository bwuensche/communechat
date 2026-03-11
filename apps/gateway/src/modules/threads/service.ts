// Thread business logic (F011)
// Phase 2.5: Merged from services/chat/src/services/thread-service.ts
// Threaded conversations from messages

import { db, messages, threads, channels, users } from "@commune/db";
import type { ThreadRecord, MessageRecord } from "@commune/db";
import { eq, and, lt, gt, desc, isNull, sql } from "drizzle-orm";
import type {
  ThreadSummary,
  ThreadWithPreview,
  ReactionSummary,
  Attachment,
} from "@commune/types";
import { checkChannelPermission } from "../../platform/permissions";
import { Permissions } from "@commune/types";
import {
  linkFilesToMessage,
  getAttachmentsForMessages,
} from "../files/service";
import { getReactionsForMessages } from "../reactions/service";
import { publishMessageEvent } from "../../platform/pubsub";
import type {
  ThreadCreatedEvent,
  ThreadReplyEvent,
  ThreadArchivedEvent,
} from "../../platform/pubsub";

// Error types
export type ThreadErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "MESSAGE_NOT_FOUND"
  | "THREAD_NOT_FOUND"
  | "THREAD_EXISTS"
  | "THREAD_ARCHIVED"
  | "MESSAGE_DELETED"
  | "INVALID_INPUT";

export interface ThreadError {
  code: ThreadErrorCode;
  message: string;
}

export type ThreadResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ThreadError };

// Public thread message type
export interface ThreadMessageWithAuthor {
  id: string;
  threadId: string;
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
}

// ============ Permission Helpers ============

async function checkChannelPerm(
  userId: string,
  channelId: string,
  required: bigint,
  errorMessage: string,
): Promise<ThreadResult<true>> {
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

// ============ Data Access Helpers ============

async function getMessageWithChannel(
  messageId: string,
): Promise<
  ThreadResult<{ message: MessageRecord; channelId: string; serverId: string }>
> {
  const messageRecord = await db
    .select({
      message: messages,
      channel: channels,
    })
    .from(messages)
    .innerJoin(channels, eq(messages.channelId, channels.id))
    .where(eq(messages.id, messageId))
    .limit(1);

  const record = messageRecord[0];
  if (!record) {
    return {
      ok: false,
      error: { code: "MESSAGE_NOT_FOUND", message: "Message not found" },
    };
  }

  return {
    ok: true,
    value: {
      message: record.message,
      channelId: record.channel.id,
      serverId: record.channel.serverId,
    },
  };
}

async function getThreadWithChannel(
  threadId: string,
): Promise<
  ThreadResult<{ thread: ThreadRecord; channelId: string; serverId: string }>
> {
  const threadRecord = await db
    .select({
      thread: threads,
      channel: channels,
    })
    .from(threads)
    .innerJoin(channels, eq(threads.channelId, channels.id))
    .where(eq(threads.id, threadId))
    .limit(1);

  const record = threadRecord[0];
  if (!record) {
    return {
      ok: false,
      error: { code: "THREAD_NOT_FOUND", message: "Thread not found" },
    };
  }

  return {
    ok: true,
    value: {
      thread: record.thread,
      channelId: record.channel.id,
      serverId: record.channel.serverId,
    },
  };
}

function threadMessageToPublic(
  record: MessageRecord,
  author: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  },
  attachments: Attachment[] = [],
  reactions: ReactionSummary[] = [],
): ThreadMessageWithAuthor {
  return {
    id: record.id,
    threadId: record.threadId || "",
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
  };
}

// ============ Pub/Sub Helpers ============

async function publishThreadCreated(
  serverId: string,
  thread: ThreadCreatedEvent["thread"],
  firstReply: ThreadCreatedEvent["firstReply"],
  nonce?: string,
): Promise<void> {
  const event: ThreadCreatedEvent = {
    type: "thread:created",
    channelId: thread.channelId,
    thread,
    firstReply,
    nonce,
  };
  await publishMessageEvent(serverId, event);
}

async function publishThreadReply(
  serverId: string,
  threadId: string,
  channelId: string,
  parentMessageId: string,
  message: ThreadReplyEvent["message"],
  replyCount: number,
  nonce?: string,
): Promise<void> {
  const event: ThreadReplyEvent = {
    type: "thread:reply",
    channelId,
    threadId,
    parentMessageId,
    message,
    replyCount,
    nonce,
  };
  await publishMessageEvent(serverId, event);
}

async function publishThreadArchived(
  serverId: string,
  threadId: string,
  channelId: string,
  parentMessageId: string,
): Promise<void> {
  const event: ThreadArchivedEvent = {
    type: "thread:archived",
    channelId,
    threadId,
    parentMessageId,
  };
  await publishMessageEvent(serverId, event);
}

// ============ Thread Operations ============

/**
 * Create a thread from a message with an initial reply
 */
export async function createThread(
  parentMessageId: string,
  userId: string,
  initialContent: string,
  name?: string,
  fileIds?: string[],
  nonce?: string,
): Promise<
  ThreadResult<{
    thread: ThreadWithPreview;
    firstReply: ThreadMessageWithAuthor;
    serverId: string;
  }>
> {
  try {
    // Get parent message info
    const messageResult = await getMessageWithChannel(parentMessageId);
    if (!messageResult.ok) return messageResult;

    const { message: parentMessage, channelId, serverId } = messageResult.value;

    // Check if parent message is deleted
    if (parentMessage.deletedAt) {
      return {
        ok: false,
        error: {
          code: "MESSAGE_DELETED",
          message: "Cannot create thread on a deleted message",
        },
      };
    }

    // Check if thread already exists for this message
    const existingThread = await db.query.threads.findFirst({
      where: eq(threads.parentMessageId, parentMessageId),
    });

    if (existingThread) {
      return {
        ok: false,
        error: {
          code: "THREAD_EXISTS",
          message: "This message already has a thread",
        },
      };
    }

    // Check SEND_MESSAGES permission (channel-level)
    const permCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.SEND_MESSAGES,
      "You do not have permission to send messages in this channel",
    );
    if (!permCheck.ok) return permCheck;

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "User not found" },
      };
    }

    // Get parent message author info
    const parentAuthor = await db.query.users.findFirst({
      where: eq(users.id, parentMessage.authorId),
    });

    // Create thread
    const [newThread] = await db
      .insert(threads)
      .values({
        channelId,
        parentMessageId,
        name: name || null,
        creatorId: userId,
        replyCount: 1,
        lastReplyAt: new Date(),
        lastReplyAuthorId: userId,
      })
      .returning();

    if (!newThread) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create thread" },
      };
    }

    // Create first reply message
    const [firstReplyMessage] = await db
      .insert(messages)
      .values({
        channelId,
        authorId: userId,
        content: initialContent,
        threadId: newThread.id,
      })
      .returning();

    if (!firstReplyMessage) {
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Failed to create first reply",
        },
      };
    }

    // Link files to message if provided
    let attachments: Attachment[] = [];
    if (fileIds && fileIds.length > 0) {
      const linkResult = await linkFilesToMessage(
        fileIds,
        firstReplyMessage.id,
      );
      if (linkResult.ok && linkResult.value) {
        attachments = linkResult.value;
      }
    }

    // Build thread with preview
    const threadWithPreview: ThreadWithPreview = {
      id: newThread.id,
      channelId: newThread.channelId,
      parentMessageId: newThread.parentMessageId,
      name: newThread.name,
      creatorId: newThread.creatorId,
      replyCount: newThread.replyCount,
      lastReplyAt: newThread.lastReplyAt,
      lastReplyAuthorId: newThread.lastReplyAuthorId,
      archivedAt: newThread.archivedAt,
      createdAt: newThread.createdAt,
      parentMessage: {
        id: parentMessage.id,
        content: parentMessage.deletedAt ? "[deleted]" : parentMessage.content,
        author: {
          id: parentAuthor?.id || parentMessage.authorId,
          username: parentAuthor?.username || "Unknown",
          displayName:
            parentAuthor?.displayName || parentAuthor?.username || "Unknown",
          avatarUrl: parentAuthor?.avatarUrl || null,
        },
      },
      lastReplyAuthor: {
        id: user.id,
        username: user.username,
        displayName: user.displayName || user.username,
        avatarUrl: user.avatarUrl,
      },
    };

    const firstReply = threadMessageToPublic(
      firstReplyMessage,
      user,
      attachments,
      [],
    );

    // Publish thread:created event
    await publishThreadCreated(serverId, threadWithPreview, firstReply, nonce);

    return {
      ok: true,
      value: { thread: threadWithPreview, firstReply, serverId },
    };
  } catch (error) {
    console.error("Failed to create thread:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to create thread" },
    };
  }
}

/**
 * Reply to a thread
 */
export async function replyToThread(
  threadId: string,
  userId: string,
  content: string,
  fileIds?: string[],
  nonce?: string,
): Promise<
  ThreadResult<{
    message: ThreadMessageWithAuthor;
    replyCount: number;
    serverId: string;
    channelId: string;
    parentMessageId: string;
  }>
> {
  try {
    // Get thread info
    const threadResult = await getThreadWithChannel(threadId);
    if (!threadResult.ok) return threadResult;

    const { thread, channelId, serverId } = threadResult.value;

    // Check if thread is archived
    if (thread.archivedAt) {
      return {
        ok: false,
        error: {
          code: "THREAD_ARCHIVED",
          message: "Cannot reply to an archived thread",
        },
      };
    }

    // Check SEND_MESSAGES permission (channel-level)
    const permCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.SEND_MESSAGES,
      "You do not have permission to send messages in this channel",
    );
    if (!permCheck.ok) return permCheck;

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "User not found" },
      };
    }

    // Create reply message
    const [newMessage] = await db
      .insert(messages)
      .values({
        channelId,
        authorId: userId,
        content,
        threadId,
      })
      .returning();

    if (!newMessage) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create reply" },
      };
    }

    // Update thread metadata atomically
    const [updatedThread] = await db
      .update(threads)
      .set({
        replyCount: sql`${threads.replyCount} + 1`,
        lastReplyAt: new Date(),
        lastReplyAuthorId: userId,
        updatedAt: new Date(),
      })
      .where(eq(threads.id, threadId))
      .returning();

    const replyCount = updatedThread?.replyCount || thread.replyCount + 1;

    // Link files to message if provided
    let attachments: Attachment[] = [];
    if (fileIds && fileIds.length > 0) {
      const linkResult = await linkFilesToMessage(fileIds, newMessage.id);
      if (linkResult.ok && linkResult.value) {
        attachments = linkResult.value;
      }
    }

    const reply = threadMessageToPublic(newMessage, user, attachments, []);

    // Publish thread:reply event
    await publishThreadReply(
      serverId,
      threadId,
      channelId,
      thread.parentMessageId,
      reply,
      replyCount,
      nonce,
    );

    return {
      ok: true,
      value: {
        message: reply,
        replyCount,
        serverId,
        channelId,
        parentMessageId: thread.parentMessageId,
      },
    };
  } catch (error) {
    console.error("Failed to reply to thread:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to reply to thread" },
    };
  }
}

/**
 * Get thread replies with pagination
 */
export async function getThreadReplies(
  threadId: string,
  userId: string,
  options: { limit?: number; before?: string; after?: string } = {},
): Promise<
  ThreadResult<{ messages: ThreadMessageWithAuthor[]; hasMore: boolean }>
> {
  const { limit = 50, before, after } = options;

  try {
    // Get thread info
    const threadResult = await getThreadWithChannel(threadId);
    if (!threadResult.ok) return threadResult;

    const { channelId } = threadResult.value;

    // Check VIEW_CHANNELS permission (channel-level)
    const viewCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.VIEW_CHANNELS,
      "You do not have permission to view this channel",
    );
    if (!viewCheck.ok) return viewCheck;

    // Build query conditions
    const conditions = [eq(messages.threadId, threadId)];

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

    // Batch load attachments and reactions
    const messageIds = resultMessages.map((r) => r.message.id);
    const [attachmentsMap, reactionsMap] = await Promise.all([
      getAttachmentsForMessages(messageIds),
      getReactionsForMessages(messageIds, userId),
    ]);

    // Transform to public type (reverse to get oldest first)
    const publicMessages = resultMessages
      .map((record) =>
        threadMessageToPublic(
          record.message,
          record.author,
          attachmentsMap.get(record.message.id) || [],
          reactionsMap.get(record.message.id) || [],
        ),
      )
      .reverse();

    return {
      ok: true,
      value: { messages: publicMessages, hasMore },
    };
  } catch (error) {
    console.error("Failed to get thread replies:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to fetch thread replies",
      },
    };
  }
}

/**
 * Get thread details by ID
 */
export async function getThread(
  threadId: string,
  userId: string,
): Promise<ThreadResult<ThreadWithPreview>> {
  try {
    // Get thread with channel info
    const threadResult = await getThreadWithChannel(threadId);
    if (!threadResult.ok) return threadResult;

    const { thread, channelId } = threadResult.value;

    // Check VIEW_CHANNELS permission (channel-level)
    const viewCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.VIEW_CHANNELS,
      "You do not have permission to view this channel",
    );
    if (!viewCheck.ok) return viewCheck;

    // Get parent message with author
    const parentMessageRecord = await db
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
      .where(eq(messages.id, thread.parentMessageId))
      .limit(1);

    const parentRecord = parentMessageRecord[0];
    if (!parentRecord) {
      return {
        ok: false,
        error: {
          code: "MESSAGE_NOT_FOUND",
          message: "Parent message not found",
        },
      };
    }

    // Get last reply author if exists
    let lastReplyAuthor: ThreadWithPreview["lastReplyAuthor"] | undefined;
    if (thread.lastReplyAuthorId) {
      const lastAuthor = await db.query.users.findFirst({
        where: eq(users.id, thread.lastReplyAuthorId),
      });
      if (lastAuthor) {
        lastReplyAuthor = {
          id: lastAuthor.id,
          username: lastAuthor.username,
          displayName: lastAuthor.displayName || lastAuthor.username,
          avatarUrl: lastAuthor.avatarUrl,
        };
      }
    }

    const threadWithPreview: ThreadWithPreview = {
      id: thread.id,
      channelId: thread.channelId,
      parentMessageId: thread.parentMessageId,
      name: thread.name,
      creatorId: thread.creatorId,
      replyCount: thread.replyCount,
      lastReplyAt: thread.lastReplyAt,
      lastReplyAuthorId: thread.lastReplyAuthorId,
      archivedAt: thread.archivedAt,
      createdAt: thread.createdAt,
      parentMessage: {
        id: parentRecord.message.id,
        content: parentRecord.message.deletedAt
          ? "[deleted]"
          : parentRecord.message.content,
        author: {
          id: parentRecord.author.id,
          username: parentRecord.author.username,
          displayName:
            parentRecord.author.displayName || parentRecord.author.username,
          avatarUrl: parentRecord.author.avatarUrl,
        },
      },
      lastReplyAuthor,
    };

    return { ok: true, value: threadWithPreview };
  } catch (error) {
    console.error("Failed to get thread:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch thread" },
    };
  }
}

/**
 * Get active threads for a channel
 */
export async function getChannelThreads(
  channelId: string,
  userId: string,
  options: { limit?: number; includeArchived?: boolean } = {},
): Promise<ThreadResult<ThreadWithPreview[]>> {
  const { limit = 20, includeArchived = false } = options;

  try {
    // Check VIEW_CHANNELS permission (channel-level)
    const viewCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.VIEW_CHANNELS,
      "You do not have permission to view this channel",
    );
    if (!viewCheck.ok) return viewCheck;

    // Build query conditions
    const conditions = [eq(threads.channelId, channelId)];
    if (!includeArchived) {
      conditions.push(isNull(threads.archivedAt));
    }

    // Fetch threads
    const threadRecords = await db
      .select()
      .from(threads)
      .where(and(...conditions))
      .orderBy(desc(threads.lastReplyAt))
      .limit(limit);

    // Get all parent message IDs
    const parentMessageIds = threadRecords.map((t) => t.parentMessageId);
    const lastReplyAuthorIds = threadRecords
      .map((t) => t.lastReplyAuthorId)
      .filter((id): id is string => id !== null);

    // Batch load parent messages
    const parentMessagesQuery =
      parentMessageIds.length > 0
        ? await db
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
            .where(
              sql`${messages.id} IN (${sql.join(
                parentMessageIds.map((id) => sql`${id}`),
                sql`, `,
              )})`,
            )
        : [];

    const parentMessagesMap = new Map(
      parentMessagesQuery.map((r) => [
        r.message.id,
        { message: r.message, author: r.author },
      ]),
    );

    // Batch load last reply authors
    const lastReplyAuthorsQuery =
      lastReplyAuthorIds.length > 0
        ? await db
            .select()
            .from(users)
            .where(
              sql`${users.id} IN (${sql.join(
                lastReplyAuthorIds.map((id) => sql`${id}`),
                sql`, `,
              )})`,
            )
        : [];

    const lastReplyAuthorsMap = new Map(
      lastReplyAuthorsQuery.map((u) => [u.id, u]),
    );

    // Build thread previews
    const threadsWithPreview: ThreadWithPreview[] = threadRecords.map(
      (thread) => {
        const parentData = parentMessagesMap.get(thread.parentMessageId);
        const lastAuthor = thread.lastReplyAuthorId
          ? lastReplyAuthorsMap.get(thread.lastReplyAuthorId)
          : undefined;

        return {
          id: thread.id,
          channelId: thread.channelId,
          parentMessageId: thread.parentMessageId,
          name: thread.name,
          creatorId: thread.creatorId,
          replyCount: thread.replyCount,
          lastReplyAt: thread.lastReplyAt,
          lastReplyAuthorId: thread.lastReplyAuthorId,
          archivedAt: thread.archivedAt,
          createdAt: thread.createdAt,
          parentMessage: parentData
            ? {
                id: parentData.message.id,
                content: parentData.message.deletedAt
                  ? "[deleted]"
                  : parentData.message.content,
                author: {
                  id: parentData.author.id,
                  username: parentData.author.username,
                  displayName:
                    parentData.author.displayName || parentData.author.username,
                  avatarUrl: parentData.author.avatarUrl,
                },
              }
            : {
                id: thread.parentMessageId,
                content: "[deleted]",
                author: {
                  id: "",
                  username: "Unknown",
                  displayName: "Unknown",
                  avatarUrl: null,
                },
              },
          lastReplyAuthor: lastAuthor
            ? {
                id: lastAuthor.id,
                username: lastAuthor.username,
                displayName: lastAuthor.displayName || lastAuthor.username,
                avatarUrl: lastAuthor.avatarUrl,
              }
            : undefined,
        };
      },
    );

    return { ok: true, value: threadsWithPreview };
  } catch (error) {
    console.error("Failed to get channel threads:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to fetch channel threads",
      },
    };
  }
}

/**
 * Archive a thread (requires MANAGE_MESSAGES permission)
 */
export async function archiveThread(
  threadId: string,
  userId: string,
): Promise<
  ThreadResult<{
    threadId: string;
    channelId: string;
    parentMessageId: string;
    serverId: string;
  }>
> {
  try {
    // Get thread info
    const threadResult = await getThreadWithChannel(threadId);
    if (!threadResult.ok) return threadResult;

    const { thread, channelId, serverId } = threadResult.value;

    // Check if already archived
    if (thread.archivedAt) {
      return {
        ok: false,
        error: {
          code: "THREAD_ARCHIVED",
          message: "Thread is already archived",
        },
      };
    }

    // Check MANAGE_MESSAGES permission (channel-level)
    const permCheck = await checkChannelPerm(
      userId,
      channelId,
      Permissions.MANAGE_MESSAGES,
      "You do not have permission to manage messages",
    );
    if (!permCheck.ok) return permCheck;

    // Archive the thread
    await db
      .update(threads)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(threads.id, threadId));

    // Publish thread:archived event
    await publishThreadArchived(
      serverId,
      threadId,
      channelId,
      thread.parentMessageId,
    );

    return {
      ok: true,
      value: {
        threadId,
        channelId,
        parentMessageId: thread.parentMessageId,
        serverId,
      },
    };
  } catch (error) {
    console.error("Failed to archive thread:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to archive thread" },
    };
  }
}

/**
 * Get thread summary for a message (lightweight for display in channel)
 */
export async function getThreadSummary(
  messageId: string,
): Promise<ThreadSummary | null> {
  try {
    const thread = await db
      .select({
        id: threads.id,
        replyCount: threads.replyCount,
        lastReplyAt: threads.lastReplyAt,
        lastReplyAuthorId: threads.lastReplyAuthorId,
      })
      .from(threads)
      .where(eq(threads.parentMessageId, messageId))
      .limit(1);

    const record = thread[0];
    if (!record) return null;

    // Get last reply author if exists
    let lastReplyAuthor: ThreadSummary["lastReplyAuthor"] | undefined;
    if (record.lastReplyAuthorId) {
      const author = await db.query.users.findFirst({
        where: eq(users.id, record.lastReplyAuthorId),
      });
      if (author) {
        lastReplyAuthor = {
          id: author.id,
          username: author.username,
          avatarUrl: author.avatarUrl,
        };
      }
    }

    return {
      id: record.id,
      replyCount: record.replyCount,
      lastReplyAt: record.lastReplyAt,
      lastReplyAuthor,
    };
  } catch (error) {
    console.error("Failed to get thread summary:", error);
    return null;
  }
}

/**
 * Batch load thread summaries for multiple messages (to avoid N+1 queries)
 */
export async function getThreadSummariesForMessages(
  messageIds: string[],
): Promise<Map<string, ThreadSummary>> {
  const result = new Map<string, ThreadSummary>();

  if (messageIds.length === 0) {
    return result;
  }

  try {
    // Get all threads for these messages in one query
    const threadRecords = await db
      .select({
        parentMessageId: threads.parentMessageId,
        id: threads.id,
        replyCount: threads.replyCount,
        lastReplyAt: threads.lastReplyAt,
        lastReplyAuthorId: threads.lastReplyAuthorId,
      })
      .from(threads)
      .where(
        sql`${threads.parentMessageId} IN (${sql.join(
          messageIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      );

    // Get all unique last reply author IDs
    const authorIds = threadRecords
      .map((t) => t.lastReplyAuthorId)
      .filter((id): id is string => id !== null);

    // Batch load authors
    const authorsMap = new Map<
      string,
      { id: string; username: string; avatarUrl: string | null }
    >();
    if (authorIds.length > 0) {
      const authors = await db
        .select({
          id: users.id,
          username: users.username,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(
          sql`${users.id} IN (${sql.join(
            authorIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
        );

      for (const author of authors) {
        authorsMap.set(author.id, author);
      }
    }

    // Build summaries
    for (const thread of threadRecords) {
      const lastReplyAuthor = thread.lastReplyAuthorId
        ? authorsMap.get(thread.lastReplyAuthorId)
        : undefined;

      result.set(thread.parentMessageId, {
        id: thread.id,
        replyCount: thread.replyCount,
        lastReplyAt: thread.lastReplyAt,
        lastReplyAuthor,
      });
    }

    return result;
  } catch (error) {
    console.error("Failed to batch load thread summaries:", error);
    return result;
  }
}
