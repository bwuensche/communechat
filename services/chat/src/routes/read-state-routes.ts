// Internal read state routes for Chat Service (F035: Unread Messages Separator)
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as readStateService from "../services/read-state-service";
import { checkChannelPermission } from "../lib/permissions";
import { Permissions } from "@commune/types";

const readStateRoutes = new Hono();

// GET /read-state/channel/:channelId - Get read state for a channel
readStateRoutes.get("/channel/:channelId", async (c) => {
  const channelId = c.req.param("channelId");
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

  const result = await readStateService.getChannelReadState(channelId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// PUT /read-state/channel/:channelId - Mark channel as read
readStateRoutes.put("/channel/:channelId", async (c) => {
  const channelId = c.req.param("channelId");
  const { userId, upToMessageId } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await readStateService.markChannelAsRead(
    channelId,
    userId,
    upToMessageId,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// GET /read-state/channel/:channelId/first-unread - Get first unread message ID
readStateRoutes.get("/channel/:channelId/first-unread", async (c) => {
  const channelId = c.req.param("channelId");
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

  const result = await readStateService.getFirstUnreadMessageId(
    channelId,
    userId,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// GET /read-state/server/:serverId/unread-counts - Get unread counts for all channels
readStateRoutes.get("/server/:serverId/unread-counts", async (c) => {
  const serverId = c.req.param("serverId");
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

  const result = await readStateService.getUnreadCountsForServer(
    serverId,
    userId,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// POST /read-state/channel/:channelId/initialize - Initialize read state (for joining)
readStateRoutes.post("/channel/:channelId/initialize", async (c) => {
  const channelId = c.req.param("channelId");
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

  // Check VIEW_CHANNELS permission before initializing read state
  const permCheck = await checkChannelPermission(
    userId,
    channelId,
    Permissions.VIEW_CHANNELS,
    "You do not have permission to view this channel",
  );
  if (!permCheck.ok) {
    return c.json(permCheck, 403);
  }

  const result = await readStateService.initializeReadState(channelId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result, 201);
});

export { readStateRoutes };
