// Message streaming routes (Gateway → Chat Service)
// JWT-authenticated REST endpoints for progressive message streaming

import { Hono } from "hono";
import * as chatClient from "../lib/chat-client";
import { authMiddleware } from "../middleware/auth-middleware";

const messageStreamRoutes = new Hono();

// All stream routes require authentication
messageStreamRoutes.use("*", authMiddleware);

// POST /api/v1/channels/:channelId/messages/stream - Start a new stream
messageStreamRoutes.post("/channels/:channelId/messages/stream", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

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
messageStreamRoutes.post("/messages/stream/:streamId", async (c) => {
  const userId = c.get("userId");
  const streamId = c.req.param("streamId");

  let body: { content?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ code: "INVALID_INPUT", message: "Invalid JSON body" }, 400);
  }

  if (body.content === undefined) {
    return c.json(
      { code: "INVALID_INPUT", message: "content is required" },
      400,
    );
  }

  const result = await chatClient.appendMessageStream(
    streamId,
    userId,
    body.content,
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
});

// POST /api/v1/messages/stream/:streamId/end - End stream
messageStreamRoutes.post("/messages/stream/:streamId/end", async (c) => {
  const userId = c.get("userId");
  const streamId = c.req.param("streamId");

  const result = await chatClient.endMessageStream(streamId, userId);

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
