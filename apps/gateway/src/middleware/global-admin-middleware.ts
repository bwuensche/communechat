// F020: Global Admin Middleware
// Protects admin routes by verifying global admin status

import type { Context, Next } from 'hono';
import { verifyToken } from '../lib/jwt';
import { isGlobalAdmin } from '../lib/permissions';
import { redis } from '../lib/redis';

/**
 * Middleware to protect global admin routes
 * Checks:
 * 1. User is authenticated
 * 2. User has isGlobalAdmin flag in JWT
 * 3. User is not in Redis revocation list
 * 4. Fallback: Query database to verify admin status (in case JWT is stale)
 */
export async function globalAdminMiddleware(c: Context, next: Next) {
  // Try X-Auth-Token first (used when basic-auth strips Authorization header)
  const authToken = c.req.header('X-Auth-Token');
  let token: string | undefined;

  if (authToken) {
    token = authToken;
  } else {
    // Fallback to Authorization header for backwards compatibility
    const authHeader = c.req.header('Authorization');
    token = authHeader?.replace('Bearer ', '');
  }

  if (!token) {
    return c.json(
      {
        code: 'UNAUTHORIZED',
        message: 'Missing authentication token',
      },
      401
    );
  }

  // Verify token
  const tokenResult = await verifyToken(token);
  if (!tokenResult.ok) {
    return c.json(
      {
        code: 'INVALID_TOKEN',
        message: 'Invalid or expired token',
      },
      401
    );
  }

  const { userId } = tokenResult.value;

  // Check if user is in revocation list (immediate revocation after admin status removed)
  const isRevoked = await redis.get(`revoked:${userId}`);
  if (isRevoked) {
    return c.json(
      {
        code: 'FORBIDDEN',
        message: 'Your admin privileges have been revoked',
      },
      403
    );
  }

  // Check JWT flag (cached for performance)
  if (tokenResult.value.isGlobalAdmin) {
    // Double-check in case long-running requests and JWT flag is stale
    const admin = await isGlobalAdmin(userId);
    if (!admin) {
      return c.json(
        {
          code: 'FORBIDDEN',
          message: 'You are not a global admin',
        },
        403
      );
    }
  } else {
    // If JWT flag not set, fallback to database query
    const admin = await isGlobalAdmin(userId);
    if (!admin) {
      return c.json(
        {
          code: 'FORBIDDEN',
          message: 'You are not a global admin',
        },
        403
      );
    }
  }

  // Set context for downstream handlers
  c.set('userId', userId);
  c.set('isGlobalAdmin', true);

  // Extract IP address from proxy headers (take first IP from X-Forwarded-For if present)
  const xForwardedFor = c.req.header('x-forwarded-for');
  const clientIp = xForwardedFor
    ? xForwardedFor.split(',')[0]?.trim() ?? null
    : c.req.header('cf-connecting-ip') || null;
  c.set('ipAddress', clientIp);
  c.set('userAgent', c.req.header('user-agent') || null);

  return next();
}
