// Pin API routes (F016)
// Phase 2.1: Direct service calls (no longer proxied to Chat Service)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { db, users } from "@commune/db";
import { eq } from "drizzle-orm";
import * as pinService from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { publishMessageEvent } from "../../platform/pubsub";
import type {
  MessagePinnedEvent,
  MessageUnpinnedEvent,
} from "../../platform/pubsub";

// Validation schemas
const pinMessageSchema = z.object({
  messageId: z.string().uuid(),
});

const unpinMessageSchema = z.object({
  messageId: z.string().uuid(),
});

const pinRoutes = new Hono()
  .use("*", authMiddleware)

  /**
   * Get all pinned messages for a channel, including author and pin metadata.
   * @param {string} param.channelId - Channel ID to get pins for
   * @returns {200} { ok: true, value: PinnedMessageWithAuthor[] }
   * @throws {403} NOT_MEMBER / PERMISSION_DENIED - User lacks access
   * @throws {400} INVALID_INPUT - Failed to fetch
   */
  .get("/pins/channel/:channelId", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await pinService.getPinnedMessages(channelId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "PERMISSION_DENIED" ? 403 : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ ok: true, value: result.value });
  })

  /**
   * Pin a message (requires MANAGE_MESSAGES permission).
   * Enforces 50-message limit per channel.
   * @param {string} body.messageId - Message ID to pin
   * @returns {201} { ok: true, value: { messageId, channelId, serverId, pinnedAt } }
   * @throws {403} NOT_MEMBER / PERMISSION_DENIED
   * @throws {404} MESSAGE_NOT_FOUND
   * @throws {400} MESSAGE_DELETED / MESSAGE_ALREADY_PINNED / PIN_LIMIT_REACHED
   */
  .post("/pins", zValidator("json", pinMessageSchema), async (c) => {
    const userId = c.get("userId");
    const { messageId } = c.req.valid("json");

    const result = await pinService.pinMessage(messageId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "MESSAGE_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    // Get user info for event
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    // Fire-and-forget: publish pin event to Redis
    const pinEvent: MessagePinnedEvent = {
      type: "message:pinned",
      channelId: result.value.channelId,
      messageId,
      pinnedBy: {
        id: userId,
        username: user?.username || "Unknown",
      },
      pinnedAt: result.value.pinnedAt,
    };
    publishMessageEvent(result.value.serverId, pinEvent).catch((err) =>
      console.error("Failed to publish pin event:", err),
    );

    return c.json({ ok: true, value: result.value }, 201);
  })

  /**
   * Unpin a message (requires MANAGE_MESSAGES permission).
   * @param {string} body.messageId - Message ID to unpin
   * @returns {200} { ok: true, value: { messageId, channelId, serverId } }
   * @throws {403} NOT_MEMBER / PERMISSION_DENIED
   * @throws {404} MESSAGE_NOT_FOUND
   * @throws {400} MESSAGE_NOT_PINNED
   */
  .delete("/pins", zValidator("json", unpinMessageSchema), async (c) => {
    const userId = c.get("userId");
    const { messageId } = c.req.valid("json");

    const result = await pinService.unpinMessage(messageId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "MESSAGE_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    // Fire-and-forget: publish unpin event to Redis
    const unpinEvent: MessageUnpinnedEvent = {
      type: "message:unpinned",
      channelId: result.value.channelId,
      messageId,
    };
    publishMessageEvent(result.value.serverId, unpinEvent).catch((err) =>
      console.error("Failed to publish unpin event:", err),
    );

    return c.json({ ok: true, value: result.value });
  });

export { pinRoutes };
