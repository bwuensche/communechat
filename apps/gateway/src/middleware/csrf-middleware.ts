// CSRF Protection Middleware
// Validates CSRF token for state-changing requests (POST, PUT, PATCH, DELETE)

import type { Context, Next } from "hono";
import { validateCsrfToken, CSRF_HEADER } from "../lib/cookies";

// HTTP methods that require CSRF protection
const PROTECTED_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

// Paths that are exempt from CSRF protection
// - Auth endpoints: login/register need to work before CSRF token is issued
// - WebSocket: uses separate authentication
const EXEMPT_PATHS = [
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
  "/api/v1/auth/verify-email",
  "/api/v1/auth/resend-verification",
  "/ws",
];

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

  // Validate CSRF token
  if (!validateCsrfToken(c)) {
    return c.json(
      {
        code: "CSRF_VALIDATION_FAILED",
        message: `Missing or invalid CSRF token. Include the ${CSRF_HEADER} header with your request.`,
      },
      403,
    );
  }

  return next();
}
