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

/**
 * Create a new webhook bot in a server.
 * Requires server membership. Proxies to the Bots Service.
 * @param {string} params.serverId - The server to create the bot in
 * @param {object} body - Bot configuration (name, webhookUrl, description, avatarUrl, config)
 * @returns {201} The created bot object
 * @throws {403} User is not a member of the server
 * @throws {400} Invalid input or bot creation failed
 * @throws {503} SERVICE_UNAVAILABLE - Bots service is down
 */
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

/**
 * List all bots in a server. Requires server membership.
 * @param {string} params.serverId - The server to list bots for
 * @returns {200} Array of bot objects
 * @throws {403} User is not a member of the server, or FORBIDDEN from bots service
 * @throws {503} SERVICE_UNAVAILABLE - Bots service is down
 */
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

/**
 * Get details for a specific bot. Verifies the requesting user
 * is a member of the bot's server after fetching the bot.
 * @param {string} params.botId - The bot ID
 * @returns {200} Bot details object
 * @throws {403} User is not a member of the bot's server
 * @throws {404} NOT_FOUND - Bot does not exist
 * @throws {503} SERVICE_UNAVAILABLE - Bots service is down
 */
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

/**
 * Update a bot's configuration (name, webhookUrl, description, etc.).
 * Authorization is handled by the Bots Service (owner check).
 * @param {string} params.botId - The bot ID
 * @param {object} body - Fields to update
 * @returns {200} Updated bot object
 * @throws {400} Invalid input or update failed
 * @throws {503} SERVICE_UNAVAILABLE - Bots service is down
 */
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

/**
 * Delete a bot. Authorization is handled by the Bots Service (owner check).
 * @param {string} params.botId - The bot ID
 * @returns {200} { ok: true }
 * @throws {400} Deletion failed (e.g. not the owner)
 * @throws {503} SERVICE_UNAVAILABLE - Bots service is down
 */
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

/**
 * Regenerate the webhook secret for a bot. The new secret is returned
 * in the response. Authorization is handled by the Bots Service.
 * @param {string} params.botId - The bot ID
 * @returns {200} { webhookSecret: string } - The new webhook secret
 * @throws {400} Regeneration failed (e.g. not the owner)
 * @throws {503} SERVICE_UNAVAILABLE - Bots service is down
 */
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

/**
 * Get the invocation log for a bot. Restricted to the bot's owner only.
 * Checks bot existence, server membership, and ownership before returning.
 * @param {string} params.botId - The bot ID
 * @returns {200} Array of invocation log entries
 * @throws {403} User is not a server member, or is not the bot owner (FORBIDDEN)
 * @throws {404} NOT_FOUND - Bot does not exist
 * @throws {503} SERVICE_UNAVAILABLE - Bots service is down
 */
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
