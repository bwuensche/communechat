// F057: Webhook ingest routes
// Public endpoint for receiving external webhook payloads
// Mounted at /api/v1/webhooks/ingest/:webhookId/:token

import { Hono } from "hono";
import { markPublic } from "../../platform/auth-gate";
import { handleIngest } from "./ingest-service";
const webhookIngestRoutes = new Hono()

  /**
   * Ingest a webhook payload. This is a public endpoint — no auth required.
   * Authentication is via the token in the URL path.
   * @param {string} param.webhookId - Webhook ID
   * @param {string} param.token - Raw webhook token
   * @returns {200} { ok: true, messageId: string }
   * @throws {401} TOKEN_INVALID
   * @throws {404} NOT_FOUND
   * @throws {429} RATE_LIMITED
   * @throws {400} INVALID_INPUT
   */
  .post("/ingest/:webhookId/:token", markPublic(), async (c) => {
    const webhookId = c.req.param("webhookId")!;
    const token = c.req.param("token")!;

    // Get raw body for delivery logging
    let rawBody: string | undefined;
    try {
      rawBody = await c.req.text();
    } catch {
      return c.json(
        { code: "INVALID_INPUT", message: "Failed to read request body" },
        400,
      );
    }

    // Parse JSON
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return c.json(
        { code: "INVALID_INPUT", message: "Invalid JSON in request body" },
        400,
      );
    }

    // Extract webhook-relevant headers for formatters (GitHub, GitLab)
    const headers: Record<string, string> = {};
    const ghEvent = c.req.header("x-github-event");
    if (ghEvent) headers["x-github-event"] = ghEvent;
    const ghDelivery = c.req.header("x-github-delivery");
    if (ghDelivery) headers["x-github-delivery"] = ghDelivery;
    const glEvent = c.req.header("x-gitlab-event");
    if (glEvent) headers["x-gitlab-event"] = glEvent;

    const result = await handleIngest(webhookId, token, body, rawBody, headers);

    if (!result.ok) {
      // Collapse NOT_FOUND to 401 to prevent webhook ID enumeration (WHOOK-001)
      const status =
        result.error.code === "TOKEN_INVALID" ||
        result.error.code === "NOT_FOUND"
          ? 401
          : result.error.code === "RATE_LIMITED"
            ? 429
            : 400;
      return c.json(
        { code: result.error.code, message: result.error.message },
        status,
      );
    }

    return c.json({ ok: true, messageId: result.value.messageId });
  });

export { webhookIngestRoutes };
