// Authentication middleware for protected routes

import type { Context, Next } from 'hono';
import { verifyToken } from '../lib/jwt';
import { getCookie, ACCESS_TOKEN_COOKIE } from '../lib/cookies';

// Extend Hono context to include userId
declare module 'hono' {
  interface ContextVariableMap {
    userId: string;
  }
}

export async function authMiddleware(c: Context, next: Next) {
  // Try to get token from X-Auth-Token header first (used when basic-auth strips Authorization header)
  const authToken = c.req.header('X-Auth-Token');
  let token: string | undefined;

  if (authToken) {
    token = authToken;
  } else {
    // Fallback to Authorization header for backwards compatibility
    const authHeader = c.req.header('Authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7); // Remove 'Bearer ' prefix
    } else {
      // Fallback to cookie
      token = getCookie(c, ACCESS_TOKEN_COOKIE);
    }
  }

  if (!token) {
    return c.json(
      {
        code: 'TOKEN_INVALID',
        message: 'Missing or invalid authorization',
      },
      401
    );
  }
  const result = await verifyToken(token);

  if (!result.ok) {
    const isExpired = result.error.message.includes('expired');
    return c.json(
      {
        code: isExpired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
        message: isExpired ? 'Token expired' : 'Invalid token',
      },
      401
    );
  }

  // Ensure it's an access token, not a refresh token
  if (result.value.type !== 'access') {
    return c.json(
      {
        code: 'TOKEN_INVALID',
        message: 'Invalid token type',
      },
      401
    );
  }

  // Set userId in context for downstream handlers
  c.set('userId', result.value.userId);

  await next();
}
