// Thread API routes (F011)
// Phase 2.5: Uses direct service calls instead of chat-client proxy

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import * as threadService from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { db, threads } from "@commune/db";
import { sql } from "drizzle-orm";
import { checkChannelPermission } from "../../platform/permissions";
import { Permissions } from "@commune/types";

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

// All thread routes require authentication
const threadRoutes = new Hono()
  .use("*", authMiddleware)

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
  .post(
    "/messages/:messageId/thread",
    zValidator("json", createThreadSchema),
    async (c) => {
      const userId = c.get("userId");
      const messageId = c.req.param("messageId");
      const { content, name, fileIds } = c.req.valid("json");

      const result = await threadService.createThread(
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
  )

  /**
   * Get thread details including parent message preview and last reply author.
   * @param {string} param.threadId - Thread ID to retrieve
   * @returns {200} { thread: ThreadWithPreview }
   * @throws {403} NOT_MEMBER
   * @throws {404} THREAD_NOT_FOUND
   */
  .get("/threads/:threadId", async (c) => {
    const userId = c.get("userId");
    const threadId = c.req.param("threadId");

    const result = await threadService.getThread(threadId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "THREAD_NOT_FOUND" ? 404 : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ thread: result.value });
  })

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
  .get(
    "/threads/:threadId/messages",
    zValidator("query", getThreadRepliesQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const threadId = c.req.param("threadId");
      const { limit, before, after } = c.req.valid("query");

      const result = await threadService.getThreadReplies(threadId, userId, {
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
  )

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
  .post(
    "/threads/:threadId/messages",
    zValidator("json", threadReplySchema),
    async (c) => {
      const userId = c.get("userId");
      const threadId = c.req.param("threadId");
      const { content, fileIds } = c.req.valid("json");

      const result = await threadService.replyToThread(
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
  )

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
  .get(
    "/channels/:channelId/threads",
    zValidator("query", getChannelThreadsQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const { limit, includeArchived } = c.req.valid("query");

      const result = await threadService.getChannelThreads(channelId, userId, {
        limit,
        includeArchived,
      });

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "CHANNEL_NOT_FOUND"
              ? 404
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ threads: result.value });
    },
  )

  /**
   * Batch-load thread summaries for a set of messages. Returns a map of messageId to ThreadSummary
   * (replyCount, lastReplyAt, lastReplyAuthor). Used by the client to show thread indicators on messages.
   * @param {string[]} body.messageIds - Array of message IDs to look up (1-100)
   * @returns {200} { summaries: Record<string, ThreadSummary> }
   * @throws {400} Generic error
   */
  .post(
    "/threads/summaries",
    zValidator(
      "json",
      z.object({ messageIds: z.array(z.string().uuid()).min(1).max(100) }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const { messageIds } = c.req.valid("json");

      const summaries =
        await threadService.getThreadSummariesForMessages(messageIds);

      // Look up channelIds for threads matching these parentMessageIds
      // to filter by VIEW_CHANNELS permission
      const summaryMessageIds = Array.from(summaries.keys());
      let allowedMessageIds = new Set<string>(summaryMessageIds);

      if (summaryMessageIds.length > 0) {
        // Query threads to get channelId for each parentMessageId
        const threadChannels = await db
          .select({
            parentMessageId: threads.parentMessageId,
            channelId: threads.channelId,
          })
          .from(threads)
          .where(
            sql`${threads.parentMessageId} IN (${sql.join(
              summaryMessageIds.map((id) => sql`${id}`),
              sql`, `,
            )})`,
          );

        // Get unique channelIds and check permissions for each
        const uniqueChannelIds = [
          ...new Set(threadChannels.map((tc) => tc.channelId)),
        ];
        const channelPermissions = new Map<string, boolean>();

        await Promise.all(
          uniqueChannelIds.map(async (channelId) => {
            const permCheck = await checkChannelPermission(
              userId,
              channelId,
              Permissions.VIEW_CHANNELS,
              "Cannot view channel",
            );
            channelPermissions.set(channelId, permCheck.ok);
          }),
        );

        // Build set of allowed parentMessageIds based on channel permissions
        const channelByMessage = new Map(
          threadChannels.map((tc) => [tc.parentMessageId, tc.channelId]),
        );
        allowedMessageIds = new Set(
          summaryMessageIds.filter((msgId) => {
            const channelId = channelByMessage.get(msgId);
            return channelId
              ? channelPermissions.get(channelId) === true
              : false;
          }),
        );
      }

      // Convert Map to object for JSON serialization, filtering by permission
      const summariesObject: Record<string, unknown> = {};
      for (const [messageId, summary] of summaries.entries()) {
        if (allowedMessageIds.has(messageId)) {
          summariesObject[messageId] = summary;
        }
      }

      return c.json({ summaries: summariesObject });
    },
  )

  /**
   * Archive a thread, preventing further replies. Requires MANAGE_MESSAGES or thread creator permission.
   * @param {string} param.threadId - Thread ID to archive
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} THREAD_NOT_FOUND
   * @throws {409} THREAD_ARCHIVED - Already archived
   */
  .post("/threads/:threadId/archive", async (c) => {
    const userId = c.get("userId");
    const threadId = c.req.param("threadId");

    const result = await threadService.archiveThread(threadId, userId);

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
