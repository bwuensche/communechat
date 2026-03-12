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
} from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { uploadServerIcon, UploadError } from "../../platform/s3";
import { serializeRole } from "../../platform/serializers";
import {
  addUserToServer,
  removeUserFromServer,
} from "../../ws/connection-manager";

const serverRoutes = new Hono()
  // All server routes require authentication
  .use("*", authMiddleware)

  /**
   * List all servers the authenticated user is a member of.
   * Excludes soft-deleted servers.
   * @returns {200} { servers: Server[] }
   * @throws {500} INTERNAL_ERROR - database failure
   */
  .get("/", async (c) => {
    const userId = c.get("userId");

    const result = await getUserServers(userId);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        500,
      );
    }

    return c.json({ servers: result.value });
  })
  /**
   * Create a new server with the authenticated user as owner.
   * Accepts multipart/form-data. Automatically creates an @everyone role, an Owner role,
   * a "General" category, and a #general text channel. Subscribes the user's
   * WebSocket connections to the new server's events.
   * @param {string} formData.name - Server name (1-100 chars, required)
   * @param {string} [formData.description] - Server description
   * @param {File} [formData.icon] - Server icon image
   * @returns {201} { server, defaultChannel, defaultRole }
   * @throws {400} INVALID_NAME - missing or too-long name
   * @throws {400} UploadError - invalid icon file (type/size)
   * @throws {500} UPLOAD_FAILED - S3 upload failure
   */
  .post("/", async (c) => {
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
  })
  /**
   * Get detailed information about a server including channels, roles, and the
   * requesting user's membership. Requires server membership.
   * @param {string} id - Server ID (path)
   * @returns {200} { server, member, channels, roles }
   * @throws {403} NOT_MEMBER - user is not a member
   * @throws {404} SERVER_NOT_FOUND - server does not exist or is deleted
   */
  .get("/:id", async (c) => {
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
  })
  /**
   * Update server properties. Only the server owner may call this endpoint.
   * Accepts multipart/form-data for optional icon upload.
   * @param {string} id - Server ID (path)
   * @param {string} [formData.name] - New server name
   * @param {string} [formData.description] - New description
   * @param {File} [formData.icon] - New server icon image
   * @returns {200} { server: Server }
   * @throws {403} NOT_OWNER - caller is not the server owner
   * @throws {404} SERVER_NOT_FOUND - server does not exist or is deleted
   * @throws {400} UploadError - invalid icon file
   * @throws {500} UPLOAD_FAILED - S3 upload failure
   */
  .patch("/:id", async (c) => {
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
  })
  /**
   * Soft-delete a server. Only the server owner may call this endpoint.
   * Sets deletedAt timestamp and removes the owner's WebSocket subscription.
   * @param {string} id - Server ID (path)
   * @returns {200} { success: true }
   * @throws {403} NOT_OWNER - caller is not the server owner
   * @throws {404} SERVER_NOT_FOUND - server does not exist
   */
  .delete("/:id", async (c) => {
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
  })
  /**
   * Create a server invite link. Requires server membership.
   * Generates a unique invite code with optional max uses and expiration.
   * @param {string} id - Server ID (path)
   * @param {number} [json.maxUses] - Maximum number of times the invite can be used
   * @param {number} [json.expiresIn] - Seconds until the invite expires
   * @returns {201} { code, url, expiresAt, maxUses }
   * @throws {403} NOT_MEMBER - caller is not a server member
   */
  .post("/:id/invites", zValidator("json", createInviteSchema), async (c) => {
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
  })
  /**
   * Leave a server. The server owner cannot leave; they must transfer ownership
   * or delete the server. Removes the user's membership and WebSocket subscription.
   * @param {string} id - Server ID (path)
   * @returns {200} { success: true }
   * @throws {400} CANNOT_LEAVE_AS_OWNER - owners must transfer or delete
   * @throws {404} SERVER_NOT_FOUND - server does not exist
   */
  .delete("/:id/members/@me", async (c) => {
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
