// User routes tests
// Tests for user API endpoints including password change

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import { userRoutes } from './user-routes';

// Mock dependencies
vi.mock('@commune/db', () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    }),
  },
  users: {},
}));

vi.mock('../lib/redis', () => ({
  checkRateLimitGeneric: vi.fn().mockResolvedValue({
    allowed: true,
    remaining: 4,
    resetIn: 3600,
  }),
  RATE_LIMITS: {
    passwordChange: { maxAttempts: 5, windowSeconds: 3600 },
  },
}));

vi.mock('../services/auth-service', () => ({
  changePassword: vi.fn(),
}));

vi.mock('../middleware/auth-middleware', () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set('userId', 'test-user-id');
    return next();
  }),
}));

import { checkRateLimitGeneric } from '../lib/redis';
import * as authService from '../services/auth-service';

describe('User Routes', () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route('/api/v1/users', userRoutes);
  });

  describe('POST /api/v1/users/me/password', () => {
    const validPasswordHash = 'a'.repeat(64); // SHA-256 produces 64 hex characters
    const newPasswordHash = 'b'.repeat(64);

    it('should successfully change password', async () => {
      vi.mocked(authService.changePassword).mockResolvedValue({
        ok: true,
        value: { success: true },
      });

      const response = await app.request('/api/v1/users/me/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          newPassword: newPasswordHash,
        }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { success: boolean };
      expect(body.success).toBe(true);
      expect(authService.changePassword).toHaveBeenCalledWith(
        'test-user-id',
        validPasswordHash,
        newPasswordHash
      );
    });

    it('should return 400 for invalid current password', async () => {
      vi.mocked(authService.changePassword).mockResolvedValue({
        ok: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect' },
      });

      const response = await app.request('/api/v1/users/me/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          newPassword: newPasswordHash,
        }),
      });

      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe('INVALID_CREDENTIALS');
      expect(body.message).toBe('Current password is incorrect');
    });

    it('should return 429 when rate limited', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 1800, // 30 minutes
      });

      const response = await app.request('/api/v1/users/me/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          newPassword: newPasswordHash,
        }),
      });

      expect(response.status).toBe(429);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe('RATE_LIMITED');
      expect(body.message).toContain('30 minutes');
    });

    it('should validate password hash length', async () => {
      const response = await app.request('/api/v1/users/me/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: 'too-short',
          newPassword: validPasswordHash,
        }),
      });

      expect(response.status).toBe(400);
    });

    it('should require both currentPassword and newPassword', async () => {
      const response = await app.request('/api/v1/users/me/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: validPasswordHash,
          // missing newPassword
        }),
      });

      expect(response.status).toBe(400);
    });

    it('should reject non-JSON content type', async () => {
      const response = await app.request('/api/v1/users/me/password', {
        method: 'POST',
        body: 'not-json',
      });

      expect(response.status).toBe(400);
    });
  });
});
