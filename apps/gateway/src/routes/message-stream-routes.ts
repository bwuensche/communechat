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

// POST /api/v1/channels/:channelId/messages/stream - Start a new stream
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

// POST /api/v1/messages/stream/:streamId - Append to stream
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

// POST /api/v1/messages/stream/:streamId/end - End stream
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
