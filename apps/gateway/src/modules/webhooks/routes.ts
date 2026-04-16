// F057: Webhook management routes
// CRUD for inbound webhooks — mounted at /api/v1/servers/:serverId/webhooks

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import * as webhookService from "./service";
import { getDeliveries } from "./ingest-service";

const createWebhookSchema = z.object({
  name: z.string().min(1).max(64),
  channelId: z.uuid(),
  webhookType: z
    .enum(["generic", "alertmanager", "grafana", "github", "gitlab"])
    .optional(),
  avatarUrl: z
    .url()
    .max(512)
    .refine(
      (url) => url.startsWith("https://") || url.startsWith("http://"),
      "Avatar URL must use http or https",
    )
    .optional(),
});

const updateWebhookSchema = z.object({
  name: z.string().min(1).max(64).optional(),
  channelId: z.uuid().optional(),
  webhookType: z
    .enum(["generic", "alertmanager", "grafana", "github", "gitlab"])
    .optional(),
});

const deliveriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const webhookManagementRoutes = new Hono()
  .use("*", authMiddleware)

  /**
   * Create a new inbound webhook for a server channel.
   * Rate-limited to prevent abuse.
   * @param {string} param.serverId - Server ID
   * @param {string} json.name - Webhook name (1-64 chars)
   * @param {string} json.channelId - Target channel UUID
   * @param {string} [json.webhookType] - Formatter type (generic|alertmanager|grafana)
   * @param {string} [json.avatarUrl] - Avatar URL for webhook actor
   * @returns {201} WebhookCreateResponse (webhook, token, url)
   * @throws {403} PERMISSION_DENIED - Missing MANAGE_SERVER
   * @throws {404} CHANNEL_NOT_FOUND
   * @throws {429} RATE_LIMITED
   */
  .post(
    "/servers/:serverId/webhooks",
    zValidator("json", createWebhookSchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const data = c.req.valid("json");

      // Rate limit webhook creation
      const rateLimit = await checkRateLimitGeneric(
        userId,
        "webhookCreate",
        RATE_LIMITS.webhookCreate,
      );
      if (!rateLimit.allowed) {
        return c.json(
          {
            code: "RATE_LIMITED",
            message:
              "Too many webhook creation attempts. Please try again later.",
          },
          429,
        );
      }

      const result = await webhookService.createWebhook(
        serverId,
        data.channelId,
        userId,
        data,
      );

      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value, 201);
    },
  )

  /**
   * List all active webhooks for a server.
   * @param {string} param.serverId - Server ID
   * @returns {200} WebhookWithChannel[]
   * @throws {403} PERMISSION_DENIED - Missing MANAGE_SERVER
   */
  .get("/servers/:serverId/webhooks", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    const result = await webhookService.listWebhooks(serverId, userId);

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

  /**
   * Get a single webhook by ID.
   * @param {string} param.serverId - Server ID
   * @param {string} param.webhookId - Webhook ID
   * @returns {200} Webhook
   * @throws {403} PERMISSION_DENIED
   * @throws {404} NOT_FOUND
   */
  .get("/servers/:serverId/webhooks/:webhookId", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const webhookId = c.req.param("webhookId");

    const result = await webhookService.getWebhook(webhookId, serverId, userId);

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

  /**
   * Update a webhook's name, channel, or type.
   * @param {string} param.serverId - Server ID
   * @param {string} param.webhookId - Webhook ID
   * @param {string} [json.name] - New name
   * @param {string} [json.channelId] - New target channel
   * @param {string} [json.webhookType] - New formatter type
   * @returns {200} Webhook
   * @throws {403} PERMISSION_DENIED
   * @throws {404} NOT_FOUND
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .patch(
    "/servers/:serverId/webhooks/:webhookId",
    zValidator("json", updateWebhookSchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const webhookId = c.req.param("webhookId");
      const data = c.req.valid("json");

      const result = await webhookService.updateWebhook(
        webhookId,
        serverId,
        userId,
        data,
      );

      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value);
    },
  )

  /**
   * Soft delete a webhook.
   * @param {string} param.serverId - Server ID
   * @param {string} param.webhookId - Webhook ID
   * @returns {200} { deleted: true }
   * @throws {403} PERMISSION_DENIED
   * @throws {404} NOT_FOUND
   */
  .delete("/servers/:serverId/webhooks/:webhookId", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const webhookId = c.req.param("webhookId");

    const result = await webhookService.deleteWebhook(
      webhookId,
      serverId,
      userId,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

  /**
   * Regenerate a webhook's token. Returns the new raw token (shown once).
   * @param {string} param.serverId - Server ID
   * @param {string} param.webhookId - Webhook ID
   * @returns {200} WebhookRegenerateResponse (token, url)
   * @throws {403} PERMISSION_DENIED
   * @throws {404} NOT_FOUND
   */
  .post("/servers/:serverId/webhooks/:webhookId/regenerate", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const webhookId = c.req.param("webhookId");

    const result = await webhookService.regenerateToken(
      webhookId,
      serverId,
      userId,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

  /**
   * Send a test message through the webhook.
   * @param {string} param.serverId - Server ID
   * @param {string} param.webhookId - Webhook ID
   * @returns {200} { messageId: string }
   * @throws {403} PERMISSION_DENIED
   * @throws {404} NOT_FOUND
   */
  .post("/servers/:serverId/webhooks/:webhookId/test", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const webhookId = c.req.param("webhookId");

    const result = await webhookService.testWebhook(
      webhookId,
      serverId,
      userId,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

  /**
   * Get delivery log for a webhook.
   * @param {string} param.serverId - Server ID
   * @param {string} param.webhookId - Webhook ID
   * @param {number} [query.limit=50] - Max entries (1-100)
   * @param {number} [query.offset=0] - Offset for pagination
   * @returns {200} WebhookDelivery[]
   * @throws {403} PERMISSION_DENIED
   * @throws {404} NOT_FOUND
   */
  .get(
    "/servers/:serverId/webhooks/:webhookId/deliveries",
    zValidator("query", deliveriesQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const webhookId = c.req.param("webhookId");
      const { limit, offset } = c.req.valid("query");

      // Verify webhook exists and user has permission
      const webhookCheck = await webhookService.getWebhook(
        webhookId,
        serverId,
        userId,
      );
      if (!webhookCheck.ok) return serviceError(c, webhookCheck.error);

      const result = await getDeliveries(webhookId, limit, offset);

      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value);
    },
  );

export { webhookManagementRoutes };
