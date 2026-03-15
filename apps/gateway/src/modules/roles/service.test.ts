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

// Mock permissions
vi.mock("../../platform/permissions", () => ({
  checkManageRolesPermission: vi.fn().mockResolvedValue({
    ok: false,
    error: { code: "NOT_MEMBER", message: "Not a member" },
  }),
  checkMembership: vi.fn().mockResolvedValue({
    ok: false,
    error: { code: "NOT_MEMBER", message: "Not a member" },
  }),
  canManageRole: vi.fn(),
  hasPermission: vi.fn().mockReturnValue(true),
}));

// Mock permissions-projection
vi.mock("../../platform/permissions-projection", () => ({
  recomputePermissionProjectionsForServer: vi.fn().mockResolvedValue(undefined),
}));

// Mock audit service
vi.mock("../admin/audit-service", () => ({
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  captureRoleChanges: vi.fn().mockReturnValue({}),
}));

// Import after mocking
import * as roleService from "./service";
import { checkManageRolesPermission } from "../../platform/permissions";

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

  describe("createRole", () => {
    it("should use db.transaction for position shift + insert atomicity", async () => {
      // Mock permission check to allow role creation
      (checkManageRolesPermission as any).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: 0xffffffffffffffffn,
          roleIds: ["role1"],
          highestPosition: 10,
        },
      });

      // Mock role count query (db.select().from().where())
      (db.select as ReturnType<typeof vi.fn>).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 5 }]),
        }),
      });

      // Mock duplicate name check — no existing role with same name
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        null,
      );

      // Mock db.transaction to execute its callback and track usage
      const mockTx = {
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: "new-role",
                serverId: "server1",
                name: "Test Role",
                color: null,
                permissions: 0n,
                position: 9,
                isDefault: false,
                createdAt: new Date(),
              },
            ]),
          }),
        }),
      };
      (db.transaction as ReturnType<typeof vi.fn>).mockImplementation(
        async (fn: any) => fn(mockTx),
      );

      const result = await roleService.createRole("server1", "user1", {
        name: "Test Role",
      });

      // Verify db.transaction was called (atomicity guarantee)
      expect(db.transaction).toHaveBeenCalledTimes(1);

      // Verify both shift (update) and insert happened within the transaction context
      expect(mockTx.update).toHaveBeenCalled();
      expect(mockTx.insert).toHaveBeenCalled();

      expect(result.ok).toBe(true);
    });
  });
});
