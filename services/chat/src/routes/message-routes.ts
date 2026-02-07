// Internal message routes for Chat Service
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as messageService from "../services/message-service";
import * as streamService from "../services/stream-service";
import {
  publishMessageNew,
  publishMessageUpdated,
  publishMessageDeleted,
} from "../lib/pubsub";

const messageRoutes = new Hono();

// POST /messages - Create a message
messageRoutes.post("/", async (c) => {
  const { channelId, authorId, content, fileIds, nonce } = await c.req.json();

  const result = await messageService.createMessage(
    channelId,
    authorId,
    content,
    fileIds,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  // Publish event to Redis
  const channelInfo = await messageService.getChannelInfo(channelId);
  if (channelInfo.ok) {
    await publishMessageNew(
      channelInfo.value.serverId,
      channelId,
      result.value,
      nonce,
    );
  }

  return c.json(result, 201);
});

// GET /messages/:messageId - Get a single message
messageRoutes.get("/:messageId", async (c) => {
  const messageId = c.req.param("messageId");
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

  const result = await messageService.getMessage(messageId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// GET /messages/channel/:channelId - Get messages for a channel
messageRoutes.get("/channel/:channelId", async (c) => {
  const channelId = c.req.param("channelId");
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

  const result = await messageService.getMessages(channelId, userId, {
    limit,
    before,
    after,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// PATCH /messages/:messageId - Update a message
messageRoutes.patch("/:messageId", async (c) => {
  const messageId = c.req.param("messageId");
  const { userId, content } = await c.req.json();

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

  const result = await messageService.updateMessage(messageId, userId, content);

  if (!result.ok) {
    return c.json(result, 400);
  }

  // Publish event to Redis
  const channelInfo = await messageService.getChannelInfo(
    result.value.channelId,
  );
  if (channelInfo.ok) {
    await publishMessageUpdated(
      channelInfo.value.serverId,
      result.value.channelId,
      result.value,
    );
  }

  return c.json(result);
});

// DELETE /messages/:messageId - Delete a message (soft delete)
messageRoutes.delete("/:messageId", async (c) => {
  const messageId = c.req.param("messageId");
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

  const result = await messageService.deleteMessage(messageId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  // Publish event to Redis
  await publishMessageDeleted(
    result.value.serverId,
    result.value.channelId,
    messageId,
  );

  return c.json(result);
});

// ============ Streaming routes ============

// POST /messages/stream - Start a new stream
messageRoutes.post("/stream", async (c) => {
  const { channelId, userId } = await c.req.json();

  if (!channelId || !userId) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "channelId and userId required",
        },
      },
      400,
    );
  }

  const result = await streamService.startStream(channelId, userId);

  if (!result.ok) {
    const status =
      result.error.code === "STREAM_CONFLICT"
        ? 409
        : result.error.code === "NOT_MEMBER"
          ? 403
          : result.error.code === "PERMISSION_DENIED"
            ? 403
            : 400;
    return c.json(result, status);
  }

  return c.json(result, 201);
});

// POST /messages/stream/:streamId - Append to stream
messageRoutes.post("/stream/:streamId", async (c) => {
  const streamId = c.req.param("streamId");
  const { userId, content } = await c.req.json();

  if (!userId || content === undefined) {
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

  const result = await streamService.appendToStream(streamId, userId, content);

  if (!result.ok) {
    const status =
      result.error.code === "STREAM_NOT_FOUND"
        ? 404
        : result.error.code === "STREAM_FORBIDDEN"
          ? 403
          : result.error.code === "CONTENT_TOO_LONG"
            ? 400
            : result.error.code === "STREAM_TIMEOUT"
              ? 400
              : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// POST /messages/stream/:streamId/end - End stream
messageRoutes.post("/stream/:streamId/end", async (c) => {
  const streamId = c.req.param("streamId");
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

  const result = await streamService.endStream(streamId, userId);

  if (!result.ok) {
    const status =
      result.error.code === "STREAM_NOT_FOUND"
        ? 404
        : result.error.code === "STREAM_FORBIDDEN"
          ? 403
          : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

export { messageRoutes };
