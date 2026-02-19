// Message streaming routes (Gateway → Chat Service)
// JWT-authenticated REST endpoints for progressive message streaming

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { appendStreamContentSchema } from "@commune/utils";
import * as chatClient from "../lib/chat-client";
import { authMiddleware } from "../middleware/auth-middleware";
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";

const messageStreamRoutes = new Hono();

// All stream routes require authentication
messageStreamRoutes.use("*", authMiddleware);

/**
 * Start a new progressive message stream in a channel.
 * Creates a placeholder message that content can be appended to incrementally.
 * Used by bots/agents for streaming LLM responses. Rate-limited.
 * @param {string} param.channelId - Channel ID to stream in
 * @returns {201} { streamId: string, messageId: string }
 * @throws {403} NOT_MEMBER | PERMISSION_DENIED
 * @throws {409} STREAM_CONFLICT - User already has an active stream
 * @throws {502} SERVICE_UNAVAILABLE - Chat service is down
 * @throws {429} RATE_LIMITED
 */
messageStreamRoutes.post("/channels/:channelId/messages/stream", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  // Rate limit stream starts
  const rateLimit = await checkRateLimitGeneric(
    userId,
    "messageStreamStart",
    RATE_LIMITS.messageStreamStart,
  );
  if (!rateLimit.allowed) {
    return c.json(
      {
        code: "RATE_LIMITED",
        message: `Too many stream starts. Please try again in ${rateLimit.resetIn} seconds.`,
      },
      429,
    );
  }

  const result = await chatClient.startMessageStream(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER"
        ? 403
        : code === "PERMISSION_DENIED"
          ? 403
          : code === "STREAM_CONFLICT"
            ? 409
            : code === "SERVICE_UNAVAILABLE"
              ? 502
              : 400;
    return c.json({ code, message }, status);
  }

  return c.json(result.value, 201);
});

/**
 * Append content to an active message stream.
 * The stream must belong to the authenticated user and not have timed out.
 * Rate-limited to prevent abuse.
 * @param {string} param.streamId - Stream ID returned from stream start
 * @param {string} body.content - Content to append to the message
 * @returns {200} { totalLength: number }
 * @throws {404} STREAM_NOT_FOUND
 * @throws {403} STREAM_FORBIDDEN - Stream belongs to another user
 * @throws {400} CONTENT_TOO_LONG | STREAM_TIMEOUT
 * @throws {502} SERVICE_UNAVAILABLE
 * @throws {429} RATE_LIMITED
 */
messageStreamRoutes.post(
  "/messages/stream/:streamId",
  zValidator("json", appendStreamContentSchema),
  async (c) => {
    const userId = c.get("userId");
    const streamId = c.req.param("streamId");

    // Rate limit stream appends
    const rateLimit = await checkRateLimitGeneric(
      userId,
      "messageStreamAppend",
      RATE_LIMITS.messageStreamAppend,
    );
    if (!rateLimit.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: `Too many stream appends. Please try again in ${rateLimit.resetIn} seconds.`,
        },
        429,
      );
    }

    const { content } = c.req.valid("json");

    const result = await chatClient.appendMessageStream(
      streamId,
      userId,
      content,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "STREAM_NOT_FOUND"
          ? 404
          : code === "STREAM_FORBIDDEN"
            ? 403
            : code === "CONTENT_TOO_LONG"
              ? 400
              : code === "STREAM_TIMEOUT"
                ? 400
                : code === "SERVICE_UNAVAILABLE"
                  ? 502
                  : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  },
);

/**
 * End an active message stream, finalizing the message content.
 * Optionally attaches GenUI components to the finalized message.
 * Rate-limited.
 * @param {string} param.streamId - Stream ID to end
 * @param {object} [body.components] - Optional GenUI components to attach
 * @returns {200} { messageId: string }
 * @throws {404} STREAM_NOT_FOUND
 * @throws {403} STREAM_FORBIDDEN - Stream belongs to another user
 * @throws {502} SERVICE_UNAVAILABLE
 * @throws {429} RATE_LIMITED
 */
messageStreamRoutes.post("/messages/stream/:streamId/end", async (c) => {
  const userId = c.get("userId");
  const streamId = c.req.param("streamId");

  // Rate limit stream ends
  const rateLimit = await checkRateLimitGeneric(
    userId,
    "messageStreamEnd",
    RATE_LIMITS.messageStreamEnd,
  );
  if (!rateLimit.allowed) {
    return c.json(
      {
        code: "RATE_LIMITED",
        message: `Too many stream end requests. Please try again in ${rateLimit.resetIn} seconds.`,
      },
      429,
    );
  }

  // GenUI: Parse optional components from body
  let components: unknown;
  try {
    const body = await c.req.json();
    components = body.components;
  } catch {
    // Body may be empty, that's fine
  }

  const result = await chatClient.endMessageStream(
    streamId,
    userId,
    components,
  );

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "STREAM_NOT_FOUND"
        ? 404
        : code === "STREAM_FORBIDDEN"
          ? 403
          : code === "SERVICE_UNAVAILABLE"
            ? 502
            : 400;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

export { messageStreamRoutes };
