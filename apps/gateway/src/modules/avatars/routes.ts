// Avatar and icon proxy routes
// Serves avatars/icons from S3 with cache headers (no auth required)

import { Hono } from "hono";
import { db, servers } from "@commune/db";
import { eq } from "drizzle-orm";
import { getAvatarContent } from "../../platform/s3";
import { markPublic } from "../../platform/auth-gate";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "avatars"]);

const CACHE_CONTROL = "public, max-age=86400, immutable";

const avatarRoutes = new Hono()
  /**
   * Get a user's avatar image. Public endpoint with aggressive caching.
   * The S3 key is always `user-avatars/{userId}.jpg`.
   * @param {string} userId - The user ID
   * @returns {200} Image binary with Cache-Control headers
   * @returns {404} No avatar found
   */
  .get("/avatars/:userId", markPublic(), async (c) => {
    const userId = c.req.param("userId");

    try {
      // Avatar key is deterministic based on userId
      const key = `user-avatars/${userId}.jpg`;
      const content = await getAvatarContent(key);
      if (!content) {
        return c.json({ code: "NOT_FOUND", message: "No avatar found" }, 404);
      }

      return new Response(content.body, {
        headers: {
          "Content-Type": content.contentType,
          "Cache-Control": CACHE_CONTROL,
        },
      });
    } catch (error) {
      log.error("Failed to fetch avatar from S3", { error, userId });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch avatar" },
        500,
      );
    }
  })

  /**
   * Get a server's icon image. Public endpoint with aggressive caching.
   * @param {string} serverId - The server ID
   * @returns {200} Image binary with Cache-Control headers
   * @returns {404} No icon found
   */
  .get("/servers/:serverId/icon", markPublic(), async (c) => {
    const serverId = c.req.param("serverId") as string;

    try {
      // Look up server to get icon key
      const server = await db.query.servers.findFirst({
        where: eq(servers.id, serverId),
        columns: { iconKey: true },
      });

      if (!server?.iconKey) {
        return c.json({ code: "NOT_FOUND", message: "No icon found" }, 404);
      }

      const content = await getAvatarContent(server.iconKey);
      if (!content) {
        log.warn("Server icon key exists but S3 object missing", {
          serverId,
          iconKey: server.iconKey,
        });
        return c.json(
          { code: "NOT_FOUND", message: "Icon file not found" },
          404,
        );
      }

      return new Response(content.body, {
        headers: {
          "Content-Type": content.contentType,
          "Cache-Control": CACHE_CONTROL,
        },
      });
    } catch (error) {
      log.error("Failed to fetch server icon", { error, serverId });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch icon" },
        500,
      );
    }
  });

export { avatarRoutes };
