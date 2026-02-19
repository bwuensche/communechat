// Permission utilities tests

import { describe, it, expect } from "vitest";
import {
  computePermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  getHighestRolePosition,
  canManageRole,
} from "./utils";

// Use actual permission values from @commune/types
import { Permissions } from "@commune/types";
const ADMINISTRATOR = Permissions.ADMINISTRATOR;
const SEND_MESSAGES = Permissions.SEND_MESSAGES;
const MANAGE_CHANNELS = Permissions.MANAGE_CHANNELS;

describe("Permission Utilities", () => {
  describe("computePermissions", () => {
    it("should combine permissions with bitwise OR", () => {
      const result = computePermissions([1n, 2n, 4n]);
      expect(result).toBe(7n);
    });

    it("should return 0n for empty array", () => {
      const result = computePermissions([]);
      expect(result).toBe(0n);
    });

    it("should handle duplicate permissions", () => {
      const result = computePermissions([1n, 1n, 2n]);
      expect(result).toBe(3n);
    });
  });

  describe("hasPermission", () => {
    it("should return true when permission is present", () => {
      const userPerms = SEND_MESSAGES | MANAGE_CHANNELS;
      expect(hasPermission(userPerms, SEND_MESSAGES)).toBe(true);
    });

    it("should return false when permission is absent", () => {
      const userPerms = SEND_MESSAGES;
      expect(hasPermission(userPerms, MANAGE_CHANNELS)).toBe(false);
    });

    it("should return true for any permission when ADMINISTRATOR is present", () => {
      const userPerms = ADMINISTRATOR;
      expect(hasPermission(userPerms, SEND_MESSAGES)).toBe(true);
      expect(hasPermission(userPerms, MANAGE_CHANNELS)).toBe(true);
    });
  });

  describe("hasAnyPermission", () => {
    it("should return true when any permission is present", () => {
      const userPerms = SEND_MESSAGES;
      expect(hasAnyPermission(userPerms, SEND_MESSAGES, MANAGE_CHANNELS)).toBe(
        true,
      );
    });

    it("should return false when no permissions are present", () => {
      const userPerms = 0n;
      expect(hasAnyPermission(userPerms, SEND_MESSAGES, MANAGE_CHANNELS)).toBe(
        false,
      );
    });

    it("should bypass check with ADMINISTRATOR", () => {
      const userPerms = ADMINISTRATOR;
      expect(hasAnyPermission(userPerms, SEND_MESSAGES, MANAGE_CHANNELS)).toBe(
        true,
      );
    });
  });

  describe("hasAllPermissions", () => {
    it("should return true when all permissions are present", () => {
      const userPerms = SEND_MESSAGES | MANAGE_CHANNELS;
      expect(hasAllPermissions(userPerms, SEND_MESSAGES, MANAGE_CHANNELS)).toBe(
        true,
      );
    });

    it("should return false when not all permissions are present", () => {
      const userPerms = SEND_MESSAGES;
      expect(hasAllPermissions(userPerms, SEND_MESSAGES, MANAGE_CHANNELS)).toBe(
        false,
      );
    });

    it("should bypass check with ADMINISTRATOR", () => {
      const userPerms = ADMINISTRATOR;
      expect(hasAllPermissions(userPerms, SEND_MESSAGES, MANAGE_CHANNELS)).toBe(
        true,
      );
    });
  });

  describe("getHighestRolePosition", () => {
    it("should return highest position from roles", () => {
      const roles = [{ position: 1 }, { position: 5 }, { position: 3 }];
      expect(getHighestRolePosition(roles)).toBe(5);
    });

    it("should return 0 for empty array", () => {
      expect(getHighestRolePosition([])).toBe(0);
    });
  });

  describe("canManageRole", () => {
    it("should return true when actor has higher position", () => {
      expect(canManageRole(5, 3)).toBe(true);
    });

    it("should return false when actor has lower position", () => {
      expect(canManageRole(3, 5)).toBe(false);
    });

    it("should return false when positions are equal", () => {
      expect(canManageRole(5, 5)).toBe(false);
    });
  });
});
