// Voice channel API routes (F006)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { updateVoiceStateSchema } from "@commune/utils";

import {
  joinVoiceChannel,
  leaveVoiceChannel,
  getVoiceChannelState,
  updateVoiceState,
  startScreenShare,
  stopScreenShare,
  type ScreenShareQuality,
} from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { db, users } from "@commune/db";
import { eq } from "drizzle-orm";

// All voice routes require authentication
const voiceRoutes = new Hono()
  .use("*", authMiddleware)

  /**
   * Join a voice channel. Obtains a LiveKit token from the media service.
   * If the user is already in another voice channel, they are automatically removed first.
   * Requires CONNECT permission on the channel.
   * @param {string} param.channelId - Voice channel ID to join
   * @returns {200} { token: string, url: string, participants: VoiceParticipant[] }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED - Missing CONNECT permission
   * @throws {404} CHANNEL_NOT_FOUND | NOT_FOUND (user)
   * @throws {502} MEDIA_SERVICE_ERROR - Media service unavailable
   */
  .post("/voice/:channelId/join", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    // Get user info for username
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json({ code: "NOT_FOUND", message: "User not found" }, 404);
    }

    const result = await joinVoiceChannel(
      channelId,
      userId,
      user.displayName || user.username,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" || code === "PERMISSION_DENIED"
          ? 403
          : code === "CHANNEL_NOT_FOUND"
            ? 404
            : code === "MEDIA_SERVICE_ERROR"
              ? 502
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  })

  /**
   * Leave the current voice channel. Notifies the media service and
   * publishes a voice:leave event. Always succeeds even if media service is down.
   * @param {string} param.channelId - Voice channel ID to leave
   * @returns {200} { success: true }
   */
  .post("/voice/:channelId/leave", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await leaveVoiceChannel(channelId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, 400);
    }

    return c.json({ success: true });
  })

  /**
   * Get the current state of a voice channel including connected participants.
   * Requires VIEW_CHANNELS permission. Returns empty participants if media service is down.
   * @param {string} param.channelId - Voice channel ID
   * @returns {200} { channelId: string, participants: VoiceParticipant[] }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .get("/voice/:channelId/state", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await getVoiceChannelState(channelId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" || code === "PERMISSION_DENIED"
          ? 403
          : code === "CHANNEL_NOT_FOUND"
            ? 404
            : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  })

  /**
   * Update the caller's voice state (mute, deafen, speaking).
   * The caller must currently be connected to this voice channel.
   * Publishes a voice:state_update event via Redis pub/sub.
   * @param {string} param.channelId - Voice channel ID
   * @param {boolean} [body.muted] - Whether microphone is muted
   * @param {boolean} [body.deafened] - Whether audio is deafened
   * @param {boolean} [body.speaking] - Whether user is currently speaking
   * @returns {200} { success: true }
   * @throws {400} NOT_IN_CHANNEL - Caller is not in this voice channel
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .patch(
    "/voice/:channelId/state",
    zValidator("json", updateVoiceStateSchema),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const state = c.req.valid("json");

      const result = await updateVoiceState(channelId, userId, state);

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_IN_CHANNEL"
            ? 400
            : code === "CHANNEL_NOT_FOUND"
              ? 404
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ success: true });
    },
  )

  // ============================================================================
  // Screen Share Routes (F007)
  // ============================================================================

  /**
   * Start screen sharing in a voice channel. Requires SPEAK permission.
   * The caller must be connected to the voice channel. Only one user can share at a time.
   * @param {string} param.channelId - Voice channel ID
   * @param {string} [body.quality] - Quality preset: 720p30, 1080p30, 1080p60, 1440p30, 1440p60 (default: 1080p30)
   * @returns {200} { success: true }
   * @throws {403} PERMISSION_DENIED | NOT_MEMBER - Missing SPEAK permission
   * @throws {404} CHANNEL_NOT_FOUND
   * @throws {409} ALREADY_SHARING - Another user is already sharing
   * @throws {400} NOT_IN_CHANNEL - Caller is not in this voice channel
   */
  .post(
    "/voice/:channelId/screen/start",
    zValidator(
      "json",
      z.object({
        quality: z
          .enum(["720p30", "1080p30", "1080p60", "1440p30", "1440p60"])
          .default("1080p30"),
      }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const { quality } = c.req.valid("json");

      const result = await startScreenShare(channelId, userId, quality);

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "PERMISSION_DENIED" || code === "NOT_MEMBER"
            ? 403
            : code === "CHANNEL_NOT_FOUND"
              ? 404
              : code === "ALREADY_SHARING"
                ? 409
                : code === "NOT_IN_CHANNEL"
                  ? 400
                  : 500;
        return c.json({ code, message }, status);
      }

      return c.json({ success: true });
    },
  )

  /**
   * Stop screen sharing in a voice channel.
   * Publishes a voice:state_update event with streaming: false.
   * @param {string} param.channelId - Voice channel ID
   * @returns {200} { success: true }
   * @throws {404} CHANNEL_NOT_FOUND
   * @throws {400} NOT_SHARING | NOT_IN_CHANNEL
   */
  .post("/voice/:channelId/screen/stop", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await stopScreenShare(channelId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "CHANNEL_NOT_FOUND"
          ? 404
          : code === "NOT_SHARING" || code === "NOT_IN_CHANNEL"
            ? 400
            : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  });

export { voiceRoutes };
