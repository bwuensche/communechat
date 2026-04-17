/**
 * HTTP request body size limit middleware.
 *
 * Prevents memory exhaustion from oversized request bodies.
 * Returns 413 Payload Too Large when the Content-Length header
 * exceeds the configured limit.
 *
 * Default limit: 1MB for JSON/text endpoints. Multipart requests get a
 * higher cap (FILE_UPLOAD_BODY_LIMIT = 25MB) because multipart is used
 * exclusively by file-upload routes whose handlers enforce their own
 * feature-specific size checks (5MB for artifacts, 25MB for channel
 * files, 8MB for icons/avatars). Capping multipart at 1MB here would
 * shadow those handlers and block legitimate uploads with a generic
 * PAYLOAD_TOO_LARGE instead of the feature-specific error code.
 */

import type { Context, Next } from "hono";
import { createLogger } from "@commune/utils/logger";

const log = createLogger("body-limit");

/** Default body size limit: 1MB */
const DEFAULT_BODY_LIMIT = 1 * 1024 * 1024;

/** File upload body size limit: 25MB */
export const FILE_UPLOAD_BODY_LIMIT = 25 * 1024 * 1024;

/** Icon upload body size limit: 8MB */
export const ICON_UPLOAD_BODY_LIMIT = 8 * 1024 * 1024;

/**
 * Creates a body size limit middleware for a specific limit.
 *
 * For `multipart/form-data` the effective cap is raised to
 * max(maxSize, FILE_UPLOAD_BODY_LIMIT) so that per-route handlers can
 * enforce their feature-specific limits (e.g. 5MB artifact upload,
 * 8MB icon, 25MB channel file) and return the correct error codes.
 * This keeps the middleware as a DoS backstop (never exceed 25MB)
 * without silently shadowing route-level validation.
 */
export function bodyLimit(maxSize: number = DEFAULT_BODY_LIMIT) {
  return async (c: Context, next: Next) => {
    // Only check methods that carry a body
    const method = c.req.method;
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return next();
    }

    const contentType = c.req.header("content-type") ?? "";
    const isMultipart = contentType
      .toLowerCase()
      .startsWith("multipart/form-data");
    const effectiveMax = isMultipart
      ? Math.max(maxSize, FILE_UPLOAD_BODY_LIMIT)
      : maxSize;

    // Check Content-Length header for early rejection
    const contentLength = c.req.header("content-length");
    if (contentLength) {
      const length = parseInt(contentLength, 10);
      if (!isNaN(length) && length > effectiveMax) {
        log.warn("Request body too large (Content-Length)", {
          contentLength: length,
          maxSize: effectiveMax,
          path: c.req.path,
          isMultipart,
        });
        return c.json(
          {
            code: "PAYLOAD_TOO_LARGE",
            message: `Request body exceeds maximum size of ${Math.round(effectiveMax / 1024 / 1024)}MB`,
          },
          413,
        );
      }
    }

    return next();
  };
}
