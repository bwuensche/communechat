// Internal reaction routes for Chat Service (F012)
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as reactionService from "../services/reaction-service";
import { publishReactionAdded, publishReactionRemoved } from "../lib/pubsub";

const reactionRoutes = new Hono();

// POST /reactions - Add a reaction to a message
reactionRoutes.post("/", async (c) => {
  const { messageId, userId, emoji } = await c.req.json();

  if (!messageId || !userId || !emoji) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "messageId, userId, and emoji required",
        },
      },
      400,
    );
  }

  const result = await reactionService.addReaction(messageId, userId, emoji);

  if (!result.ok) {
    return c.json(result, 400);
  }

  // If this replaced an existing reaction, emit removal event first
  if (result.value.replacedEmoji) {
    await publishReactionRemoved(
      result.value.serverId,
      result.value.channelId,
      messageId,
      result.value.replacedEmoji,
      result.value.userId,
    );
  }

  // Publish reaction:added event to Redis
  await publishReactionAdded(
    result.value.serverId,
    result.value.channelId,
    messageId,
    {
      emoji: result.value.emoji,
      userId: result.value.userId,
      username: result.value.username,
    },
  );

  return c.json(result, 201);
});

// DELETE /reactions - Remove a reaction from a message
reactionRoutes.delete("/", async (c) => {
  const { messageId, userId, emoji, targetUserId } = await c.req.json();

  if (!messageId || !userId || !emoji) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "messageId, userId, and emoji required",
        },
      },
      400,
    );
  }

  const result = await reactionService.removeReaction(
    messageId,
    userId,
    emoji,
    targetUserId,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  // Publish event to Redis
  await publishReactionRemoved(
    result.value.serverId,
    result.value.channelId,
    messageId,
    emoji,
    result.value.userId,
  );

  return c.json(result);
});

// GET /reactions/message/:messageId - Get all reactions for a message
reactionRoutes.get("/message/:messageId", async (c) => {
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

  const result = await reactionService.getMessageReactions(messageId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

export { reactionRoutes };
