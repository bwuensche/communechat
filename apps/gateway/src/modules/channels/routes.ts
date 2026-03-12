// Channel and category API routes

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import {
  createCategorySchema,
  updateCategorySchema,
  createChannelSchema,
  updateChannelSchema,
  reorderChannelsSchema,
} from "@commune/utils";

import * as channelService from "./service";
import * as channelOverrideService from "./override-service";
import { authMiddleware } from "../../platform/auth-middleware";
import { publishChannelCrudEvent } from "../../platform/pubsub";

// 64-bit unsigned max — matches PostgreSQL BIGINT storage
const MAX_PERMISSION_BITMAP = (1n << 64n) - 1n;

const permissionBitmapField = z.string().refine((val) => {
  try {
    const b = BigInt(val);
    return b >= 0n && b <= MAX_PERMISSION_BITMAP;
  } catch {
    return false;
  }
}, "Invalid permission bitmap: must be a non-negative integer within 64-bit range");

// Schema for channel permission overrides
const channelOverrideSchema = z.object({
  allow: permissionBitmapField,
  deny: permissionBitmapField,
});

const channelRoutes = new Hono()
  // All channel routes require authentication
  .use("*", authMiddleware)

  // ============ Server-scoped routes ============

  /**
   * List all channels for a server, grouped by category.
   * Returns categories with nested channels plus uncategorized channels. Requires membership.
   * @param {string} serverId - Server ID (path)
   * @returns {200} { categories: Array<Category & { channels: Channel[] }>, uncategorized: Channel[] }
   * @throws {403} NOT_MEMBER - caller is not a server member
   */
  .get("/servers/:serverId/channels", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    const result = await channelService.getServerChannels(serverId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_MEMBER" ? 403 : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  })
  /**
   * Create a new channel category within a server. Requires membership and
   * MANAGE_CHANNELS permission. Publishes a category:create real-time event.
   * @param {string} serverId - Server ID (path)
   * @param {string} json.name - Category name
   * @param {number} [json.position] - Display position
   * @returns {201} { category: Category }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   */
  .post(
    "/servers/:serverId/categories",
    zValidator("json", createCategorySchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const { name, position } = c.req.valid("json");

      const result = await channelService.createCategory(
        serverId,
        userId,
        name,
        position,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : 400;
        return c.json({ code, message }, status);
      }

      // Publish category:create event for real-time sync
      publishChannelCrudEvent(serverId, {
        type: "category:create",
        serverId,
        categoryId: result.value.id,
        name: result.value.name,
        position: result.value.position,
        createdAt: String(result.value.createdAt),
      }).catch((err) =>
        console.error("Failed to publish category:create event:", err),
      );

      return c.json({ category: result.value }, 201);
    },
  )
  /**
   * Create a new text or voice channel within a server. Requires membership and
   * MANAGE_CHANNELS permission. Publishes a channel:create real-time event.
   * @param {string} serverId - Server ID (path)
   * @param {string} json.name - Channel name
   * @param {string} [json.type] - "text" or "voice" (default "text")
   * @param {string} [json.categoryId] - Category to place channel in
   * @param {string} [json.topic] - Channel topic
   * @param {number} [json.position] - Display position
   * @returns {201} { channel: Channel }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CATEGORY_NOT_FOUND - specified category does not exist
   */
  .post(
    "/servers/:serverId/channels",
    zValidator("json", createChannelSchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const data = c.req.valid("json");

      const result = await channelService.createChannel(serverId, userId, data);

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : code === "CATEGORY_NOT_FOUND"
                ? 404
                : 400;
        return c.json({ code, message }, status);
      }

      // Publish channel:create event for real-time sync
      publishChannelCrudEvent(serverId, {
        type: "channel:create",
        serverId,
        channelId: result.value.id,
        name: result.value.name,
        channelType: result.value.type,
        categoryId: result.value.categoryId,
        topic: result.value.topic,
        position: result.value.position,
        createdAt: String(result.value.createdAt),
      }).catch((err) =>
        console.error("Failed to publish channel:create event:", err),
      );

      return c.json({ channel: result.value }, 201);
    },
  )
  /**
   * Bulk reorder channels and optionally move them between categories.
   * Requires membership and MANAGE_CHANNELS permission. Publishes a channels:reorder event.
   * @param {string} serverId - Server ID (path)
   * @param {Array} json.channels - Array of { id, position, categoryId? }
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   */
  .patch(
    "/servers/:serverId/channels/positions",
    zValidator("json", reorderChannelsSchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const { channels } = c.req.valid("json");

      const result = await channelService.reorderChannels(
        serverId,
        userId,
        channels,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : 400;
        return c.json({ code, message }, status);
      }

      // Publish channels:reorder event for real-time sync
      publishChannelCrudEvent(serverId, {
        type: "channels:reorder",
        serverId,
        positions: channels,
      }).catch((err) =>
        console.error("Failed to publish channels:reorder event:", err),
      );

      return c.json({ success: true });
    },
  )

  // ============ Category routes ============

  /**
   * Update a category's name or position. Requires server membership and
   * MANAGE_CHANNELS permission. Publishes a category:update real-time event.
   * @param {string} categoryId - Category ID (path)
   * @param {string} [json.name] - New category name
   * @param {number} [json.position] - New display position
   * @returns {200} { category: Category }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CATEGORY_NOT_FOUND
   */
  .patch(
    "/categories/:categoryId",
    zValidator("json", updateCategorySchema),
    async (c) => {
      const userId = c.get("userId");
      const categoryId = c.req.param("categoryId");
      const updates = c.req.valid("json");

      const result = await channelService.updateCategory(
        categoryId,
        userId,
        updates,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : code === "CATEGORY_NOT_FOUND"
                ? 404
                : 400;
        return c.json({ code, message }, status);
      }

      // Publish category:update event for real-time sync
      publishChannelCrudEvent(result.value.serverId, {
        type: "category:update",
        serverId: result.value.serverId,
        categoryId: result.value.id,
        name: result.value.name,
        position: result.value.position,
      }).catch((err) =>
        console.error("Failed to publish category:update event:", err),
      );

      return c.json({ category: result.value });
    },
  )
  /**
   * Delete a category. Channels in the category become uncategorized.
   * Requires server membership and MANAGE_CHANNELS permission.
   * Publishes a category:delete real-time event.
   * @param {string} categoryId - Category ID (path)
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CATEGORY_NOT_FOUND
   */
  .delete("/categories/:categoryId", async (c) => {
    const userId = c.get("userId");
    const categoryId = c.req.param("categoryId");

    const result = await channelService.deleteCategory(categoryId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "CATEGORY_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    // Publish category:delete event for real-time sync
    publishChannelCrudEvent(result.value.serverId, {
      type: "category:delete",
      serverId: result.value.serverId,
      categoryId,
    }).catch((err) =>
      console.error("Failed to publish category:delete event:", err),
    );

    return c.json({ success: true });
  })

  // ============ Channel routes ============

  /**
   * Get a single channel by ID. Requires membership in the channel's server.
   * @param {string} channelId - Channel ID (path)
   * @returns {200} { channel: Channel }
   * @throws {403} NOT_MEMBER
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .get("/channels/:channelId", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await channelService.getChannel(channelId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "CHANNEL_NOT_FOUND" ? 404 : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ channel: result.value });
  })
  /**
   * Update a channel's name, topic, category, or position. Requires server membership
   * and MANAGE_CHANNELS permission. Publishes a channel:update real-time event.
   * @param {string} channelId - Channel ID (path)
   * @param {string} [json.name] - New channel name
   * @param {string|null} [json.topic] - New topic
   * @param {string|null} [json.categoryId] - Move to a different category
   * @param {number} [json.position] - New display position
   * @returns {200} { channel: Channel }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CHANNEL_NOT_FOUND | CATEGORY_NOT_FOUND
   */
  .patch(
    "/channels/:channelId",
    zValidator("json", updateChannelSchema),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const updates = c.req.valid("json");

      const result = await channelService.updateChannel(
        channelId,
        userId,
        updates,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : code === "CHANNEL_NOT_FOUND"
                ? 404
                : code === "CATEGORY_NOT_FOUND"
                  ? 404
                  : 400;
        return c.json({ code, message }, status);
      }

      // Publish channel:update event for real-time sync
      publishChannelCrudEvent(result.value.serverId, {
        type: "channel:update",
        serverId: result.value.serverId,
        channelId: result.value.id,
        name: result.value.name,
        channelType: result.value.type,
        categoryId: result.value.categoryId,
        topic: result.value.topic,
        position: result.value.position,
      }).catch((err) =>
        console.error("Failed to publish channel:update event:", err),
      );

      return c.json({ channel: result.value });
    },
  )
  /**
   * Delete a channel. Requires server membership and MANAGE_CHANNELS permission.
   * Publishes a channel:delete real-time event.
   * @param {string} channelId - Channel ID (path)
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .delete("/channels/:channelId", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await channelService.deleteChannel(channelId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "CHANNEL_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    // Publish channel:delete event for real-time sync
    publishChannelCrudEvent(result.value.serverId, {
      type: "channel:delete",
      serverId: result.value.serverId,
      channelId,
    }).catch((err) =>
      console.error("Failed to publish channel:delete event:", err),
    );

    return c.json({ success: true });
  })

  // ============ Channel permission overrides (F005) ============

  /**
   * List all role-based permission overrides for a channel. Requires server membership
   * and MANAGE_CHANNELS permission. Returns overrides with role metadata.
   * @param {string} channelId - Channel ID (path)
   * @returns {200} { overrides: ChannelOverride[] }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .get("/channels/:channelId/overrides", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await channelOverrideService.getChannelOverrides(
      channelId,
      userId,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "CHANNEL_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ overrides: result.value });
  })
  /**
   * Create or update a permission override for a role in a channel.
   * Requires server membership and MANAGE_CHANNELS permission. Allow/deny are
   * 64-bit permission bitmaps as strings. Publishes a channel:override_updated event.
   * @param {string} channelId - Channel ID (path)
   * @param {string} roleId - Role ID (path)
   * @param {string} json.allow - Permission bitmap to allow (numeric string)
   * @param {string} json.deny - Permission bitmap to deny (numeric string)
   * @returns {200} { override: ChannelOverride }
   * @throws {400} INVALID_INPUT - invalid permission bitmap values
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CHANNEL_NOT_FOUND | ROLE_NOT_FOUND
   */
  .put(
    "/channels/:channelId/overrides/:roleId",
    zValidator("json", channelOverrideSchema),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const roleId = c.req.param("roleId");
      const { allow, deny } = c.req.valid("json");

      // Convert string to BigInt
      let allowBigInt: bigint;
      let denyBigInt: bigint;
      try {
        allowBigInt = BigInt(allow);
        denyBigInt = BigInt(deny);
      } catch {
        return c.json(
          { code: "INVALID_INPUT", message: "Invalid permission values" },
          400,
        );
      }

      const result = await channelOverrideService.setChannelOverride(
        channelId,
        roleId,
        allowBigInt,
        denyBigInt,
        userId,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : code === "CHANNEL_NOT_FOUND"
                ? 404
                : code === "ROLE_NOT_FOUND"
                  ? 404
                  : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ override: result.value });
    },
  )
  /**
   * Delete a permission override for a role in a channel.
   * Requires server membership and MANAGE_CHANNELS permission.
   * Publishes a channel:override_deleted event.
   * @param {string} channelId - Channel ID (path)
   * @param {string} roleId - Role ID (path)
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CHANNEL_NOT_FOUND | OVERRIDE_NOT_FOUND
   */
  .delete("/channels/:channelId/overrides/:roleId", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const roleId = c.req.param("roleId");

    const result = await channelOverrideService.deleteChannelOverride(
      channelId,
      roleId,
      userId,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "CHANNEL_NOT_FOUND"
              ? 404
              : code === "OVERRIDE_NOT_FOUND"
                ? 404
                : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  });

export { channelRoutes };
