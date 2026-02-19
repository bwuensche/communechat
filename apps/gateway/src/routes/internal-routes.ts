// Internal API routes (authenticated with service token)
// These endpoints are for service-to-service communication only

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "@commune/utils";
import type { MiddlewareHandler } from "hono";

import {
  linkFilesToMessage,
  getAttachmentsForMessages,
} from "../services/file-service";

// Security: Require INTERNAL_API_KEY for service-to-service calls
function getInternalApiKey(): string {
  const key = process.env.INTERNAL_API_KEY;

  if (!key) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL: INTERNAL_API_KEY environment variable must be set in production",
      );
    }
    // Allow development fallback only in non-production
    console.warn(
      "WARNING: Using development internal API key. Set INTERNAL_API_KEY in production.",
    );
    return "development-internal-key";
  }

  return key;
}

const INTERNAL_API_KEY = getInternalApiKey();

// Middleware to validate internal service token
const internalAuthMiddleware: MiddlewareHandler = async (c, next) => {
  const apiKey = c.req.header("X-Internal-Api-Key");

  if (!apiKey || apiKey !== INTERNAL_API_KEY) {
    return c.json(
      {
        code: "UNAUTHORIZED",
        message: "Invalid or missing internal API key",
      },
      401,
    );
  }

  await next();
};

const internalRoutes = new Hono();

// Apply internal auth middleware to all routes
internalRoutes.use("*", internalAuthMiddleware);

// Schema for link request
const linkFilesSchema = z.object({
  fileIds: z.array(z.string().uuid()),
  messageId: z.string().uuid(),
});

/**
 * Link uploaded files to a message after message creation.
 * Internal service-to-service endpoint; requires X-Internal-Api-Key header.
 * Updates each file record's messageId field.
 * @param {string[]} body.fileIds - Array of file UUIDs to link
 * @param {string} body.messageId - The message UUID to link files to
 * @returns {200} { ok: true, value: Attachment[] } - Linked file attachments
 * @throws {401} UNAUTHORIZED - Missing or invalid internal API key
 * @throws {500} File linking failed
 */
internalRoutes.post(
  "/files/link",
  zValidator("json", linkFilesSchema),
  async (c) => {
    const { fileIds, messageId } = c.req.valid("json");

    if (fileIds.length === 0) {
      return c.json({ ok: true, value: [] });
    }

    const result = await linkFilesToMessage(fileIds, messageId);

    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, 500);
    }

    return c.json({ ok: true, value: result.value });
  },
);

/**
 * Get file attachments for multiple messages in a single batch query.
 * Internal service-to-service endpoint; requires X-Internal-Api-Key header.
 * Used by the chat service to include attachments in message responses.
 * @param {string} query.ids - Comma-separated message IDs
 * @returns {200} { ok: true, value: Record<messageId, Attachment[]> }
 * @throws {401} UNAUTHORIZED - Missing or invalid internal API key
 */
internalRoutes.get("/files/batch", async (c) => {
  const idsParam = c.req.query("ids");

  if (!idsParam) {
    return c.json({ ok: true, value: {} });
  }

  const messageIds = idsParam.split(",").filter((id) => id.length > 0);

  if (messageIds.length === 0) {
    return c.json({ ok: true, value: {} });
  }

  const result = await getAttachmentsForMessages(messageIds);

  // Convert Map to object for JSON serialization
  const obj: Record<string, unknown> = {};
  for (const [key, value] of result.entries()) {
    obj[key] = value;
  }

  return c.json({ ok: true, value: obj });
});

export { internalRoutes };
