// Search API routes (F010)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { searchMessagesQuerySchema, serverIdParamSchema } from "@commune/utils";
import * as searchService from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";

const searchRoutes = new Hono()
  // All search routes require authentication
  .use("*", authMiddleware)

  /**
   * Full-text search of messages within a server. Rate-limited to 30 requests/minute per user.
   * Supports filtering by channel, author, date range, and attachment/link presence.
   * @param {string} param.serverId - Server ID to search within
   * @param {string} query.q - Search query string (2-1000 chars)
   * @param {string} [query.channelId] - Filter to a specific channel
   * @param {string} [query.authorId] - Filter by message author
   * @param {string} [query.before] - Date filter (YYYY-MM-DD or ISO 8601)
   * @param {string} [query.after] - Date filter (YYYY-MM-DD or ISO 8601)
   * @param {boolean} [query.hasFile] - Only messages with file attachments
   * @param {boolean} [query.hasLink] - Only messages containing links
   * @param {number} [query.limit=25] - Max results (1-100)
   * @param {number} [query.offset=0] - Offset for pagination
   * @returns {200} { messages: MessageWithAuthor[], total: number, hasMore: boolean }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {429} RATE_LIMITED - Exceeded 30 searches/minute
   */
  .get(
    "/servers/:serverId/search",
    zValidator("param", serverIdParamSchema),
    zValidator("query", searchMessagesQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const { serverId } = c.req.valid("param");
      const query = c.req.valid("query");

      // Rate limit: 30 searches per minute per user (F046)
      const rateLimitResult = await checkRateLimitGeneric(
        userId,
        "messageSearch",
        RATE_LIMITS.messageSearch,
      );
      if (!rateLimitResult.allowed) {
        return c.json(
          {
            code: "RATE_LIMITED",
            message: `Too many search requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
          429,
        );
      }

      const result = await searchService.searchMessages(userId, serverId, {
        ...query,
        mode: query.mode,
      });

      if (!result.ok) {
        return serviceError(c, result.error);
      }

      return c.json(result.value);
    },
  );

export { searchRoutes };
