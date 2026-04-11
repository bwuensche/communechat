// SSE stream routes for GenUI component streaming (F050)
// Single endpoint that receives NDJSON events and returns SSE acks.

import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { authMiddleware } from "../../platform/auth-middleware";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import { processSSEStream } from "./sse-stream-processor";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "sse"]);

const sseStreamRoutes = new Hono()
  .use("*", authMiddleware)
  /**
   * Start an SSE streaming session for component-aware message streaming.
   * The agent sends NDJSON events in the request body and receives SSE acks.
   * Supports text streaming, component blocks, and progressive UI updates.
   * @param {string} param.channelId - Channel ID to stream in
   * @returns {200} SSE stream of ack events
   * @throws {401} TOKEN_INVALID | TOKEN_EXPIRED
   * @throws {429} RATE_LIMITED
   */
  .post("/channels/:channelId/messages/stream/sse", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    // Rate limit stream starts (reuse existing rate limit)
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

    const body = c.req.raw.body;
    if (!body) {
      return c.json(
        { code: "INVALID_INPUT", message: "Request body is required" },
        400,
      );
    }

    return streamSSE(c, async (stream) => {
      let eventId = 0;

      await processSSEStream(
        channelId,
        userId,
        body,
        // onAck: send SSE event back to the agent
        (event: string, data?: Record<string, unknown>) => {
          stream
            .writeSSE({
              event,
              data: JSON.stringify(data || {}),
              id: String(++eventId),
            })
            .catch((error) => log.error("Failed to write SSE ack", { error }));
        },
        // onError: send error SSE event back to the agent
        (message: string) => {
          stream
            .writeSSE({
              event: "error",
              data: JSON.stringify({ message }),
              id: String(++eventId),
            })
            .catch((error) =>
              log.error("Failed to write SSE error", { error }),
            );
        },
      );
    });
  });

export { sseStreamRoutes };
