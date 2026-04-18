// Agent avatar upload / delete (F066)
// Agents share the `actors` table and the `/api/v1/avatars/:actorId` proxy
// with human users, so we reuse uploadActorAvatar / deleteActorAvatar and
// just write the resulting URL onto `actors.avatarUrl` for the agent.

import { Hono } from "hono";
import { authMiddleware } from "../../platform/auth-middleware";
import {
  uploadActorAvatar,
  deleteActorAvatar,
  validateActorImage,
  UploadError,
  ACTOR_AVATAR_SIZE,
} from "../../platform/s3";
import { resizeSquareImage } from "../../platform/image";
import {
  setAgentAvatarUrl,
  verifyAgentAvatarPermission,
} from "./profile-service";
import { serviceError } from "../../platform/route-helpers";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "agent-avatar"]);

export const agentAvatarRoutes = new Hono()
  .use("/servers/*/agents/*/avatar", authMiddleware)

  /**
   * Upload an avatar for an agent scoped to a server. Accepts multipart
   * form data with an `avatar` file field. Validates, resizes to 256×256
   * (alpha-aware), uploads to S3, and writes the proxy URL to
   * `actors.avatarUrl`.
   *
   * Path uses `:userId` to stay consistent with existing agent routes —
   * the agent's actor ID sits in the same position.
   */
  .post("/servers/:serverId/agents/:userId/avatar", async (c) => {
    const requesterId = c.get("userId");
    const serverId = c.req.param("serverId");
    const agentId = c.req.param("userId");

    try {
      const authCheck = await verifyAgentAvatarPermission(
        agentId,
        serverId,
        requesterId,
      );
      if (!authCheck.ok) return serviceError(c, authCheck.error);

      const formData = await c.req.formData();
      const avatarFile = formData.get("avatar");

      if (!avatarFile || !(avatarFile instanceof File)) {
        return c.json(
          { code: "INVALID_REQUEST", message: "No avatar file provided" },
          400,
        );
      }

      try {
        validateActorImage(avatarFile);
      } catch (error) {
        if (error instanceof UploadError) {
          const status = error.code === "FILE_TOO_LARGE" ? 413 : 400;
          return c.json({ code: error.code, message: error.message }, status);
        }
        throw error;
      }

      const buffer = Buffer.from(await avatarFile.arrayBuffer());
      const resized = await resizeSquareImage(buffer, ACTOR_AVATAR_SIZE);
      if (!resized) {
        return c.json(
          { code: "INVALID_IMAGE", message: "Failed to process image" },
          400,
        );
      }

      await uploadActorAvatar(resized.buffer, agentId, resized.contentType);

      const result = await setAgentAvatarUrl(
        agentId,
        serverId,
        requesterId,
        `/api/v1/avatars/${agentId}`,
      );
      if (!result.ok) return serviceError(c, result.error);

      return c.json({ data: { agent: result.value } });
    } catch (error) {
      log.error("Agent avatar upload failed", { error, agentId, serverId });
      if (error instanceof UploadError) {
        return c.json({ code: error.code, message: error.message }, 400);
      }
      return c.json(
        { code: "UPLOAD_FAILED", message: "Failed to upload avatar" },
        500,
      );
    }
  })

  /**
   * Remove an agent's avatar. Deletes the S3 object (best effort) and
   * clears `actors.avatarUrl`.
   */
  .delete("/servers/:serverId/agents/:userId/avatar", async (c) => {
    const requesterId = c.get("userId");
    const serverId = c.req.param("serverId");
    const agentId = c.req.param("userId");

    const result = await setAgentAvatarUrl(
      agentId,
      serverId,
      requesterId,
      null,
    );
    if (!result.ok) return serviceError(c, result.error);

    try {
      await deleteActorAvatar(agentId);
    } catch (error) {
      log.error("Agent avatar S3 delete failed (non-fatal)", {
        error,
        agentId,
      });
    }

    return c.json({ data: { agent: result.value } });
  });
