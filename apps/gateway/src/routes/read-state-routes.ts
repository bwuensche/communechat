// Read State API routes (F035: Unread Messages Separator)
// Exposes read state endpoints to the frontend

import { Hono } from "hono";
import * as chatClient from "../lib/chat-client";
import { authMiddleware } from "../middleware/auth-middleware";

const readStateRoutes = new Hono();

// All read state routes require authentication
readStateRoutes.use("*", authMiddleware);

// GET /api/v1/channels/:channelId/read-state - Get read state for a channel
readStateRoutes.get("/channels/:channelId/read-state", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await chatClient.getChannelReadState(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "CHANNEL_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ ok: true, value: result.value });
});

// PUT /api/v1/channels/:channelId/read-state - Mark channel as read
readStateRoutes.put("/channels/:channelId/read-state", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");
  const body = await c.req.json().catch(() => ({}));
  const upToMessageId = body.upToMessageId;

  const result = await chatClient.markChannelAsRead(
    channelId,
    userId,
    upToMessageId,
  );

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "CHANNEL_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ ok: true, value: result.value });
});

// GET /api/v1/servers/:serverId/unread-counts - Get unread counts for all channels in a server
readStateRoutes.get("/servers/:serverId/unread-counts", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");

  const result = await chatClient.getUnreadCountsForServer(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "NOT_MEMBER" ? 403 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ ok: true, value: result.value });
});

export { readStateRoutes };
