// Authentication middleware for admin-gateway
// Simplified JWT-only auth (no API token support — bots shouldn't hit admin APIs)

import {
  verifyToken,
  getCookie,
  ACCESS_TOKEN_COOKIE,
  AUDIENCES,
  isAccessTokenDenylisted,
} from "@commune/gateway-shared";
import { withContext } from "@commune/utils/logger";
import type { Context, Next } from "hono";

declare module "hono" {
  interface ContextVariableMap {
    userId: string;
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

  // Pin audience to admin: the admin gateway must never accept a token
  // issued for the public main-gateway audience (SEC-008 / AUTH-002).
  const result = await verifyToken(token, {
    expectedAudience: AUDIENCES.admin,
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

  if (result.value.type !== "access") {
    return c.json(
      {
        code: "TOKEN_INVALID",
        message: "Invalid token type",
      },
      401,
    );
  }

  // Emergency revocation (JWT-HARDEN-005): an admin can blacklist an
  // in-flight jti so the session dies immediately rather than waiting
  // up to 15 min for natural expiry.
  if (await isAccessTokenDenylisted(result.value.jti)) {
    return c.json(
      {
        code: "TOKEN_INVALID",
        message: "Token revoked",
      },
      401,
    );
  }

  c.set("userId", result.value.userId);
  c.set("authResolved", true);
  await withContext({ userId: result.value.userId }, () => next());
}
