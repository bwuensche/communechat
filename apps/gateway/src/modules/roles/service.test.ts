// Role service tests (F005)
// Note: Complex permission check tests require full database mocking
// These tests focus on input validation and basic error cases

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
    query: {
      members: {
        findFirst: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
    },
  },
  roles: {
    id: "id",
    serverId: "serverId",
    name: "name",
    color: "color",
    permissions: "permissions",
    position: "position",
    isDefault: "isDefault",
    createdAt: "createdAt",
  },
  members: {
    serverId: "serverId",
    userId: "userId",
  },
  memberRoles: {
    userId: "userId",
    serverId: "serverId",
    roleId: "roleId",
  },
}));

// Mock pubsub
vi.mock("../../platform/pubsub", () => ({
  publishRoleEvent: vi.fn(),
}));

// Import after mocking
import * as roleService from "./service";

describe("Role Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getServerRoles", () => {
    it("should deny access for non-members", async () => {
      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await roleService.getServerRoles("server1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });
  });

  describe("getRole", () => {
    it("should return error for non-existent role", async () => {
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        null,
      );

      const result = await roleService.getRole("nonexistent", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("ROLE_NOT_FOUND");
      }
    });
  });

  describe("deleteRole", () => {
    it("should deny deleting @everyone role", async () => {
      const everyoneRole = {
        id: "everyone-role",
        serverId: "server1",
        name: "@everyone",
        color: null,
        permissions: 0n,
        position: 0,
        isDefault: true,
        createdAt: new Date(),
      };

      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        everyoneRole,
      );

      const result = await roleService.deleteRole("everyone-role", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CANNOT_DELETE_DEFAULT");
      }
    });

    it("should return error for non-existent role", async () => {
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        null,
      );

      const result = await roleService.deleteRole("nonexistent", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("ROLE_NOT_FOUND");
      }
    });
  });
});
