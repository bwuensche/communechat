// Channel and category API routes
// Gateway routes that proxy to Chat Service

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

import * as chatClient from "../lib/chat-client";
import * as channelOverrideService from "../services/channel-override-service";
import { authMiddleware } from "../middleware/auth-middleware";
import { publishChannelCrudEvent } from "../lib/pubsub";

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

const channelRoutes = new Hono();

// All channel routes require authentication
channelRoutes.use("*", authMiddleware);

// ============ Server-scoped routes ============

// GET /api/v1/servers/:serverId/channels - List all channels for a server
channelRoutes.get("/servers/:serverId/channels", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");

  const result = await chatClient.getChannelsForServer(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "NOT_MEMBER" ? 403 : 400;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

// POST /api/v1/servers/:serverId/categories - Create category
channelRoutes.post(
  "/servers/:serverId/categories",
  zValidator("json", createCategorySchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const { name, position } = c.req.valid("json");

    const result = await chatClient.createCategory(serverId, userId, {
      name,
      position,
    });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "PERMISSION_DENIED" ? 403 : 400;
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
);

// POST /api/v1/servers/:serverId/channels - Create channel
channelRoutes.post(
  "/servers/:serverId/channels",
  zValidator("json", createChannelSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const data = c.req.valid("json");

    const result = await chatClient.createChannel(serverId, userId, data);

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
);

// PATCH /api/v1/servers/:serverId/channels/positions - Bulk reorder channels
channelRoutes.patch(
  "/servers/:serverId/channels/positions",
  zValidator("json", reorderChannelsSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const { channels } = c.req.valid("json");

    const result = await chatClient.reorderChannels(serverId, userId, channels);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "PERMISSION_DENIED" ? 403 : 400;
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
);

// ============ Category routes ============

// PATCH /api/v1/categories/:categoryId - Update category
channelRoutes.patch(
  "/categories/:categoryId",
  zValidator("json", updateCategorySchema),
  async (c) => {
    const userId = c.get("userId");
    const categoryId = c.req.param("categoryId");
    const updates = c.req.valid("json");

    const result = await chatClient.updateCategory(categoryId, userId, updates);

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
);

// DELETE /api/v1/categories/:categoryId - Delete category
channelRoutes.delete("/categories/:categoryId", async (c) => {
  const userId = c.get("userId");
  const categoryId = c.req.param("categoryId");

  const result = await chatClient.deleteCategory(categoryId, userId);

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
});

// ============ Channel routes ============

// GET /api/v1/channels/:channelId - Get single channel
channelRoutes.get("/channels/:channelId", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await chatClient.getChannel(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "CHANNEL_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ channel: result.value });
});

// PATCH /api/v1/channels/:channelId - Update channel
channelRoutes.patch(
  "/channels/:channelId",
  zValidator("json", updateChannelSchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const updates = c.req.valid("json");

    const result = await chatClient.updateChannel(channelId, userId, updates);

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
);

// DELETE /api/v1/channels/:channelId - Delete channel
channelRoutes.delete("/channels/:channelId", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await chatClient.deleteChannel(channelId, userId);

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
});

// ============ Channel permission overrides (F005) ============

// GET /api/v1/channels/:channelId/overrides - List permission overrides
channelRoutes.get("/channels/:channelId/overrides", async (c) => {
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
});

// PUT /api/v1/channels/:channelId/overrides/:roleId - Set permission override
channelRoutes.put(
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
);

// DELETE /api/v1/channels/:channelId/overrides/:roleId - Delete permission override
channelRoutes.delete("/channels/:channelId/overrides/:roleId", async (c) => {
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
