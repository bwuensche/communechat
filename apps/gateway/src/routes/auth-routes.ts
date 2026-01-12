// Authentication routes

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import {
  registerSchema,
  loginSchema,
  refreshSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '@commune/utils';

import {
  registerUser,
  loginUser,
  refreshTokens,
  logoutUser,
  verifyEmail,
  resendVerification,
} from '../services/auth-service';
import { checkRateLimit, resetRateLimit } from '../lib/redis';
import { authMiddleware } from '../middleware/auth-middleware';

const authRoutes = new Hono();

// Helper to get client IP
function getClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return (
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    'unknown'
  );
}

// POST /api/v1/auth/register
authRoutes.post('/register', zValidator('json', registerSchema), async (c) => {
  try {
    const { email, username, password } = c.req.valid('json');

    const result = await registerUser(email, username, password);

    if (!result.ok) {
      const { code, message } = result.error;
      if (code === 'EMAIL_EXISTS' || code === 'USERNAME_EXISTS') {
        return c.json({ code, message }, 400);
      }
      return c.json({ code, message }, 400);
    }

    return c.json(result.value, 201);
  } catch (error) {
    console.error('Registration error:', error);
    return c.json(
      {
        code: 'REGISTRATION_ERROR',
        message: error instanceof Error ? error.message : 'Registration failed',
      },
      500
    );
  }
});

// POST /api/v1/auth/verify-email
authRoutes.post(
  '/verify-email',
  zValidator('json', verifyEmailSchema),
  async (c) => {
    const { token } = c.req.valid('json');

    const result = await verifyEmail(token);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        400
      );
    }

    return c.json(result.value);
  }
);

// POST /api/v1/auth/resend-verification
authRoutes.post(
  '/resend-verification',
  zValidator('json', resendVerificationSchema),
  async (c) => {
    const { email } = c.req.valid('json');

    const result = await resendVerification(email);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        400
      );
    }

    return c.json(result.value);
  }
);

// POST /api/v1/auth/login
authRoutes.post('/login', zValidator('json', loginSchema), async (c) => {
  const ip = getClientIp(c);

  // Check rate limit
  const rateLimit = await checkRateLimit(ip);
  if (!rateLimit.allowed) {
    return c.json(
      {
        code: 'RATE_LIMITED',
        message: `Too many login attempts. Please try again in ${Math.ceil(rateLimit.resetIn / 60)} minutes.`,
      },
      429
    );
  }

  const { email, password } = c.req.valid('json');
  const result = await loginUser(email, password);

  if (!result.ok) {
    const { code, message } = result.error;
    if (code === 'INVALID_CREDENTIALS') {
      return c.json({ code, message }, 401);
    }
    if (code === 'EMAIL_NOT_VERIFIED') {
      return c.json({ code, message }, 403);
    }
    return c.json({ code, message }, 401);
  }

  // Reset rate limit on successful login
  await resetRateLimit(ip);

  return c.json(result.value);
});

// POST /api/v1/auth/refresh
authRoutes.post('/refresh', zValidator('json', refreshSchema), async (c) => {
  const { refreshToken } = c.req.valid('json');

  const result = await refreshTokens(refreshToken);

  if (!result.ok) {
    return c.json(
      { code: result.error.code, message: result.error.message },
      401
    );
  }

  return c.json({ tokens: result.value });
});

// POST /api/v1/auth/logout
authRoutes.post('/logout', authMiddleware, async (c) => {
  // Get refresh token from header (optional)
  const refreshToken = c.req.header('x-refresh-token');

  if (refreshToken) {
    await logoutUser(refreshToken);
  }

  return c.json({ success: true });
});

export { authRoutes };
