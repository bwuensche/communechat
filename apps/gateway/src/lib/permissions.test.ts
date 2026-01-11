// Permission utilities tests (F005)

import { describe, it, expect } from 'vitest';
import {
  computePermissions,
  hasPermission,
  canManageRole,
  getHighestRolePosition,
} from './permissions';
import { Permissions } from '@commune/types';

describe('Permission Utilities', () => {
  describe('computePermissions', () => {
    it('should combine permissions with bitwise OR', () => {
      const permissions = [
        Permissions.VIEW_CHANNELS,
        Permissions.SEND_MESSAGES,
        Permissions.CONNECT,
      ];

      const result = computePermissions(permissions);

      expect(result).toBe(
        Permissions.VIEW_CHANNELS |
        Permissions.SEND_MESSAGES |
        Permissions.CONNECT
      );
    });

    it('should return 0n for empty roles array', () => {
      const result = computePermissions([]);
      expect(result).toBe(0n);
    });

    it('should handle overlapping permissions', () => {
      const permissions = [
        Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
        Permissions.SEND_MESSAGES | Permissions.CONNECT,
      ];

      const result = computePermissions(permissions);

      expect(result).toBe(
        Permissions.VIEW_CHANNELS |
        Permissions.SEND_MESSAGES |
        Permissions.CONNECT
      );
    });
  });

  describe('hasPermission', () => {
    it('should return true when user has exact permission', () => {
      const userPerms = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

      expect(hasPermission(userPerms, Permissions.VIEW_CHANNELS)).toBe(true);
      expect(hasPermission(userPerms, Permissions.SEND_MESSAGES)).toBe(true);
    });

    it('should return false when user lacks permission', () => {
      const userPerms = Permissions.VIEW_CHANNELS;

      expect(hasPermission(userPerms, Permissions.SEND_MESSAGES)).toBe(false);
      expect(hasPermission(userPerms, Permissions.ADMINISTRATOR)).toBe(false);
    });

    it('should always return true for ADMINISTRATOR', () => {
      const userPerms = Permissions.ADMINISTRATOR;

      // ADMINISTRATOR bypasses all permission checks
      expect(hasPermission(userPerms, Permissions.VIEW_CHANNELS)).toBe(true);
      expect(hasPermission(userPerms, Permissions.MANAGE_SERVER)).toBe(true);
      expect(hasPermission(userPerms, Permissions.BAN_MEMBERS)).toBe(true);
    });

    it('should check multiple permissions correctly', () => {
      const userPerms = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;
      const required = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

      expect(hasPermission(userPerms, required)).toBe(true);
    });

    it('should fail when missing one of multiple required permissions', () => {
      const userPerms = Permissions.VIEW_CHANNELS;
      const required = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

      expect(hasPermission(userPerms, required)).toBe(false);
    });
  });

  describe('canManageRole', () => {
    it('should allow managing lower-positioned roles', () => {
      expect(canManageRole(10, 5)).toBe(true);
      expect(canManageRole(100, 1)).toBe(true);
    });

    it('should deny managing equal-positioned roles', () => {
      expect(canManageRole(10, 10)).toBe(false);
      expect(canManageRole(5, 5)).toBe(false);
    });

    it('should deny managing higher-positioned roles', () => {
      expect(canManageRole(5, 10)).toBe(false);
      expect(canManageRole(1, 100)).toBe(false);
    });
  });

  describe('getHighestRolePosition', () => {
    it('should return highest position from roles', () => {
      const roles = [
        { position: 5 },
        { position: 15 },
        { position: 10 },
      ];

      expect(getHighestRolePosition(roles)).toBe(15);
    });

    it('should return 0 for empty array', () => {
      expect(getHighestRolePosition([])).toBe(0);
    });

    it('should handle single role', () => {
      expect(getHighestRolePosition([{ position: 7 }])).toBe(7);
    });
  });
});
