// Bot CRUD routes for Bots Service
// Called by Gateway (which handles auth) - requests include userId in body/query

import { Hono } from "hono";
import * as botService from "../services/bot-service";
import { triggerService } from "../services/trigger-service";

export const botRoutes = new Hono();

// Create bot
botRoutes.post("/servers/:serverId/bots", async (c) => {
  const serverId = c.req.param("serverId");
  const body = await c.req.json();
  const { userId, name, webhookUrl, description, avatarUrl, config } = body;

  if (!userId) {
    return c.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Missing userId" } },
      401,
    );
  }
  if (!name || !webhookUrl) {
    return c.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "name and webhookUrl are required",
        },
      },
      400,
    );
  }

  const result = await botService.createBot(serverId, userId, {
    name,
    webhookUrl,
    description,
    avatarUrl,
    config,
  });

  if (!result.ok) {
    return c.json(
      { ok: false, error: { code: "CREATE_FAILED", message: result.error } },
      400,
    );
  }

  // Register with trigger service
  triggerService.addBot(result.value);

  return c.json({ ok: true, value: result.value }, 201);
});

// List bots for a server
botRoutes.get("/servers/:serverId/bots", async (c) => {
  const serverId = c.req.param("serverId");
  const bots = await botService.listBots(serverId);

  // Strip webhook secrets from list responses
  const publicBots = bots.map(({ webhookSecret: _secret, ...rest }) => rest);
  return c.json({ ok: true, value: publicBots });
});

// Get bot details
botRoutes.get("/bots/:botId", async (c) => {
  const botId = c.req.param("botId");
  const bot = await botService.getBot(botId);

  if (!bot) {
    return c.json(
      { ok: false, error: { code: "NOT_FOUND", message: "Bot not found" } },
      404,
    );
  }

  return c.json({ ok: true, value: bot });
});

// Update bot
botRoutes.patch("/bots/:botId", async (c) => {
  const botId = c.req.param("botId");
  const body = await c.req.json();
  const { userId, ...updates } = body;

  if (!userId) {
    return c.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Missing userId" } },
      401,
    );
  }

  const result = await botService.updateBot(botId, userId, updates);

  if (!result.ok) {
    return c.json(
      { ok: false, error: { code: "UPDATE_FAILED", message: result.error } },
      400,
    );
  }

  // Update in trigger service
  triggerService.updateBot(result.value);

  return c.json({ ok: true, value: result.value });
});

// Delete bot
botRoutes.delete("/bots/:botId", async (c) => {
  const botId = c.req.param("botId");
  const body = await c.req.json();
  const { userId } = body;

  if (!userId) {
    return c.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Missing userId" } },
      401,
    );
  }

  // Get bot before deleting (for trigger service cleanup)
  const bot = await botService.getBot(botId);

  const result = await botService.deleteBot(botId, userId);

  if (!result.ok) {
    return c.json(
      { ok: false, error: { code: "DELETE_FAILED", message: result.error } },
      400,
    );
  }

  // Remove from trigger service
  if (bot) {
    triggerService.removeBot(bot.id, bot.serverId, bot.userId);
  }

  return c.json({ ok: true });
});

// Get bot invocations (debug log)
botRoutes.get("/bots/:botId/invocations", async (c) => {
  const botId = c.req.param("botId");
  const invocations = await botService.getInvocations(botId);
  return c.json({ ok: true, value: invocations });
});
