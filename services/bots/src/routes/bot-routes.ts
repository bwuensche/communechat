// Bot CRUD routes for Bots Service
// Called by Gateway (which handles auth) - requests include userId in body/query

import { Hono } from "hono";
import * as botService from "../services/bot-service";
import * as replyService from "../services/reply-service";
import { triggerService } from "../services/trigger-service";
import { validateWebhookUrl } from "../lib/url-validator";

const MAX_REPLY_CONTENT_LENGTH = 4000;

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

  const urlCheck = validateWebhookUrl(webhookUrl);
  if (!urlCheck.ok) {
    return c.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: `Invalid webhookUrl: ${urlCheck.error}`,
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
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Missing userId" } },
      401,
    );
  }

  const result = await botService.listBots(serverId, userId);

  if (!result.ok) {
    return c.json(
      { ok: false, error: { code: "FORBIDDEN", message: result.error } },
      403,
    );
  }

  // Strip webhook secrets from list responses
  const publicBots = result.value.map(
    ({ webhookSecret: _secret, ...rest }) => rest,
  );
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

  // Strip webhook secret from response (same as list endpoint)
  const { webhookSecret: _secret, ...publicBot } = bot;
  return c.json({ ok: true, value: publicBot });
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

  if (updates.webhookUrl) {
    const urlCheck = validateWebhookUrl(updates.webhookUrl);
    if (!urlCheck.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: `Invalid webhookUrl: ${urlCheck.error}`,
          },
        },
        400,
      );
    }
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

// Regenerate bot webhook secret
botRoutes.post("/bots/:botId/regenerate-secret", async (c) => {
  const botId = c.req.param("botId");
  const body = await c.req.json();
  const { userId } = body;

  if (!userId) {
    return c.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Missing userId" } },
      401,
    );
  }

  const result = await botService.regenerateSecret(botId, userId);

  if (!result.ok) {
    return c.json(
      {
        ok: false,
        error: { code: "REGENERATE_FAILED", message: result.error },
      },
      400,
    );
  }

  return c.json({ ok: true, value: result.value });
});

// Get bot invocations (debug log)
botRoutes.get("/bots/:botId/invocations", async (c) => {
  const botId = c.req.param("botId");
  const invocations = await botService.getInvocations(botId);
  return c.json({ ok: true, value: invocations });
});

// POST /bots/:botId/reply - Bot replies via HMAC signature auth (no user auth)
botRoutes.post("/bots/:botId/reply", async (c) => {
  const botId = c.req.param("botId");
  const signature = c.req.header("X-Commune-Signature");

  if (!signature) {
    return c.json(
      {
        ok: false,
        error: {
          code: "MISSING_SIGNATURE",
          message: "X-Commune-Signature header is required",
        },
      },
      401,
    );
  }

  const rawBody = await c.req.text();
  let payload: { channelId: string; content: string };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON",
        },
      },
      400,
    );
  }

  if (!payload.channelId || !payload.content) {
    return c.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "channelId and content are required",
        },
      },
      400,
    );
  }

  if (payload.content.length > MAX_REPLY_CONTENT_LENGTH) {
    return c.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: `content exceeds maximum length of ${MAX_REPLY_CONTENT_LENGTH} characters`,
        },
      },
      400,
    );
  }

  const result = await replyService.handleBotReply(
    botId,
    rawBody,
    signature,
    payload,
  );

  if (!result.ok) {
    return c.json({ ok: false, error: result.error }, result.status);
  }

  return c.json({ ok: true, value: result.value });
});
