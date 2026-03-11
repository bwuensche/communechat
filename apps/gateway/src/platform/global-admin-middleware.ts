// F020: Global Admin Middleware
// Protects admin routes by verifying global admin status

import type { Context, Next } from "hono";
import { verifyToken } from "./jwt";
import { isGlobalAdmin } from "./permissions";
import { redis } from "./redis";
import { getCookie, ACCESS_TOKEN_COOKIE } from "./cookies";

/**
 * Middleware to protect global admin routes
 * Token lookup order (same as authMiddleware for consistency):
 * 1. X-Auth-Token header (used when Traefik basic-auth strips Authorization header)
 * 2. Authorization: Bearer header
 * 3. access_token cookie (browser requests)
 *
 * Checks:
 * 1. User is authenticated (valid JWT)
 * 2. User has isGlobalAdmin flag in JWT
 * 3. User is not in Redis revocation list
 * 4. Fallback: Query database to verify admin status (in case JWT is stale)
 */
export async function globalAdminMiddleware(c: Context, next: Next) {
  // Try X-Auth-Token first (used when basic-auth strips Authorization header)
  const authToken = c.req.header("X-Auth-Token");
  let token: string | undefined;

  if (authToken) {
    token = authToken;
  } else {
    // Fallback to Authorization header for backwards compatibility
    const authHeader = c.req.header("Authorization");
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7);
    } else {
      // Fallback to cookie (browser requests via Traefik, which strips Authorization header)
      token = getCookie(c, ACCESS_TOKEN_COOKIE);
    }
  }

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

  // Check JWT flag (cached for performance)
  if (tokenResult.value.isGlobalAdmin) {
    // Double-check in case long-running requests and JWT flag is stale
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
  } else {
    // If JWT flag not set, fallback to database query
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

// Validate IP address format (IPv4 or IPv6)
// IP addresses have fixed max length (15 chars IPv4, 39 chars IPv6)
const IPV4_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const IPV6_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:[a-fA-F0-9]{1,4}:){7}[a-fA-F0-9]{1,4}$|^::(?:[a-fA-F0-9]{1,4}:){0,6}[a-fA-F0-9]{1,4}$|^(?:[a-fA-F0-9]{1,4}:){1,6}::$/;

function isValidIp(ip: string): boolean {
  return IPV4_REGEX.test(ip) || IPV6_REGEX.test(ip);
}

function getValidatedClientIp(c: Context): string | null {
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
