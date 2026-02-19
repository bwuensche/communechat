// Pin API routes (F016)

import { Hono } from "hono";
import * as chatClient from "../lib/chat-client";
import { authMiddleware } from "../middleware/auth-middleware";

const pinRoutes = new Hono();

pinRoutes.use("*", authMiddleware);

/**
 * Get all pinned messages for a channel, including author and pin metadata.
 * @param {string} param.channelId - Channel ID to get pins for
 * @returns {200} { ok: true, value: PinnedMessageWithAuthor[] }
 * @throws {403} NOT_MEMBER - User is not a member of the channel's server
 * @throws {404} INVALID_INPUT - Channel not found
 */
pinRoutes.get("/pins/channel/:channelId", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await chatClient.getPinnedMessages(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "INVALID_INPUT" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ ok: true, value: result.value });
});

export { pinRoutes };
