// Server API routes

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { createInviteSchema } from "@commune/utils";

import {
  createServer,
  getUserServers,
  getServerDetails,
  updateServer,
  deleteServer,
  createInvite,
  leaveServer,
} from "../services/server-service";
import { authMiddleware } from "../middleware/auth-middleware";
import { uploadServerIcon, UploadError } from "../lib/s3";
import { serializeRole } from "../lib/serializers";
import {
  addUserToServer,
  removeUserFromServer,
} from "../ws/connection-manager";

const serverRoutes = new Hono();

// All server routes require authentication
serverRoutes.use("*", authMiddleware);

// GET /api/v1/servers - List user's servers
serverRoutes.get("/", async (c) => {
  const userId = c.get("userId");

  const result = await getUserServers(userId);

  if (!result.ok) {
    return c.json(
      { code: result.error.code, message: result.error.message },
      500,
    );
  }

  return c.json({ servers: result.value });
});

// POST /api/v1/servers - Create new server
// Accepts multipart/form-data for icon upload
serverRoutes.post("/", async (c) => {
  const userId = c.get("userId");

  // Parse multipart form data
  const formData = await c.req.formData();
  const name = formData.get("name") as string;
  const description = formData.get("description") as string | null;
  const iconFile = formData.get("icon") as File | null;

  // Validate name (manual validation since we're not using JSON)
  if (!name || name.trim().length === 0) {
    return c.json(
      { code: "INVALID_NAME", message: "Server name is required" },
      400,
    );
  }

  if (name.length > 100) {
    return c.json(
      {
        code: "INVALID_NAME",
        message: "Server name must be at most 100 characters",
      },
      400,
    );
  }

  // Upload icon if provided
  let iconUrl: string | null = null;
  if (iconFile) {
    try {
      const uploadResult = await uploadServerIcon(iconFile);
      iconUrl = uploadResult.url;
    } catch (error) {
      if (error instanceof UploadError) {
        return c.json({ code: error.code, message: error.message }, 400);
      }
      return c.json(
        { code: "UPLOAD_FAILED", message: "Failed to upload icon" },
        500,
      );
    }
  }

  // Create server
  const result = await createServer(
    userId,
    name.trim(),
    description || null,
    iconUrl,
  );

  if (!result.ok) {
    return c.json(
      { code: result.error.code, message: result.error.message },
      400,
    );
  }

  addUserToServer(userId, result.value.server.id).catch((err) => {
    console.error(
      "Failed to add WebSocket server subscription after server creation:",
      err,
    );
  });

  return c.json(
    {
      server: result.value.server,
      defaultChannel: result.value.defaultChannel,
      defaultRole: serializeRole(result.value.defaultRole),
    },
    201,
  );
});

// GET /api/v1/servers/:id - Get server details
serverRoutes.get("/:id", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("id");

  const result = await getServerDetails(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "SERVER_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({
    server: result.value.server,
    member: result.value.member,
    channels: result.value.channels,
    roles: result.value.roles.map(serializeRole),
  });
});

// PATCH /api/v1/servers/:id - Update server (owner only)
// Accepts multipart/form-data for icon updates
serverRoutes.patch("/:id", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("id");

  // Parse form data
  const formData = await c.req.formData();
  const name = formData.get("name") as string | null;
  const description = formData.get("description") as string | null;
  const iconFile = formData.get("icon") as File | null;

  // Upload new icon if provided
  let iconUrl: string | undefined;
  if (iconFile) {
    try {
      const uploadResult = await uploadServerIcon(iconFile);
      iconUrl = uploadResult.url;
    } catch (error) {
      if (error instanceof UploadError) {
        return c.json({ code: error.code, message: error.message }, 400);
      }
      return c.json(
        { code: "UPLOAD_FAILED", message: "Failed to upload icon" },
        500,
      );
    }
  }

  const updates: Record<string, any> = {};
  if (name) updates.name = name.trim();
  if (description !== null) updates.description = description;
  if (iconUrl !== undefined) updates.iconUrl = iconUrl;

  const result = await updateServer(serverId, userId, updates);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_OWNER" ? 403 : code === "SERVER_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ server: result.value });
});

// DELETE /api/v1/servers/:id - Soft delete server (owner only)
serverRoutes.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("id");

  const result = await deleteServer(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_OWNER" ? 403 : code === "SERVER_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  removeUserFromServer(userId, serverId);

  return c.json({ success: true });
});

// POST /api/v1/servers/:id/invites - Create invite (requires membership)
serverRoutes.post(
  "/:id/invites",
  zValidator("json", createInviteSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("id");
    const { maxUses, expiresIn } = c.req.valid("json");

    const result = await createInvite(
      serverId,
      userId,
      maxUses ?? null,
      expiresIn ?? null,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_MEMBER" ? 403 : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value, 201);
  },
);

// DELETE /api/v1/servers/:id/members/@me - Leave server
serverRoutes.delete("/:id/members/@me", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("id");

  const result = await leaveServer(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "CANNOT_LEAVE_AS_OWNER"
        ? 400
        : code === "SERVER_NOT_FOUND"
          ? 404
          : 400;
    return c.json({ code, message }, status);
  }

  removeUserFromServer(userId, serverId);

  return c.json({ success: true });
});

export { serverRoutes };
