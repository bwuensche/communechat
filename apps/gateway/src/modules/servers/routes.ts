// Server API routes

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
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
import { getServerSettings, updateServerSettings } from "./settings-service";
import { authMiddleware, requireScope } from "../../platform/auth-middleware";
import { uploadServerIcon, UploadError } from "../../platform/s3";
import { serializeRole } from "../../platform/serializers";
import { serviceError } from "../../platform/route-helpers";
import { checkMembership } from "../../platform/permissions";
import { rateLimit } from "../../platform/redis";
import {
  addUserToServer,
  removeUserFromServer,
} from "../../ws/connection-manager";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "servers"]);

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
      return serviceError(c, result.error);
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
    const iconUrl: string | null = null;
    let iconKey: string | null = null;
    if (iconFile) {
      try {
        const uploadResult = await uploadServerIcon(iconFile);
        iconKey = uploadResult.key;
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
      iconKey,
    );

    if (!result.ok) {
      return serviceError(c, result.error);
    }

    addUserToServer(userId, result.value.server.id).catch((error) => {
      log.error(
        "Failed to add WebSocket server subscription after server creation",
        { error },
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
      return serviceError(c, result.error);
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
  .patch("/:id", requireScope("server:manage"), async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("id")!;

    // Parse form data
    const formData = await c.req.formData();
    const name = formData.get("name") as string | null;
    const description = formData.get("description") as string | null;
    const iconFile = formData.get("icon") as File | null;

    // Upload new icon if provided
    let newIconKey: string | undefined;
    if (iconFile) {
      try {
        const uploadResult = await uploadServerIcon(iconFile);
        newIconKey = uploadResult.key;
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
    if (newIconKey !== undefined) {
      updates.iconKey = newIconKey;
      updates.iconUrl = `/api/v1/servers/${serverId}/icon`;
    }

    const result = await updateServer(serverId, userId, updates);

    if (!result.ok) {
      return serviceError(c, result.error);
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
  .delete("/:id", requireScope("server:manage"), async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("id")!;

    const result = await deleteServer(serverId, userId);

    if (!result.ok) {
      return serviceError(c, result.error);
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
      return serviceError(c, result.error);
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
      return serviceError(c, result.error);
    }

    removeUserFromServer(userId, serverId);

    return c.json({ success: true });
  })

  // ============================================================================
  // Server Settings (F053)
  // ============================================================================

  /**
   * Get server settings. Requires server membership.
   * @param {string} id - Server ID (path)
   * @returns {200} ServerSettings
   * @throws {403} NOT_MEMBER - user is not a server member
   * @throws {404} NOT_FOUND - server does not exist or is deleted
   */
  .get("/:id/settings", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("id");

    // Verify membership before exposing settings
    const memberCheck = await checkMembership(userId, serverId);
    if (!memberCheck.ok) return serviceError(c, memberCheck.error);

    const result = await getServerSettings(serverId);
    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

  /**
   * Update server settings. Only the server owner may call this endpoint.
   * Merges the provided fields into existing settings.
   * @param {string} id - Server ID (path)
   * @param {string} [json.maxScreenShareQuality] - Max screen share quality preset
   * @param {number} [json.fileUploadMaxSizeMb] - Max file upload size in MB (1-100)
   * @param {boolean} [json.screenShareEnabled] - Whether screen sharing is enabled
   * @param {boolean} [json.fileUploadEnabled] - Whether file uploads are enabled
   * @returns {200} ServerSettings (merged with defaults)
   * @throws {403} NOT_OWNER - caller is not the server owner
   * @throws {404} NOT_FOUND - server does not exist or is deleted
   */
  .patch(
    "/:id/settings",
    zValidator(
      "json",
      z.object({
        maxScreenShareQuality: z
          .enum(["720p30", "1080p30", "1080p60", "1440p30", "1440p60"])
          .optional(),
        fileUploadMaxSizeMb: z.number().int().min(1).max(100).optional(),
        screenShareEnabled: z.boolean().optional(),
        fileUploadEnabled: z.boolean().optional(),
        // F063: retention cap for artifact version history (5–500, default 50).
        artifactRetentionCap: z.number().int().min(5).max(500).optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("id");
      const patch = c.req.valid("json");

      // Rate limit: 10 updates per minute per user
      const limited = await rateLimit(`server:settings:${userId}`, 10, 60);
      if (limited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many requests" },
          429,
        );
      }

      const result = await updateServerSettings(serverId, userId, patch);
      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value);
    },
  )
  /**
   * F063: Alias for PATCH /:id/settings. Accepts the same body shape and
   * merges into existing settings (partial update semantics). Uses PUT so
   * clients that prefer PUT (such as the F063 integration tests) can reach it.
   */
  .put(
    "/:id/settings",
    zValidator(
      "json",
      z.object({
        maxScreenShareQuality: z
          .enum(["720p30", "1080p30", "1080p60", "1440p30", "1440p60"])
          .optional(),
        fileUploadMaxSizeMb: z.number().int().min(1).max(100).optional(),
        screenShareEnabled: z.boolean().optional(),
        fileUploadEnabled: z.boolean().optional(),
        artifactRetentionCap: z.number().int().min(5).max(500).optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("id");
      const patch = c.req.valid("json");

      const limited = await rateLimit(`server:settings:${userId}`, 10, 60);
      if (limited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many requests" },
          429,
        );
      }

      const result = await updateServerSettings(serverId, userId, patch);
      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value);
    },
  );

export { serverRoutes };
