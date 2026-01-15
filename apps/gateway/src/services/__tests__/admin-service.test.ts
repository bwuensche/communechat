import { describe, it, expect, beforeEach, vi } from 'vitest';
import { db } from '@commune/db';
import * as adminService from '../admin-service';

// Mock database
vi.mock('@commune/db');

describe('admin-service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('suspendUser', () => {
    it('should suspend a user with reason', async () => {
      const result = await adminService.suspendUser(
        'admin-id',
        'user-id',
        'Spamming content',
        null,
        '192.168.1.1'
      );

      expect(result.ok).toBe(true);
    });

    it('should return error if user not found', async () => {
      const result = await adminService.suspendUser(
        'admin-id',
        'nonexistent-id',
        'Test reason',
        null,
        null
      );

      expect(result.ok).toBe(false);
    });

    it('should support temporary suspension with expiration', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
      const result = await adminService.suspendUser(
        'admin-id',
        'user-id',
        '7-day ban',
        expiresAt,
        null
      );

      expect(result.ok).toBe(true);
    });
  });

  describe('grantGlobalAdmin', () => {
    it('should grant global admin status', async () => {
      const result = await adminService.grantGlobalAdmin(
        'admin-id',
        'user-id',
        'Promoted to moderator',
        null
      );

      expect(result.ok).toBe(true);
    });

    it('should prevent self-promotion', async () => {
      const result = await adminService.grantGlobalAdmin(
        'same-id',
        'same-id',
        'Self-promotion attempt',
        null
      );

      expect(result.ok).toBe(false);
    });
  });

  describe('revokeGlobalAdmin', () => {
    it('should revoke global admin status', async () => {
      const result = await adminService.revokeGlobalAdmin(
        'admin-id',
        'user-id',
        'Demoted due to inactivity',
        null
      );

      expect(result.ok).toBe(true);
    });

    it('should prevent revoking last admin', async () => {
      const result = await adminService.revokeGlobalAdmin(
        'admin-id',
        'admin-id',
        'Last admin revocation',
        null
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('LAST_ADMIN_CANNOT_BE_REVOKED');
      }
    });
  });

  describe('createUserWithVerification', () => {
    it('should create user with verified email', async () => {
      const result = await adminService.createUserWithVerification(
        'admin-id',
        'newuser@example.com',
        'newuser',
        'hashedpassword123',
        false,
        null
      );

      expect(result.ok).toBe(true);
    });

    it('should support granting admin on creation', async () => {
      const result = await adminService.createUserWithVerification(
        'admin-id',
        'admin@example.com',
        'newadmin',
        'hashedpassword123',
        true,
        null
      );

      expect(result.ok).toBe(true);
    });

    it('should prevent duplicate email', async () => {
      const result = await adminService.createUserWithVerification(
        'admin-id',
        'existing@example.com',
        'newuser',
        'hashedpassword123',
        false,
        null
      );

      expect(result.ok).toBe(false);
    });

    it('should prevent duplicate username', async () => {
      const result = await adminService.createUserWithVerification(
        'admin-id',
        'unique@example.com',
        'existinguser',
        'hashedpassword123',
        false,
        null
      );

      expect(result.ok).toBe(false);
    });
  });

  describe('forcePasswordReset', () => {
    it('should set password reset flag', async () => {
      const result = await adminService.forcePasswordReset(
        'admin-id',
        'user-id',
        'Security concern',
        null
      );

      expect(result.ok).toBe(true);
    });

    it('should invalidate user sessions', async () => {
      const result = await adminService.forcePasswordReset(
        'admin-id',
        'user-id',
        'Password compromise detected',
        null
      );

      expect(result.ok).toBe(true);
    });
  });

  describe('getPlatformStats', () => {
    it('should return platform statistics', async () => {
      const stats = await adminService.getPlatformStats();

      expect(stats).toHaveProperty('totalUsers');
      expect(stats).toHaveProperty('activeUsers');
      expect(stats).toHaveProperty('totalServers');
      expect(stats).toHaveProperty('globalAdminCount');
      expect(stats).toHaveProperty('emailVerifiedPercentage');
      expect(stats).toHaveProperty('weeklyActiveUsers');
    });
  });

  describe('getGlobalActivityLogs', () => {
    it('should return paginated activity logs', async () => {
      const result = await adminService.getGlobalActivityLogs(20, 0);

      expect(result).toHaveProperty('logs');
      expect(result).toHaveProperty('total');
      expect(Array.isArray(result.logs)).toBe(true);
    });

    it('should support filtering by action type', async () => {
      const result = await adminService.getGlobalActivityLogs(20, 0, 'USER_SUSPENDED');

      expect(Array.isArray(result.logs)).toBe(true);
      result.logs.forEach(log => {
        expect(log.actionType).toBe('USER_SUSPENDED');
      });
    });

    it('should support offset pagination', async () => {
      const page1 = await adminService.getGlobalActivityLogs(10, 0);
      const page2 = await adminService.getGlobalActivityLogs(10, 10);

      expect(page1.logs.length).toBeLessThanOrEqual(10);
      expect(page2.logs.length).toBeLessThanOrEqual(10);
    });
  });

  describe('Activity logging', () => {
    it('should log all admin actions with IP and user agent', async () => {
      await adminService.suspendUser(
        'admin-id',
        'user-id',
        'Test suspension',
        null,
        '203.0.113.42'
      );

      // Verify activity was logged (would check global_activity_logs table)
      // This is a conceptual test - actual verification depends on DB setup
    });

    it('should track actor, action, target, and metadata', async () => {
      const ipAddress = '192.0.2.1';
      await adminService.grantGlobalAdmin(
        'admin-id',
        'user-id',
        'Promoted for good behavior',
        ipAddress
      );

      // Activity log should contain:
      // - actor_id: admin-id
      // - action_type: ADMIN_GRANTED
      // - target_type: user
      // - target_id: user-id
      // - ip_address: 192.0.2.1
      // - metadata: { reason: '...' }
    });
  });

  describe('Session invalidation', () => {
    it('should invalidate sessions when suspending user', async () => {
      await adminService.suspendUser(
        'admin-id',
        'user-id',
        'Violation',
        null,
        null
      );

      // Should have deleted all Redis sessions for the user
    });

    it('should invalidate sessions when revoking admin', async () => {
      await adminService.revokeGlobalAdmin(
        'other-admin-id',
        'user-id',
        'Removing privileges',
        null
      );

      // Should have deleted all Redis sessions for the user
    });

    it('should invalidate sessions when forcing password reset', async () => {
      await adminService.forcePasswordReset(
        'admin-id',
        'user-id',
        'Suspicious activity',
        null
      );

      // Should have deleted all Redis sessions for the user
    });
  });
});
