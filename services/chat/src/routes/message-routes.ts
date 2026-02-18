// Internal message routes for Chat Service
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as messageService from "../services/message-service";
import * as streamService from "../services/stream-service";
import {
  publishMessageNew,
  publishMessageUpdated,
  publishMessageDeleted,
  publishComponentInteraction,
} from "../lib/pubsub";
import type { ComponentInteractionEvent } from "../lib/pubsub";
import { checkChannelPermission } from "../lib/permissions";
import { Permissions } from "@commune/types";

const messageRoutes = new Hono();

// POST /messages - Create a message
messageRoutes.post("/", async (c) => {
  const { channelId, authorId, content, fileIds, nonce, components } =
    await c.req.json();

  const result = await messageService.createMessage(
    channelId,
    authorId,
    content,
    fileIds,
    components,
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
  const authorId = c.req.query("authorId");
  const around = c.req.query("around");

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
    authorId,
    around,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// PATCH /messages/:messageId - Update a message
messageRoutes.patch("/:messageId", async (c) => {
  const messageId = c.req.param("messageId");
  const { userId, content, components } = await c.req.json();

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

  const result = await messageService.updateMessage(
    messageId,
    userId,
    content,
    components,
  );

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
  const { userId, components } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await streamService.endStream(streamId, userId, components);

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

// ============ Component interaction routes (GenUI) ============

// POST /messages/component-interaction - Handle component interaction
messageRoutes.post("/component-interaction", async (c) => {
  const {
    messageId,
    channelId,
    userId,
    username,
    action,
    kind,
    values,
    fields,
  } = await c.req.json();

  if (!messageId || !channelId || !userId || !username || !action || !kind) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message:
            "messageId, channelId, userId, username, action, and kind required",
        },
      },
      400,
    );
  }

  // Look up message to get serverId
  const channelInfo = await messageService.getChannelInfo(channelId);
  if (!channelInfo.ok) {
    return c.json(channelInfo, 400);
  }

  // Check VIEW_CHANNELS permission before publishing interaction
  const permCheck = await checkChannelPermission(
    userId,
    channelId,
    Permissions.VIEW_CHANNELS,
    "You do not have permission to interact with this channel",
  );
  if (!permCheck.ok) {
    return c.json(permCheck, 403);
  }

  const event: ComponentInteractionEvent = {
    type: "component:interaction",
    channelId,
    messageId,
    userId,
    username,
    action,
    kind,
    ...(values ? { values } : {}),
    ...(fields ? { fields } : {}),
  };

  await publishComponentInteraction(channelInfo.value.serverId, event);

  return c.json({ ok: true, value: { published: true } });
});

export { messageRoutes };
