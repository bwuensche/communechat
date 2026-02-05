// CSRF Protection Middleware
// Validates CSRF token for state-changing requests (POST, PUT, PATCH, DELETE)

import type { Context, Next } from "hono";
import { getCookie, CSRF_TOKEN_COOKIE, CSRF_HEADER } from "../lib/cookies";

// HTTP methods that require CSRF protection
const PROTECTED_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

// Paths that are exempt from CSRF protection
// - Auth endpoints: login/register need to work before CSRF token is issued
// - Internal endpoints: protected by X-Internal-Api-Key header validation
// - Webhooks: authenticated via signature verification, not user cookies
// - WebSocket: uses separate authentication
const EXEMPT_PATHS = [
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
  "/api/v1/auth/verify-email",
  "/api/v1/auth/resend-verification",
  "/api/v1/internal",
  "/api/v1/webhooks",
  "/ws",
];

// Pattern-based exemptions for dynamic paths
// - Bot reply: authenticated via HMAC signature, not user cookies
const EXEMPT_PATTERNS = [/^\/api\/v1\/bots\/[^/]+\/reply$/];

/**
 * CSRF protection middleware
 * Validates that state-changing requests include a valid CSRF token
 */
export async function csrfMiddleware(c: Context, next: Next) {
  const method = c.req.method.toUpperCase();
  const path = c.req.path;

  // Skip for non-protected methods (GET, HEAD, OPTIONS)
  if (!PROTECTED_METHODS.includes(method)) {
    return next();
  }

  // Skip for exempt paths
  if (EXEMPT_PATHS.some((exempt) => path.startsWith(exempt))) {
    return next();
  }

  // Skip for pattern-based exemptions
  if (EXEMPT_PATTERNS.some((pattern) => pattern.test(path))) {
    return next();
  }

  // Validate CSRF token with specific error messages
  const cookieToken = getCookie(c, CSRF_TOKEN_COOKIE);
  const headerToken = c.req.header(CSRF_HEADER);

  if (!cookieToken) {
    return c.json(
      {
        code: "CSRF_COOKIE_MISSING",
        message:
          "CSRF cookie is missing. Please refresh the page or log in again.",
      },
      403,
    );
  }

  if (!headerToken) {
    return c.json(
      {
        code: "CSRF_HEADER_MISSING",
        message: `CSRF header is missing. Include the ${CSRF_HEADER} header with your request.`,
      },
      403,
    );
  }

  // Use timing-safe comparison to prevent timing attacks
  if (cookieToken.length !== headerToken.length) {
    return c.json(
      {
        code: "CSRF_TOKEN_MISMATCH",
        message: "CSRF token mismatch. Please refresh the page and try again.",
      },
      403,
    );
  }

  // Constant-time comparison
  let result = 0;
  for (let i = 0; i < cookieToken.length; i++) {
    result |= cookieToken.charCodeAt(i) ^ headerToken.charCodeAt(i);
  }

  if (result !== 0) {
    return c.json(
      {
        code: "CSRF_TOKEN_MISMATCH",
        message: "CSRF token mismatch. Please refresh the page and try again.",
      },
      403,
    );
  }

  return next();
}
