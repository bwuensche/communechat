// Read State API routes (F035: Unread Messages Separator)

import { Hono } from "hono";
import * as readStateService from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";

const readStateRoutes = new Hono()
  .use("*", authMiddleware)

  /**
   * Get the user's read state for a channel, including last read timestamp and message ID.
   * Returns null value if the user has never read the channel.
   * @param {string} param.channelId - Channel ID
   * @returns {200} { ok: true, value: ChannelReadStateInfo | null }
   * @throws {403} NOT_MEMBER
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .get("/channels/:channelId/read-state", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await readStateService.getChannelReadState(
      channelId,
      userId,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ ok: true, value: result.value });
  })

  /**
   * Mark a channel as read up to a specific message, or to the latest message if no ID provided.
   * Creates or updates the user's read state record.
   * @param {string} param.channelId - Channel ID to mark as read
   * @param {string} [body.upToMessageId] - Mark as read up to this message ID (optional)
   * @returns {200} { ok: true, value: ChannelReadStateInfo }
   * @throws {403} NOT_MEMBER
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .put("/channels/:channelId/read-state", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    let upToMessageId: string | undefined;
    const contentType = c.req.header("content-type");
    if (contentType?.includes("application/json")) {
      try {
        const body = await c.req.json();
        upToMessageId = body.upToMessageId;
      } catch {
        return c.json(
          { code: "INVALID_JSON", message: "Malformed request body" },
          400,
        );
      }
    }

    const result = await readStateService.markChannelAsRead(
      channelId,
      userId,
      upToMessageId,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ ok: true, value: result.value });
  })

  /**
   * Get unread message counts and mention counts for all channels in a server.
   * Returns per-channel unread info including hasUnread, unreadCount, hasMention, and mentionCount.
   * @param {string} param.serverId - Server ID
   * @returns {200} { ok: true, value: UnreadCount[] }
   * @throws {403} NOT_MEMBER
   */
  .get("/servers/:serverId/unread-counts", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    const result = await readStateService.getUnreadCountsForServer(
      serverId,
      userId,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ ok: true, value: result.value });
  });

export { readStateRoutes };
