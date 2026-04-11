// Authentication middleware for admin-gateway
// Simplified JWT-only auth (no API token support — bots shouldn't hit admin APIs)

import {
  verifyToken,
  getCookie,
  ACCESS_TOKEN_COOKIE,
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

  if (result.value.type !== "access") {
    return c.json(
      {
        code: "TOKEN_INVALID",
        message: "Invalid token type",
      },
      401,
    );
  }

  c.set("userId", result.value.userId);
  c.set("authResolved", true);
  await withContext({ userId: result.value.userId }, () => next());
}
