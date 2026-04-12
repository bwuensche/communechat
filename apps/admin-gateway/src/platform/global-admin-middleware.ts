// F020: Global Admin Middleware (admin-gateway)
// Protects admin routes by verifying global admin status

import type { Context, Next } from "hono";
import {
  verifyToken,
  getCookie,
  ACCESS_TOKEN_COOKIE,
  redis,
} from "@commune/gateway-shared";
import { db, globalAdmins, userCredentials } from "@commune/db";
import { eq, and, isNull } from "drizzle-orm";

/**
 * Check if a user is an active global admin by querying the database.
 */
async function isGlobalAdmin(userId: string): Promise<boolean> {
  const admin = await db.query.globalAdmins.findFirst({
    where: and(eq(globalAdmins.userId, userId), isNull(globalAdmins.revokedAt)),
  });
  return !!admin;
}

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

  // Extract and validate IP address from proxy headers
  const clientIp = getValidatedClientIp(c);
  c.set("ipAddress", clientIp);
  c.set("userAgent", c.req.header("user-agent") || null);

  return next();
}

// Validate IP address format (IPv4 or IPv6)
const IPV4_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const IPV6_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:[a-fA-F0-9]{1,4}:){7}[a-fA-F0-9]{1,4}$|^::(?:[a-fA-F0-9]{1,4}:){0,6}[a-fA-F0-9]{1,4}$|^(?:[a-fA-F0-9]{1,4}:){1,6}::$/;

function isValidIp(ip: string): boolean {
  return IPV4_REGEX.test(ip) || IPV6_REGEX.test(ip);
}

export function getValidatedClientIp(c: Context): string | null {
  // Check X-Forwarded-For first (from reverse proxy)
  const forwardedFor = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFor && isValidIp(forwardedFor)) {
    return forwardedFor;
  }

  // Check Cloudflare header
  const cfIp = c.req.header("cf-connecting-ip");
  if (cfIp && isValidIp(cfIp)) {
    return cfIp;
  }

  return null;
}
