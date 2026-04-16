// F020: Global Admin Middleware
// Protects admin routes by verifying global admin status

import type { Context, Next } from "hono";
import { eq } from "drizzle-orm";
import { verifyToken } from "./jwt";
import { isGlobalAdmin } from "./permissions";
import { redis } from "./redis";
import { getCookie, ACCESS_TOKEN_COOKIE } from "./cookies";
import { getClientIp } from "@commune/gateway-shared";
import { db, userCredentials } from "@commune/db";

/**
 * Middleware to protect global admin routes
 * Token lookup order (same as authMiddleware for consistency):
 * 1. Authorization: Bearer header
 * 2. access_token cookie (browser requests)
 *
 * Checks:
 * 1. User is authenticated (valid JWT)
 * 2. User is not in Redis revocation list
 * 3. User is a global admin (verified against DB — never trusts JWT claims)
 */
export async function globalAdminMiddleware(c: Context, next: Next) {
  const authHeader = c.req.header("Authorization");
  const bearerToken =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;
  const token = bearerToken ?? getCookie(c, ACCESS_TOKEN_COOKIE);

  if (!token) {
    return c.json(
      {
        code: "UNAUTHORIZED",
        message: "Missing authentication token",
      },
      401,
    );
  }

  // Verify token
  const tokenResult = await verifyToken(token);
  if (!tokenResult.ok) {
    return c.json(
      {
        code: "INVALID_TOKEN",
        message: "Invalid or expired token",
      },
      401,
    );
  }

  // JWT-002: reject refresh tokens on protected routes (defense-in-depth;
  // cookie path already scopes them, but this closes the Authorization: Bearer
  // bypass where a caller could present a refresh JWT directly).
  if (tokenResult.value.type !== "access") {
    return c.json(
      {
        code: "INVALID_TOKEN",
        message: "Invalid token type",
      },
      401,
    );
  }

  const { userId } = tokenResult.value;

  // Check if user is in revocation list (immediate revocation after admin status removed)
  const isRevoked = await redis.get(`revoked:${userId}`);
  if (isRevoked) {
    return c.json(
      {
        code: "FORBIDDEN",
        message: "Your admin privileges have been revoked",
      },
      403,
    );
  }

  // Verify admin status against the database (authoritative source)
  const admin = await isGlobalAdmin(userId);
  if (!admin) {
    return c.json(
      {
        code: "FORBIDDEN",
        message: "You are not a global admin",
      },
      403,
    );
  }

  // ADMIN-001: parity with admin-gateway. Catches direct DB suspensions that
  // bypass the normal suspendUser() flow (which would also set the Redis
  // revocation key checked above). Without this check, a suspended admin's
  // valid in-flight access token still satisfied this middleware on the main
  // gateway during the 15-minute access window.
  const creds = await db.query.userCredentials.findFirst({
    where: eq(userCredentials.actorId, userId),
    columns: { suspendedAt: true },
  });
  if (creds?.suspendedAt) {
    return c.json(
      {
        code: "FORBIDDEN",
        message: "Account is suspended",
      },
      403,
    );
  }

  // Set context for downstream handlers
  c.set("userId", userId);
  c.set("isGlobalAdmin", true);
  c.set("authResolved", true);

  // Extract and validate IP address from proxy headers
  // Note: X-Forwarded-For can be spoofed - only trust when behind a known proxy
  const clientIp = getValidatedClientIp(c);
  c.set("ipAddress", clientIp);
  c.set("userAgent", c.req.header("user-agent") || null);

  return next();
}

function getValidatedClientIp(c: Context): string | null {
  // Main gateway: prefer the reverse-proxy-set headers, fall back to
  // Cloudflare for customer deployments that chain through CF in front of
  // our ingress.
  return getClientIp(c, {
    headerOrder: ["x-real-ip", "x-forwarded-for", "cf-connecting-ip"],
  });
}
