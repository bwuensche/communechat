// Internal channel routes for Chat Service
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as channelService from "../services/channel-service";

const channelRoutes = new Hono();

// GET /channels/server/:serverId - List all channels and categories for a server
channelRoutes.get("/server/:serverId", async (c) => {
  const serverId = c.req.param("serverId");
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

  const result = await channelService.getServerChannels(serverId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// GET /channels/:channelId/info - Get basic channel info (for pub/sub)
// Note: This endpoint doesn't require userId - it's for internal service use
channelRoutes.get("/:channelId/info", async (c) => {
  const channelId = c.req.param("channelId");

  const result = await channelService.getChannelInfo(channelId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// GET /channels/:channelId - Get a single channel
channelRoutes.get("/:channelId", async (c) => {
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

  const result = await channelService.getChannel(channelId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// POST /channels - Create a channel
channelRoutes.post("/", async (c) => {
  const { serverId, userId, name, type, categoryId, topic, position } =
    await c.req.json();

  if (!serverId || !userId || !name || !type) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "serverId, userId, name, and type required",
        },
      },
      400,
    );
  }

  const result = await channelService.createChannel(serverId, userId, {
    name,
    type,
    categoryId,
    topic,
    position,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result, 201);
});

// PATCH /channels/reorder - Bulk reorder channels
// NOTE: Must be defined before /:channelId to avoid matching "reorder" as channelId
channelRoutes.patch("/reorder", async (c) => {
  const { serverId, userId, positions } = await c.req.json();

  if (!serverId || !userId || !positions) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "serverId, userId, and positions required",
        },
      },
      400,
    );
  }

  const result = await channelService.reorderChannels(
    serverId,
    userId,
    positions,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// PATCH /channels/:channelId - Update a channel
channelRoutes.patch("/:channelId", async (c) => {
  const channelId = c.req.param("channelId");
  const { userId, name, topic, categoryId, position } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await channelService.updateChannel(channelId, userId, {
    name,
    topic,
    categoryId,
    position,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// DELETE /channels/:channelId - Delete a channel
channelRoutes.delete("/:channelId", async (c) => {
  const channelId = c.req.param("channelId");
  const { userId } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await channelService.deleteChannel(channelId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// POST /categories - Create a category
channelRoutes.post("/categories", async (c) => {
  const { serverId, userId, name, position } = await c.req.json();

  if (!serverId || !userId || !name) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "serverId, userId, and name required",
        },
      },
      400,
    );
  }

  const result = await channelService.createCategory(
    serverId,
    userId,
    name,
    position,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result, 201);
});

// PATCH /categories/:categoryId - Update a category
channelRoutes.patch("/categories/:categoryId", async (c) => {
  const categoryId = c.req.param("categoryId");
  const { userId, name, position } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await channelService.updateCategory(categoryId, userId, {
    name,
    position,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// DELETE /categories/:categoryId - Delete a category
channelRoutes.delete("/categories/:categoryId", async (c) => {
  const categoryId = c.req.param("categoryId");
  const { userId } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await channelService.deleteCategory(categoryId, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

export { channelRoutes };
