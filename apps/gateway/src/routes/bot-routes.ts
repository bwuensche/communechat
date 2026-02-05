// Bot API routes (F024a)
// Gateway routes that proxy to Bots Service

import { Hono } from "hono";
import * as botsClient from "../lib/bots-client";
import { authMiddleware } from "../middleware/auth-middleware";

// Public bot routes (HMAC-authenticated, no JWT)
export const botPublicRoutes = new Hono();

// POST /api/v1/bots/:botId/reply - Bot reply via HMAC signature
botPublicRoutes.post("/bots/:botId/reply", async (c) => {
  const botId = c.req.param("botId");
  const signature = c.req.header("X-Commune-Signature");

  if (!signature) {
    return c.json(
      {
        code: "MISSING_SIGNATURE",
        message: "X-Commune-Signature header is required",
      },
      401,
    );
  }

  const rawBody = await c.req.text();
  const result = await botsClient.botReply(botId, rawBody, signature);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_FOUND"
        ? 404
        : code === "INVALID_SIGNATURE" || code === "MISSING_SIGNATURE"
          ? 401
          : code === "BOT_DISABLED"
            ? 403
            : code === "SERVICE_UNAVAILABLE"
              ? 503
              : 400;
    return c.json({ code, message }, status);
  }
  return c.json(result.value, 201);
});

export const botRoutes = new Hono();

// Auth middleware scoped to specific paths (not wildcard, which would
// leak into other sub-apps mounted at the same prefix in Hono)
botRoutes.use("/servers/*", authMiddleware);
botRoutes.use("/bots/:botId", async (c, next) => {
  if (c.req.path.endsWith("/reply")) return next();
  return authMiddleware(c, next);
});
botRoutes.use("/bots/:botId/regenerate-secret", authMiddleware);
botRoutes.use("/bots/:botId/invocations", authMiddleware);

// POST /api/v1/servers/:serverId/bots - Create a bot
botRoutes.post("/servers/:serverId/bots", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");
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
  const botId = c.req.param("botId");
  const result = await botsClient.getBot(botId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_FOUND" ? 404 : code === "SERVICE_UNAVAILABLE" ? 503 : 400;
    return c.json({ code, message }, status);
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
  const botId = c.req.param("botId");
  const result = await botsClient.getBotInvocations(botId);

  if (!result.ok) {
    const { code, message } = result.error;
    return c.json({ code, message }, 503);
  }
  return c.json(result.value);
});
