// Live Stream API routes (F014)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  startStreamSchema,
  streamChatSchema,
  getStreamChatQuerySchema,
} from "@commune/utils";

import {
  startStream,
  endStream,
  getStream,
  joinStream,
  leaveStream,
  getStreamViewers,
  sendStreamChat,
  getStreamChat,
} from "../services/stream-service";
import { authMiddleware } from "../middleware/auth-middleware";
import { db, users } from "@commune/db";
import { eq } from "drizzle-orm";
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";

const streamRoutes = new Hono();

// All stream routes require authentication
streamRoutes.use("*", authMiddleware);

/**
 * Start a live stream in a voice channel. Requires SPEAK permission.
 * The caller must be connected to the voice channel. Only one stream per channel.
 * Rate-limited to prevent abuse.
 * @param {string} param.channelId - Voice channel ID
 * @param {string} [body.title] - Stream title
 * @param {string} [body.quality] - Quality preset (default: 1080p30)
 * @returns {200} { stream: LiveStream }
 * @throws {403} PERMISSION_DENIED | NOT_MEMBER
 * @throws {404} CHANNEL_NOT_FOUND | NOT_FOUND (user)
 * @throws {409} ALREADY_STREAMING | STREAM_EXISTS
 * @throws {400} NOT_IN_CHANNEL
 * @throws {429} RATE_LIMIT_EXCEEDED
 */
streamRoutes.post(
  "/voice/:channelId/stream/start",
  zValidator("json", startStreamSchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { title, quality } = c.req.valid("json");

    // Check rate limit
    const rateLimit = await checkRateLimitGeneric(
      userId,
      "streamStart",
      RATE_LIMITS.streamStart,
    );
    if (!rateLimit.allowed) {
      c.header(
        "X-RateLimit-Limit",
        String(RATE_LIMITS.streamStart.maxAttempts),
      );
      c.header("X-RateLimit-Remaining", String(rateLimit.remaining));
      c.header("Retry-After", String(rateLimit.resetIn));
      return c.json(
        {
          code: "RATE_LIMIT_EXCEEDED",
          message: `Too many stream start attempts. Try again in ${rateLimit.resetIn} seconds.`,
          resetIn: rateLimit.resetIn,
        },
        429,
      );
    }

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json({ code: "NOT_FOUND", message: "User not found" }, 404);
    }

    const result = await startStream(
      channelId,
      userId,
      user.displayName || user.username,
      title,
      quality,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "PERMISSION_DENIED" || code === "NOT_MEMBER"
          ? 403
          : code === "CHANNEL_NOT_FOUND"
            ? 404
            : code === "ALREADY_STREAMING" || code === "STREAM_EXISTS"
              ? 409
              : code === "NOT_IN_CHANNEL"
                ? 400
                : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ stream: result.value });
  },
);

/**
 * End the active live stream in a voice channel.
 * Only the streamer can end their own stream. Publishes a stream:ended event.
 * @param {string} param.channelId - Voice channel ID
 * @returns {200} { success: true }
 * @throws {403} NOT_STREAMER - Caller is not the active streamer
 * @throws {404} NO_STREAM - No active stream in this channel
 */
streamRoutes.post("/voice/:channelId/stream/end", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await endStream(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NO_STREAM" ? 404 : code === "NOT_STREAMER" ? 403 : 500;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

/**
 * Get information about the current live stream in a voice channel.
 * Returns null stream if no active stream exists. Requires VIEW_CHANNELS permission.
 * @param {string} param.channelId - Voice channel ID
 * @returns {200} { stream: LiveStream | null }
 * @throws {403} PERMISSION_DENIED | NOT_MEMBER
 * @throws {404} CHANNEL_NOT_FOUND
 */
streamRoutes.get("/voice/:channelId/stream", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await getStream(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "PERMISSION_DENIED" || code === "NOT_MEMBER"
        ? 403
        : code === "CHANNEL_NOT_FOUND"
          ? 404
          : 500;
    return c.json({ code, message }, status);
  }

  return c.json({ stream: result.value });
});

/**
 * Get the list of viewers currently watching a live stream.
 * Requires VIEW_CHANNELS permission. Returns empty if no stream or media service is down.
 * @param {string} param.channelId - Voice channel ID
 * @returns {200} { viewers: StreamViewer[], count: number }
 * @throws {403} PERMISSION_DENIED | NOT_MEMBER
 * @throws {404} CHANNEL_NOT_FOUND | NO_STREAM
 */
streamRoutes.get("/voice/:channelId/stream/viewers", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await getStreamViewers(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "PERMISSION_DENIED" || code === "NOT_MEMBER"
        ? 403
        : code === "CHANNEL_NOT_FOUND"
          ? 404
          : code === "NO_STREAM"
            ? 404
            : 500;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

/**
 * Join a live stream as a viewer. The caller must be in the voice channel.
 * Returns the stream info, current viewers, and recent chat messages.
 * Rate-limited to prevent abuse.
 * @param {string} param.channelId - Voice channel ID
 * @returns {200} { stream: LiveStream, viewers: StreamViewer[], chat: StreamChatMessage[] }
 * @throws {403} PERMISSION_DENIED | NOT_MEMBER
 * @throws {404} CHANNEL_NOT_FOUND | NO_STREAM | NOT_FOUND (user)
 * @throws {409} ALREADY_VIEWING | VIEWER_LIMIT
 * @throws {400} NOT_IN_CHANNEL
 * @throws {429} RATE_LIMIT_EXCEEDED
 */
streamRoutes.post("/voice/:channelId/stream/join", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  // Check rate limit
  const rateLimit = await checkRateLimitGeneric(
    userId,
    "streamJoin",
    RATE_LIMITS.streamJoin,
  );
  if (!rateLimit.allowed) {
    c.header("X-RateLimit-Limit", String(RATE_LIMITS.streamJoin.maxAttempts));
    c.header("X-RateLimit-Remaining", String(rateLimit.remaining));
    c.header("Retry-After", String(rateLimit.resetIn));
    return c.json(
      {
        code: "RATE_LIMIT_EXCEEDED",
        message: `Too many stream join attempts. Try again in ${rateLimit.resetIn} seconds.`,
        resetIn: rateLimit.resetIn,
      },
      429,
    );
  }

  // Get user info
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return c.json({ code: "NOT_FOUND", message: "User not found" }, 404);
  }

  const result = await joinStream(
    channelId,
    userId,
    user.displayName || user.username,
    user.avatarUrl,
  );

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "PERMISSION_DENIED" || code === "NOT_MEMBER"
        ? 403
        : code === "CHANNEL_NOT_FOUND" || code === "NO_STREAM"
          ? 404
          : code === "ALREADY_VIEWING" || code === "VIEWER_LIMIT"
            ? 409
            : code === "NOT_IN_CHANNEL"
              ? 400
              : 500;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

/**
 * Leave a live stream as a viewer. Publishes a stream:viewer_left event.
 * @param {string} param.channelId - Voice channel ID
 * @returns {200} { success: true }
 * @throws {404} NO_STREAM - No active stream in this channel
 * @throws {400} NOT_VIEWING - Caller is not a viewer
 */
streamRoutes.post("/voice/:channelId/stream/leave", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await leaveStream(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NO_STREAM" ? 404 : code === "NOT_VIEWING" ? 400 : 500;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

/**
 * Send a chat message in the live stream overlay chat.
 * The caller must be in the voice channel. Content is HTML-sanitized server-side.
 * Rate-limited to prevent spam.
 * @param {string} param.channelId - Voice channel ID
 * @param {string} body.content - Chat message content
 * @returns {200} { message: StreamChatMessage }
 * @throws {404} NO_STREAM - No active stream in this channel
 * @throws {403} NOT_VIEWING - Caller is not a stream viewer
 * @throws {429} RATE_LIMIT_EXCEEDED
 */
streamRoutes.post(
  "/voice/:channelId/stream/chat",
  zValidator("json", streamChatSchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { content } = c.req.valid("json");

    // Check rate limit
    const rateLimit = await checkRateLimitGeneric(
      userId,
      "streamChat",
      RATE_LIMITS.streamChat,
    );
    if (!rateLimit.allowed) {
      c.header("X-RateLimit-Limit", String(RATE_LIMITS.streamChat.maxAttempts));
      c.header("X-RateLimit-Remaining", String(rateLimit.remaining));
      c.header("Retry-After", String(rateLimit.resetIn));
      return c.json(
        {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Slow down! You are sending messages too fast.",
          resetIn: rateLimit.resetIn,
        },
        429,
      );
    }

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json({ code: "NOT_FOUND", message: "User not found" }, 404);
    }

    const result = await sendStreamChat(
      channelId,
      userId,
      user.displayName || user.username,
      user.avatarUrl,
      content,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NO_STREAM" ? 404 : code === "NOT_VIEWING" ? 403 : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value });
  },
);

/**
 * Get recent chat history for the active live stream.
 * Requires VIEW_CHANNELS permission. Returns empty array if no stream.
 * @param {string} param.channelId - Voice channel ID
 * @param {number} [query.limit] - Max messages to return (default: 50)
 * @returns {200} { messages: StreamChatMessage[] }
 * @throws {403} PERMISSION_DENIED | NOT_MEMBER
 * @throws {404} CHANNEL_NOT_FOUND | NO_STREAM
 */
streamRoutes.get(
  "/voice/:channelId/stream/chat",
  zValidator("query", getStreamChatQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { limit } = c.req.valid("query");

    const result = await getStreamChat(channelId, userId, limit);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "PERMISSION_DENIED" || code === "NOT_MEMBER"
          ? 403
          : code === "CHANNEL_NOT_FOUND" || code === "NO_STREAM"
            ? 404
            : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ messages: result.value });
  },
);

export { streamRoutes };
