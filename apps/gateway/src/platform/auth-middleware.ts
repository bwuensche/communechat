// Authentication middleware for protected routes

import type { Context, Next } from "hono";
import { verifyToken } from "./jwt";
import { verifyToken as verifyApiToken } from "../modules/tokens/service";
import { getCookie, ACCESS_TOKEN_COOKIE } from "./cookies";
import { checkUserRevoked } from "./redis";

// Extend Hono context to include userId and tokenScopes
declare module "hono" {
  interface ContextVariableMap {
    userId: string;
    tokenScopes: string[] | null; // null for JWT auth, array for API token auth
    authResolved: boolean;
  }
}

export async function authMiddleware(c: Context, next: Next) {
  // Try to get token from X-Auth-Token header first (used when basic-auth strips Authorization header)
  const authToken = c.req.header("X-Auth-Token");
  let token: string | undefined;

  if (authToken) {
    token = authToken;
  } else {
    // Fallback to Authorization header for backwards compatibility
    const authHeader = c.req.header("Authorization");
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7); // Remove 'Bearer ' prefix
    } else {
      // Fallback to cookie
      token = getCookie(c, ACCESS_TOKEN_COOKIE);
    }
  }

  if (!token) {
    return c.json(
      {
        code: "TOKEN_INVALID",
        message: "Missing or invalid authorization",
      },
      401,
    );
  }

  // F045b: Check for API token (cmc_ prefix) before JWT verification
  if (token.startsWith("cmc_")) {
    const apiResult = await verifyApiToken(token);
    if (!apiResult.ok) {
      const isExpired = apiResult.error.code === "TOKEN_EXPIRED";
      return c.json(
        {
          code: isExpired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
          message: apiResult.error.message,
        },
        401,
      );
    }
    c.set("userId", apiResult.value.userId);
    c.set("tokenScopes", apiResult.value.scopes);
    c.set("authResolved", true);
    await next();
    return;
  }

  // JWT verification path
  const result = await verifyToken(token);

  if (!result.ok) {
    const isExpired = result.error.message.includes("expired");
    return c.json(
      {
        code: isExpired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
        message: isExpired ? "Token expired" : "Invalid token",
      },
      401,
    );
  }

  // Ensure it's an access token, not a refresh token
  if (result.value.type !== "access") {
    return c.json(
      {
        code: "TOKEN_INVALID",
        message: "Invalid token type",
      },
      401,
    );
  }

  // Check if user's sessions have been revoked (password change, suspension, etc.)
  const revokedAt = await checkUserRevoked(result.value.userId);
  if (revokedAt) {
    // Reject tokens issued before the revocation
    const iat = result.value.iat;
    if (iat && iat * 1000 < revokedAt) {
      return c.json(
        {
          code: "TOKEN_REVOKED",
          message: "Session has been revoked. Please log in again.",
        },
        401,
      );
    }
  }

  // Set userId in context for downstream handlers
  c.set("userId", result.value.userId);
  // JWT users have full access (null scopes)
  c.set("tokenScopes", null);
  c.set("authResolved", true);

  await next();
}

/**
 * Middleware factory to require a specific scope for API token auth.
 * JWT users (tokenScopes === null) are allowed through (full access).
 */
export function requireScope(scope: string) {
  return async (c: Context, next: Next) => {
    const scopes = c.get("tokenScopes");
    // If null (JWT auth) or undefined, allow all — JWT users have full access
    if (scopes === null || scopes === undefined) {
      return next();
    }
    if (!scopes.includes(scope)) {
      return c.json(
        { code: "INSUFFICIENT_SCOPE", message: `Required scope: ${scope}` },
        403,
      );
    }
    return next();
  };
}
