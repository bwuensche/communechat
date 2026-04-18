// F020: Global Admin Middleware (admin-gateway)
// Protects admin routes by verifying global admin status

import type { Context, Next } from "hono";
import {
  verifyToken,
  getCookie,
  ACCESS_TOKEN_COOKIE,
  AUDIENCES,
  redis,
  getClientIp,
  isAccessTokenDenylisted,
} from "@commune/gateway-shared";
import { db, userCredentials } from "@commune/db";
import { eq } from "drizzle-orm";
import { isGlobalAdmin } from "./global-admin";

// Admin gateway runs behind Cloudflare in production, so prefer its header
// when present. Falls back to the standard nginx/Traefik chain for VPN-only
// deployments that don't front with Cloudflare.
const ADMIN_CLIENT_IP_ORDER = [
  "cf-connecting-ip",
  "x-forwarded-for",
  "x-real-ip",
] as const;

/**
 * Middleware to protect global admin routes.
 * Token lookup order (same as authMiddleware for consistency):
 * 1. Authorization: Bearer header
 * 2. access_token cookie (browser requests)
 *
 * Checks:
 * 1. User is authenticated (valid JWT)
 * 2. User is not in Redis revocation list
 * 3. User has global admin status (JWT flag + DB verification)
 */
export async function globalAdminMiddleware(c: Context, next: Next) {
  // API key auth already validated admin access — skip JWT + DB verification
  if (c.get("isApiKeyAuth") && c.get("isGlobalAdmin")) {
    return next();
  }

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

  // Verify token. Pin audience to the admin-only namespace so a leaked
  // main-gateway access token (audience "commune-api") cannot satisfy this
  // middleware even within its 15-minute lifetime (SEC-008 hardened token
  // *issuance*; this completes the symmetry by hardening *verification*).
  const tokenResult = await verifyToken(token, {
    expectedAudience: AUDIENCES.admin,
  });
  if (!tokenResult.ok) {
    return c.json(
      {
        code: "INVALID_TOKEN",
        message: "Invalid or expired token",
      },
      401,
    );
  }

  // Ensure it's an access token, not a refresh token
  if (tokenResult.value.type !== "access") {
    return c.json(
      {
        code: "INVALID_TOKEN",
        message: "Invalid token type",
      },
      401,
    );
  }

  const { userId, jti } = tokenResult.value;

  // Emergency access-token revocation (JWT-HARDEN-005): check the jti-based
  // denylist before the user-level revocation list — it's cheaper (one GET)
  // and a revoked jti is an unambiguous kill-switch regardless of admin state.
  if (await isAccessTokenDenylisted(jti)) {
    return c.json(
      {
        code: "INVALID_TOKEN",
        message: "Token revoked",
      },
      401,
    );
  }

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

  // Always verify admin status against database (regardless of JWT flag)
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

  // Check account suspension (defense-in-depth: catches direct DB suspensions that
  // bypass the normal suspendUser() flow which would set the Redis revocation key)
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

  // CQ-002: Use the shared getClientIp with Cloudflare-first ordering to
  // eliminate the previously duplicated IP-regex + extraction logic that
  // diverged in header priority (SEC-009).
  const clientIp = getValidatedClientIp(c);
  c.set("ipAddress", clientIp);
  c.set("userAgent", c.req.header("user-agent") || null);

  return next();
}

export function getValidatedClientIp(c: Context): string | null {
  return getClientIp(c, { headerOrder: ADMIN_CLIENT_IP_ORDER });
}
