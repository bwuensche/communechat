// CSRF Protection Middleware
// Validates CSRF token for state-changing requests (POST, PUT, PATCH, DELETE)

import type { Context, Next } from "hono";
import { getCookie, CSRF_TOKEN_COOKIE, CSRF_HEADER } from "./cookies";

// HTTP methods that require CSRF protection
const PROTECTED_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

interface CsrfOptions {
  /** Paths exempt from CSRF validation (e.g., login/refresh before cookie exists) */
  exemptPaths: string[];
  /** Whether to exempt API token (cmc_) Bearer auth from CSRF. Default: true.
   *  Admin gateways should set this to false since they don't accept API tokens. */
  exemptApiTokens?: boolean;
}

/**
 * Create CSRF middleware with configurable exempt paths and options.
 * Each gateway provides its own exempt paths (e.g., its auth endpoints).
 */
export function createCsrfMiddleware(
  exemptPathsOrOptions: string[] | CsrfOptions,
) {
  const options: CsrfOptions = Array.isArray(exemptPathsOrOptions)
    ? { exemptPaths: exemptPathsOrOptions, exemptApiTokens: true }
    : exemptPathsOrOptions;

  return async (c: Context, next: Next) => {
    const method = c.req.method.toUpperCase();
    const path = c.req.path;

    // Skip for non-protected methods (GET, HEAD, OPTIONS)
    if (!PROTECTED_METHODS.includes(method)) {
      return next();
    }

    // API key authenticated requests bypass CSRF (no cookies involved)
    if (c.get("isApiKeyAuth")) {
      return next();
    }

    // F045b: Exempt API token auth from CSRF (headless agents lack cookies)
    if (options.exemptApiTokens !== false) {
      const authHeader = c.req.header("Authorization");
      if (authHeader && authHeader.startsWith("Bearer cmc_")) {
        return next();
      }
    }

    // Skip for exempt paths
    if (options.exemptPaths.some((exempt) => path.startsWith(exempt))) {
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
          message:
            "CSRF token mismatch. Please refresh the page and try again.",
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
          message:
            "CSRF token mismatch. Please refresh the page and try again.",
        },
        403,
      );
    }

    return next();
  };
}
