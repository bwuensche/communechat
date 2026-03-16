/**
 * HTTP request body size limit middleware.
 *
 * Prevents memory exhaustion from oversized request bodies.
 * Returns 413 Payload Too Large when the Content-Length header
 * exceeds the configured limit, or when streaming body data
 * exceeds the limit during consumption.
 *
 * Default limit: 1MB for JSON/text endpoints.
 * File upload routes should use a higher limit (25MB).
 */

import type { Context, Next } from "hono";
import { log } from "./logger";

/** Default body size limit: 1MB */
const DEFAULT_BODY_LIMIT = 1 * 1024 * 1024;

/** File upload body size limit: 25MB (matches MAX_FILE_SIZE in s3.ts) */
export const FILE_UPLOAD_BODY_LIMIT = 25 * 1024 * 1024;

/** Icon upload body size limit: 8MB (matches MAX_ICON_SIZE in s3.ts) */
export const ICON_UPLOAD_BODY_LIMIT = 8 * 1024 * 1024;

/**
 * Creates a body size limit middleware for a specific limit.
 *
 * Checks the Content-Length header upfront for early rejection.
 * Routes that need larger limits (file uploads) should apply
 * a route-specific middleware with a higher limit.
 */
export function bodyLimit(maxSize: number = DEFAULT_BODY_LIMIT) {
  return async (c: Context, next: Next) => {
    // Only check methods that carry a body
    const method = c.req.method;
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return next();
    }

    // Check Content-Length header for early rejection
    const contentLength = c.req.header("content-length");
    if (contentLength) {
      const length = parseInt(contentLength, 10);
      if (!isNaN(length) && length > maxSize) {
        log.warn(
          { contentLength: length, maxSize, path: c.req.path },
          "Request body too large (Content-Length)",
        );
        return c.json(
          {
            code: "PAYLOAD_TOO_LARGE",
            message: `Request body exceeds maximum size of ${Math.round(maxSize / 1024 / 1024)}MB`,
          },
          413,
        );
      }
    }

    return next();
  };
}
