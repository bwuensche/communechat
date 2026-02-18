// Message API routes (F004a)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  createMessageSchema,
  updateMessageSchema,
  getMessagesQuerySchema,
} from "@commune/utils";

import * as chatClient from "../lib/chat-client";
import { authMiddleware } from "../middleware/auth-middleware";
import { deleteMessageAttachments } from "../services/file-service";

const messageRoutes = new Hono();

// All message routes require authentication
messageRoutes.use("*", authMiddleware);

// ============ Channel-scoped routes ============

// GET /api/v1/channels/:channelId/messages - Get messages for a channel
messageRoutes.get(
  "/channels/:channelId/messages",
  zValidator("query", getMessagesQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { limit, before, after, authorId, around } = c.req.valid("query");

    const result = await chatClient.getMessages(channelId, userId, {
      limit,
      before,
      after,
      authorId,
      around,
    });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "CHANNEL_NOT_FOUND"
            ? 404
            : code === "SERVICE_UNAVAILABLE"
              ? 503
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  },
);

// POST /api/v1/channels/:channelId/messages - Create a message
messageRoutes.post(
  "/channels/:channelId/messages",
  zValidator("json", createMessageSchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { content, fileIds, nonce } = c.req.valid("json");
    // GenUI: Extract optional components (not in zod schema, read from raw body)
    const body = await c.req.json();
    const components = body.components;

    const result = await chatClient.createMessage(
      channelId,
      userId,
      content,
      fileIds,
      nonce,
      components,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "CHANNEL_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value }, 201);
  },
);

// ============ Message routes ============

// GET /api/v1/messages/:messageId - Get a single message
messageRoutes.get("/messages/:messageId", async (c) => {
  const userId = c.get("userId");
  const messageId = c.req.param("messageId");

  const result = await chatClient.getMessage(messageId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "MESSAGE_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ message: result.value });
});

// PATCH /api/v1/messages/:messageId - Update a message
messageRoutes.patch(
  "/messages/:messageId",
  zValidator("json", updateMessageSchema),
  async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");
    const { content } = c.req.valid("json");
    // GenUI: Extract optional components (not in zod schema, read from raw body)
    const body = await c.req.json();
    const components = body.components;

    const result = await chatClient.updateMessage(
      messageId,
      userId,
      content,
      components,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "NOT_AUTHOR"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : code === "MESSAGE_NOT_FOUND"
                ? 404
                : code === "MESSAGE_DELETED"
                  ? 400
                  : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value });
  },
);

// DELETE /api/v1/messages/:messageId - Delete a message (soft delete)
messageRoutes.delete("/messages/:messageId", async (c) => {
  const userId = c.get("userId");
  const messageId = c.req.param("messageId");

  const result = await chatClient.deleteMessage(messageId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER"
        ? 403
        : code === "PERMISSION_DENIED"
          ? 403
          : code === "NOT_AUTHOR"
            ? 403
            : code === "MESSAGE_NOT_FOUND"
              ? 404
              : code === "MESSAGE_DELETED"
                ? 400
                : 400;
    return c.json({ code, message }, status);
  }

  // Fire-and-forget: clean up file attachments
  deleteMessageAttachments(messageId);

  return c.json({ success: true });
});

// ============ Reaction routes (F012) ============

// PUT /api/v1/messages/:messageId/reactions/:emoji - Add reaction (idempotent)
messageRoutes.put("/messages/:messageId/reactions/:emoji", async (c) => {
  const userId = c.get("userId");
  const messageId = c.req.param("messageId");
  const emoji = decodeURIComponent(c.req.param("emoji"));

  const result = await chatClient.addReaction(messageId, userId, emoji);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER"
        ? 403
        : code === "PERMISSION_DENIED"
          ? 403
          : code === "MESSAGE_NOT_FOUND"
            ? 404
            : code === "INVALID_EMOJI"
              ? 400
              : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ reaction: result.value }, 201);
});

// DELETE /api/v1/messages/:messageId/reactions/:emoji - Remove own reaction
messageRoutes.delete("/messages/:messageId/reactions/:emoji", async (c) => {
  const userId = c.get("userId");
  const messageId = c.req.param("messageId");
  const emoji = decodeURIComponent(c.req.param("emoji"));
  const targetUserId = c.req.query("userId"); // For MANAGE_MESSAGES to remove others'

  const result = await chatClient.removeReaction(
    messageId,
    userId,
    emoji,
    targetUserId || undefined,
  );

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER"
        ? 403
        : code === "PERMISSION_DENIED"
          ? 403
          : code === "REACTION_NOT_FOUND"
            ? 404
            : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

// GET /api/v1/messages/:messageId/reactions - Get all reactions for a message
messageRoutes.get("/messages/:messageId/reactions", async (c) => {
  const userId = c.get("userId");
  const messageId = c.req.param("messageId");

  const result = await chatClient.getMessageReactions(messageId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "MESSAGE_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ reactions: result.value });
});

export { messageRoutes };
