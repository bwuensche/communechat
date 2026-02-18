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

// POST /api/v1/messages/:messageId/thread - Create thread from message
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

// GET /api/v1/threads/:threadId - Get thread details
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

// GET /api/v1/threads/:threadId/messages - Get thread replies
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

// POST /api/v1/threads/:threadId/messages - Reply to thread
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

// GET /api/v1/channels/:channelId/threads - List channel threads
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

// POST /api/v1/threads/summaries - Batch load thread summaries for messages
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

// POST /api/v1/threads/:threadId/archive - Archive thread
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
