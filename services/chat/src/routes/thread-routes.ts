// Internal thread routes for Chat Service (F011)
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import { db, threads } from "@commune/db";
import { sql } from "drizzle-orm";
import * as threadService from "../services/thread-service";
import { checkChannelPermission } from "../lib/permissions";
import { Permissions } from "@commune/types";

const threadRoutes = new Hono();

// POST /threads - Create a thread from a message
threadRoutes.post("/", async (c) => {
  const { messageId, userId, content, name, fileIds, nonce } =
    await c.req.json();

  if (!messageId || !userId || !content) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "messageId, userId, and content required",
        },
      },
      400,
    );
  }

  const result = await threadService.createThread(
    messageId,
    userId,
    content,
    name,
    fileIds,
    nonce,
  );

  if (!result.ok) {
    const status = result.error.code === "THREAD_EXISTS" ? 409 : 400;
    return c.json(result, status);
  }

  // Event is published internally by thread service
  return c.json({ ...result, nonce }, 201);
});

// GET /threads/:threadId - Get thread details
threadRoutes.get("/:threadId", async (c) => {
  const threadId = c.req.param("threadId");
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await threadService.getThread(threadId, userId);

  if (!result.ok) {
    const status = result.error.code === "THREAD_NOT_FOUND" ? 404 : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// GET /threads/:threadId/messages - Get thread replies
threadRoutes.get("/:threadId/messages", async (c) => {
  const threadId = c.req.param("threadId");
  const userId = c.req.query("userId");
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const before = c.req.query("before");
  const after = c.req.query("after");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await threadService.getThreadReplies(threadId, userId, {
    limit,
    before,
    after,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// POST /threads/:threadId/messages - Reply to a thread
threadRoutes.post("/:threadId/messages", async (c) => {
  const threadId = c.req.param("threadId");
  const { userId, content, fileIds, nonce } = await c.req.json();

  if (!userId || !content) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "userId and content required",
        },
      },
      400,
    );
  }

  const result = await threadService.replyToThread(
    threadId,
    userId,
    content,
    fileIds,
    nonce,
  );

  if (!result.ok) {
    const status = result.error.code === "THREAD_ARCHIVED" ? 403 : 400;
    return c.json(result, status);
  }

  // Event is published internally by thread service
  return c.json({ ...result, nonce }, 201);
});

// GET /threads/channel/:channelId - List threads for a channel
threadRoutes.get("/channel/:channelId", async (c) => {
  const channelId = c.req.param("channelId");
  const userId = c.req.query("userId");
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const includeArchived = c.req.query("includeArchived") === "true";

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await threadService.getChannelThreads(channelId, userId, {
    limit,
    includeArchived,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// POST /threads/:threadId/archive - Archive a thread
threadRoutes.post("/:threadId/archive", async (c) => {
  const threadId = c.req.param("threadId");
  const { userId } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await threadService.archiveThread(threadId, userId);

  if (!result.ok) {
    const status = result.error.code === "THREAD_ARCHIVED" ? 409 : 400;
    return c.json(result, status);
  }

  // Event is published internally by thread service
  return c.json(result);
});

// GET /threads/summaries - Batch load thread summaries for messages
threadRoutes.post("/summaries", async (c) => {
  const { messageIds, userId } = await c.req.json();

  if (!messageIds || !Array.isArray(messageIds)) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "messageIds array required" },
      },
      400,
    );
  }

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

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
        return channelId ? channelPermissions.get(channelId) === true : false;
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

  return c.json({ ok: true, value: summariesObject });
});

export { threadRoutes };
