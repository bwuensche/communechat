// Thread API routes (F011)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import * as chatClient from "../lib/chat-client";
import { authMiddleware } from "../middleware/auth-middleware";

const threadRoutes = new Hono();

// All thread routes require authentication
threadRoutes.use("*", authMiddleware);

// ============ Validation Schemas ============

const createThreadSchema = z.object({
  content: z
    .string()
    .min(1, "Initial reply cannot be empty")
    .max(2000, "Message must be at most 2000 characters"),
  name: z
    .string()
    .max(100, "Thread name must be at most 100 characters")
    .optional(),
  fileIds: z.array(z.string().uuid()).max(10).optional(),
});

const threadReplySchema = z
  .object({
    content: z.string().max(2000, "Message must be at most 2000 characters"),
    fileIds: z.array(z.string().uuid()).max(10).optional(),
  })
  .refine(
    (data) =>
      data.content.trim().length > 0 ||
      (data.fileIds && data.fileIds.length > 0),
    { message: "Reply must have content or attachments", path: ["content"] },
  );

const getThreadRepliesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().uuid().optional(),
  after: z.string().uuid().optional(),
});

const getChannelThreadsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  includeArchived: z.coerce.boolean().default(false),
});

// ============ Routes ============

/**
 * Create a new thread from a message, with an initial reply. Each message can have at most one thread.
 * @param {string} param.messageId - Parent message ID to create the thread from
 * @param {string} body.content - Initial reply content (1-2000 chars)
 * @param {string} [body.name] - Optional thread name (max 100 chars)
 * @param {string[]} [body.fileIds] - File attachment IDs for the initial reply (max 10)
 * @returns {201} { thread: ThreadWithPreview, firstReply: ThreadMessageWithAuthor }
 * @throws {403} NOT_MEMBER | PERMISSION_DENIED
 * @throws {404} MESSAGE_NOT_FOUND
 * @throws {409} THREAD_EXISTS - Message already has a thread
 * @throws {400} MESSAGE_DELETED
 */
threadRoutes.post(
  "/messages/:messageId/thread",
  zValidator("json", createThreadSchema),
  async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");
    const { content, name, fileIds } = c.req.valid("json");

    const result = await chatClient.createThread(
      messageId,
      userId,
      content,
      name,
      fileIds,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" || code === "PERMISSION_DENIED"
          ? 403
          : code === "MESSAGE_NOT_FOUND"
            ? 404
            : code === "THREAD_EXISTS"
              ? 409
              : code === "MESSAGE_DELETED"
                ? 400
                : 400;
      return c.json({ code, message }, status);
    }

    return c.json(
      { thread: result.value.thread, firstReply: result.value.firstReply },
      201,
    );
  },
);

/**
 * Get thread details including parent message preview and last reply author.
 * @param {string} param.threadId - Thread ID to retrieve
 * @returns {200} { thread: ThreadWithPreview }
 * @throws {403} NOT_MEMBER
 * @throws {404} THREAD_NOT_FOUND
 */
threadRoutes.get("/threads/:threadId", async (c) => {
  const userId = c.get("userId");
  const threadId = c.req.param("threadId");

  const result = await chatClient.getThread(threadId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "THREAD_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ thread: result.value });
});

/**
 * Fetch paginated replies in a thread with cursor-based pagination.
 * @param {string} param.threadId - Thread ID
 * @param {number} [query.limit=50] - Max replies to return (1-100)
 * @param {string} [query.before] - Message ID cursor for older replies
 * @param {string} [query.after] - Message ID cursor for newer replies
 * @returns {200} { messages: ThreadMessageWithAuthor[], hasMore: boolean }
 * @throws {403} NOT_MEMBER
 * @throws {404} THREAD_NOT_FOUND
 */
threadRoutes.get(
  "/threads/:threadId/messages",
  zValidator("query", getThreadRepliesQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const threadId = c.req.param("threadId");
    const { limit, before, after } = c.req.valid("query");

    const result = await chatClient.getThreadReplies(threadId, userId, {
      limit,
      before,
      after,
    });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "THREAD_NOT_FOUND" ? 404 : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  },
);

/**
 * Post a reply to an existing thread. Content or file attachments required.
 * Cannot reply to archived threads.
 * @param {string} param.threadId - Thread ID to reply to
 * @param {string} body.content - Reply content (max 2000 chars; can be empty if fileIds provided)
 * @param {string[]} [body.fileIds] - File attachment IDs (max 10)
 * @returns {201} { message: ThreadMessageWithAuthor, replyCount: number }
 * @throws {403} NOT_MEMBER | PERMISSION_DENIED | THREAD_ARCHIVED
 * @throws {404} THREAD_NOT_FOUND
 */
threadRoutes.post(
  "/threads/:threadId/messages",
  zValidator("json", threadReplySchema),
  async (c) => {
    const userId = c.get("userId");
    const threadId = c.req.param("threadId");
    const { content, fileIds } = c.req.valid("json");

    const result = await chatClient.replyToThread(
      threadId,
      userId,
      content,
      fileIds,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" || code === "PERMISSION_DENIED"
          ? 403
          : code === "THREAD_NOT_FOUND"
            ? 404
            : code === "THREAD_ARCHIVED"
              ? 403
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json(
      { message: result.value.message, replyCount: result.value.replyCount },
      201,
    );
  },
);

/**
 * List threads in a channel, sorted by most recent activity.
 * By default excludes archived threads.
 * @param {string} param.channelId - Channel ID
 * @param {number} [query.limit=20] - Max threads to return (1-50)
 * @param {boolean} [query.includeArchived=false] - Include archived threads
 * @returns {200} { threads: ThreadWithPreview[] }
 * @throws {403} NOT_MEMBER
 * @throws {404} CHANNEL_NOT_FOUND
 */
threadRoutes.get(
  "/channels/:channelId/threads",
  zValidator("query", getChannelThreadsQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { limit, includeArchived } = c.req.valid("query");

    const result = await chatClient.getChannelThreads(channelId, userId, {
      limit,
      includeArchived,
    });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "CHANNEL_NOT_FOUND" ? 404 : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ threads: result.value });
  },
);

/**
 * Batch-load thread summaries for a set of messages. Returns a map of messageId to ThreadSummary
 * (replyCount, lastReplyAt, lastReplyAuthor). Used by the client to show thread indicators on messages.
 * @param {string[]} body.messageIds - Array of message IDs to look up (1-100)
 * @returns {200} { summaries: Record<string, ThreadSummary> }
 * @throws {400} Generic error
 */
threadRoutes.post(
  "/threads/summaries",
  zValidator(
    "json",
    z.object({ messageIds: z.array(z.string().uuid()).min(1).max(100) }),
  ),
  async (c) => {
    const userId = c.get("userId");
    const { messageIds } = c.req.valid("json");

    const result = await chatClient.getThreadSummaries(messageIds, userId);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        400,
      );
    }

    return c.json({ summaries: result.value });
  },
);

/**
 * Archive a thread, preventing further replies. Requires MANAGE_MESSAGES or thread creator permission.
 * @param {string} param.threadId - Thread ID to archive
 * @returns {200} { success: true }
 * @throws {403} NOT_MEMBER | PERMISSION_DENIED
 * @throws {404} THREAD_NOT_FOUND
 * @throws {409} THREAD_ARCHIVED - Already archived
 */
threadRoutes.post("/threads/:threadId/archive", async (c) => {
  const userId = c.get("userId");
  const threadId = c.req.param("threadId");

  const result = await chatClient.archiveThread(threadId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" || code === "PERMISSION_DENIED"
        ? 403
        : code === "THREAD_NOT_FOUND"
          ? 404
          : code === "THREAD_ARCHIVED"
            ? 409
            : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

export { threadRoutes };
