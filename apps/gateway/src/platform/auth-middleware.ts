// Authentication middleware for protected routes

import type { Context, Next } from "hono";
import { withContext } from "@commune/utils/logger";
import { AUDIENCES, isAccessTokenDenylisted } from "@commune/gateway-shared";
import { verifyToken } from "./jwt";
import { verifyToken as verifyApiToken } from "../modules/tokens/service";
import { getCookie, ACCESS_TOKEN_COOKIE } from "./cookies";

// Extend Hono context to include userId and tokenScopes
declare module "hono" {
  interface ContextVariableMap {
    userId: string;
    tokenScopes: string[] | null; // null for JWT auth, array for API token auth
    authResolved: boolean;
  }
}

export async function authMiddleware(c: Context, next: Next) {
  const authHeader = c.req.header("Authorization");
  const bearerToken =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;
  const token = bearerToken ?? getCookie(c, ACCESS_TOKEN_COOKIE);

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
    await withContext({ userId: apiResult.value.userId }, () => next());
    return;
  }

  // JWT verification path. Pin the audience to the main-gateway value:
  // admin-gateway tokens carry `aud: "commune-admin-api"` and must NOT
  // cross the boundary (SEC-008 / AUTH-002 symmetrical enforcement).
  const result = await verifyToken(token, {
    expectedAudience: AUDIENCES.main,
  });

  if (!result.ok) {
    const isExpired = result.error.code === "TOKEN_EXPIRED";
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

  // Emergency revocation: consult the Redis denylist keyed on the token's
  // `jti`. Non-revoked tokens have no entry (O(1) GET, null return). A
  // revoked jti causes the middleware to fail the request with 401 so the
  // client is forced back through /auth/refresh.
  if (await isAccessTokenDenylisted(result.value.jti)) {
    return c.json(
      {
        code: "TOKEN_INVALID",
        message: "Token revoked",
      },
      401,
    );
  }

  // Set userId in context for downstream handlers
  c.set("userId", result.value.userId);
  // JWT users have full access (null scopes)
  c.set("tokenScopes", null);
  c.set("authResolved", true);

  await withContext({ userId: result.value.userId }, () => next());
}

/**
 * Middleware factory to require a specific scope for API token auth.
 *
 * JWT users (tokenScopes === null) bypass scope checks — they have full access
 * by design. If a route needs to restrict access to API tokens only, add an
 * explicit check for `c.get("tokenScopes") !== null` in the route handler.
 *
 * Individual routes using this middleware should still enforce their own
 * authorization (e.g., checking requesterId === userId) as a defense-in-depth
 * measure against JWT users accessing scoped endpoints.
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
