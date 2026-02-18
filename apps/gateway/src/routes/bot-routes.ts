// Bot API routes (F024a)
// Gateway routes that proxy to Bots Service

import { Hono } from "hono";
import * as botsClient from "../lib/bots-client";
import { authMiddleware } from "../middleware/auth-middleware";
import { checkMembership } from "../lib/permissions";

export const botRoutes = new Hono();

// Auth middleware scoped to specific paths (not wildcard, which would
// leak into other sub-apps mounted at the same prefix in Hono)
botRoutes.use("/servers/*", authMiddleware);
botRoutes.use("/bots/:botId", authMiddleware);
botRoutes.use("/bots/:botId/regenerate-secret", authMiddleware);
botRoutes.use("/bots/:botId/invocations", authMiddleware);

// POST /api/v1/servers/:serverId/bots - Create a bot
botRoutes.post("/servers/:serverId/bots", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");

  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return c.json({ error: memberCheck.error.message }, 403);
  }

  const body = await c.req.json();

  const result = await botsClient.createBot(serverId, userId, body);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "SERVICE_UNAVAILABLE" ? 503 : 400;
    return c.json({ code, message }, status);
  }
  return c.json(result.value, 201);
});

// GET /api/v1/servers/:serverId/bots - List bots in a server
botRoutes.get("/servers/:serverId/bots", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");

  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return c.json({ error: memberCheck.error.message }, 403);
  }

  const result = await botsClient.listBots(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "FORBIDDEN" ? 403 : 503;
    return c.json({ code, message }, status);
  }
  return c.json(result.value);
});

// GET /api/v1/bots/:botId - Get bot details
botRoutes.get("/bots/:botId", async (c) => {
  const userId = c.get("userId");
  const botId = c.req.param("botId");
  const result = await botsClient.getBot(botId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_FOUND" ? 404 : code === "SERVICE_UNAVAILABLE" ? 503 : 400;
    return c.json({ code, message }, status);
  }

  // Check that requesting user is a member of the bot's server
  const bot = result.value as { serverId: string };
  const memberCheck = await checkMembership(userId, bot.serverId);
  if (!memberCheck.ok) {
    return c.json({ error: memberCheck.error.message }, 403);
  }

  return c.json(result.value);
});

// PATCH /api/v1/bots/:botId - Update a bot
botRoutes.patch("/bots/:botId", async (c) => {
  const userId = c.get("userId");
  const botId = c.req.param("botId");
  const body = await c.req.json();

  const result = await botsClient.updateBot(botId, userId, body);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "SERVICE_UNAVAILABLE" ? 503 : 400;
    return c.json({ code, message }, status);
  }
  return c.json(result.value);
});

// DELETE /api/v1/bots/:botId - Delete a bot
botRoutes.delete("/bots/:botId", async (c) => {
  const userId = c.get("userId");
  const botId = c.req.param("botId");

  const result = await botsClient.deleteBot(botId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "SERVICE_UNAVAILABLE" ? 503 : 400;
    return c.json({ code, message }, status);
  }
  return c.json({ ok: true });
});

// POST /api/v1/bots/:botId/regenerate-secret - Regenerate webhook secret
botRoutes.post("/bots/:botId/regenerate-secret", async (c) => {
  const userId = c.get("userId");
  const botId = c.req.param("botId");

  const result = await botsClient.regenerateSecret(botId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "SERVICE_UNAVAILABLE" ? 503 : 400;
    return c.json({ code, message }, status);
  }
  return c.json(result.value);
});

// GET /api/v1/bots/:botId/invocations - Get bot invocation log
botRoutes.get("/bots/:botId/invocations", async (c) => {
  const userId = c.get("userId");
  const botId = c.req.param("botId");

  // Get bot to check ownership and membership
  const botResult = await botsClient.getBot(botId);
  if (!botResult.ok) {
    const { code, message } = botResult.error;
    const status =
      code === "NOT_FOUND" ? 404 : code === "SERVICE_UNAVAILABLE" ? 503 : 400;
    return c.json({ code, message }, status);
  }

  const bot = botResult.value as { serverId: string; ownerId: string };

  // Check membership in the bot's server
  const memberCheck = await checkMembership(userId, bot.serverId);
  if (!memberCheck.ok) {
    return c.json({ error: memberCheck.error.message }, 403);
  }

  // Restrict invocations to the bot's owner (sensitive operational data)
  if (bot.ownerId !== userId) {
    return c.json(
      { code: "FORBIDDEN", message: "Only the bot owner can view invocations" },
      403,
    );
  }

  const result = await botsClient.getBotInvocations(botId);
  if (!result.ok) {
    const { code, message } = result.error;
    return c.json({ code, message }, 503);
  }
  return c.json(result.value);
});
