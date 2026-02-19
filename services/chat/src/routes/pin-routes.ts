// Internal pin routes for Chat Service (F016)
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as pinService from "../services/pin-service";
import { publishMessagePinned, publishMessageUnpinned } from "../lib/pubsub";
import { db, users } from "@commune/db";
import { eq } from "drizzle-orm";

const pinRoutes = new Hono();

// POST /pins - Pin a message
pinRoutes.post("/", async (c) => {
  const { messageId, userId } = await c.req.json();

  if (!messageId || !userId) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "messageId and userId required",
        },
      },
      400,
    );
  }

  const result = await pinService.pinMessage(messageId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  // Get user info for event
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  // Publish event to Redis
  await publishMessagePinned(
    result.value.serverId,
    result.value.channelId,
    messageId,
    {
      id: userId,
      username: user?.username || "Unknown",
    },
    result.value.pinnedAt,
  );

  return c.json(result, 201);
});

// DELETE /pins - Unpin a message
pinRoutes.delete("/", async (c) => {
  const { messageId, userId } = await c.req.json();

  if (!messageId || !userId) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "messageId and userId required",
        },
      },
      400,
    );
  }

  const result = await pinService.unpinMessage(messageId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  // Publish event to Redis
  await publishMessageUnpinned(
    result.value.serverId,
    result.value.channelId,
    messageId,
  );

  return c.json(result);
});

// GET /pins/channel/:channelId - Get all pinned messages for a channel
pinRoutes.get("/channel/:channelId", async (c) => {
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

  const result = await pinService.getPinnedMessages(channelId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

export { pinRoutes };
