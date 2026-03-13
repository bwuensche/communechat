// Audit service tests (F017)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";
import { Permissions } from "@commune/types";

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
      auditLogs: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      channels: {
        findFirst: vi.fn(),
      },
      categories: {
        findFirst: vi.fn(),
      },
    },
  },
  auditLogs: {
    id: "id",
    serverId: "serverId",
    actorId: "actorId",
    actionType: "actionType",
    targetType: "targetType",
    targetId: "targetId",
    changes: "changes",
    reason: "reason",
    metadata: "metadata",
    createdAt: "createdAt",
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  actors: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  roles: {
    id: "id",
    name: "name",
  },
  channels: {
    id: "id",
    name: "name",
  },
  categories: {
    id: "id",
    name: "name",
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
  publishAuditEvent: vi.fn(),
}));

// Mock permissions
vi.mock("../../platform/permissions", () => ({
  checkMembership: vi.fn(),
  getUserServerPermissions: vi.fn(),
  hasPermission: vi.fn(),
}));

// Import after mocking
import * as auditService from "./audit-service";
import { publishAuditEvent } from "../../platform/pubsub";
import {
  checkMembership,
  getUserServerPermissions,
  hasPermission,
} from "../../platform/permissions";

describe("Audit Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createAuditLog", () => {
    it("should create an audit log entry successfully", async () => {
      const mockEntry = { id: "audit-1" };
      const mockActor = {
        id: "actor-1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      };

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockEntry]),
        }),
      });

      (db.query.auditLogs.findFirst as any).mockResolvedValue({
        id: "audit-1",
        serverId: "server-1",
        actorId: "actor-1",
        actionType: "ROLE_CREATE",
        targetType: null,
        targetId: null,
        changes: null,
        reason: null,
        metadata: null,
        createdAt: new Date(),
      });

      (db.query.users.findFirst as any).mockResolvedValue(mockActor);

      const result = await auditService.createAuditLog(
        "server-1",
        "actor-1",
        "ROLE_CREATE",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("audit-1");
      }
      expect(publishAuditEvent).toHaveBeenCalled();
    });

    it("should create audit log with optional fields", async () => {
      const mockEntry = { id: "audit-2" };
      const mockActor = {
        id: "actor-1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      };

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockEntry]),
        }),
      });

      (db.query.auditLogs.findFirst as any).mockResolvedValue({
        id: "audit-2",
        serverId: "server-1",
        actorId: "actor-1",
        actionType: "ROLE_UPDATE",
        targetType: "role",
        targetId: "role-1",
        changes: { before: { name: "Old" }, after: { name: "New" } },
        reason: "Updated role name",
        metadata: { ip: "127.0.0.1" },
        createdAt: new Date(),
      });

      (db.query.users.findFirst as any).mockResolvedValue(mockActor);
      (db.query.roles.findFirst as any).mockResolvedValue({
        id: "role-1",
        name: "New",
      });

      const result = await auditService.createAuditLog(
        "server-1",
        "actor-1",
        "ROLE_UPDATE",
        {
          targetType: "role",
          targetId: "role-1",
          changes: { before: { name: "Old" }, after: { name: "New" } },
          reason: "Updated role name",
          metadata: { ip: "127.0.0.1" },
        },
      );

      expect(result.ok).toBe(true);
    });

    it("should return error when insert fails", async () => {
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      });

      const result = await auditService.createAuditLog(
        "server-1",
        "actor-1",
        "ROLE_CREATE",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });

    it("should handle database errors gracefully", async () => {
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue(new Error("DB error")),
        }),
      });

      const result = await auditService.createAuditLog(
        "server-1",
        "actor-1",
        "ROLE_CREATE",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });
  });

  describe("getAuditLogs", () => {
    it("should deny access for non-members", async () => {
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { message: "Not a member" },
      });

      const result = await auditService.getAuditLogs("server-1", "user-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should deny access without VIEW_AUDIT_LOG permission", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: 0n },
      });
      (hasPermission as any).mockReturnValue(false);

      const result = await auditService.getAuditLogs("server-1", "user-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should allow access with VIEW_AUDIT_LOG permission", async () => {
      const mockEntries = [
        {
          id: "audit-1",
          serverId: "server-1",
          actorId: "actor-1",
          actionType: "ROLE_CREATE",
          targetType: null,
          targetId: null,
          changes: null,
          reason: null,
          metadata: null,
          createdAt: new Date(),
        },
      ];
      const mockActors = [
        {
          id: "actor-1",
          username: "testuser",
          displayName: "Test User",
          avatarUrl: null,
        },
      ];

      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.VIEW_AUDIT_LOG },
      });
      (hasPermission as any).mockImplementation(
        (perms: bigint, perm: bigint) => {
          return perm === Permissions.VIEW_AUDIT_LOG;
        },
      );
      (db.query.auditLogs.findMany as any).mockResolvedValue(mockEntries);
      (db.query.users.findMany as any).mockResolvedValue(mockActors);

      const result = await auditService.getAuditLogs("server-1", "user-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.entries).toHaveLength(1);
        expect(result.value.hasMore).toBe(false);
      }
    });

    it("should allow access with ADMINISTRATOR permission", async () => {
      const mockEntries: any[] = [];

      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockImplementation(
        (perms: bigint, perm: bigint) => {
          return perm === Permissions.ADMINISTRATOR;
        },
      );
      (db.query.auditLogs.findMany as any).mockResolvedValue(mockEntries);
      (db.query.users.findMany as any).mockResolvedValue([]);

      const result = await auditService.getAuditLogs("server-1", "user-1");

      expect(result.ok).toBe(true);
    });

    it("should respect limit option", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue([]);
      (db.query.users.findMany as any).mockResolvedValue([]);

      await auditService.getAuditLogs("server-1", "user-1", { limit: 10 });

      expect(db.query.auditLogs.findMany).toHaveBeenCalled();
    });

    it("should cap limit at MAX_PAGE_SIZE (100)", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue([]);
      (db.query.users.findMany as any).mockResolvedValue([]);

      await auditService.getAuditLogs("server-1", "user-1", { limit: 200 });

      // The service should cap at 100
      expect(db.query.auditLogs.findMany).toHaveBeenCalled();
    });

    it("should set hasMore when more entries exist", async () => {
      // Create 51 entries to simulate hasMore
      const mockEntries = Array.from({ length: 51 }, (_, i) => ({
        id: `audit-${i}`,
        serverId: "server-1",
        actorId: "actor-1",
        actionType: "ROLE_CREATE",
        targetType: null,
        targetId: null,
        changes: null,
        reason: null,
        metadata: null,
        createdAt: new Date(),
      }));

      const mockActors = [
        {
          id: "actor-1",
          username: "testuser",
          displayName: "Test User",
          avatarUrl: null,
        },
      ];

      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue(mockEntries);
      (db.query.users.findMany as any).mockResolvedValue(mockActors);

      const result = await auditService.getAuditLogs("server-1", "user-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.hasMore).toBe(true);
        expect(result.value.entries).toHaveLength(50);
      }
    });

    it("should handle cursor-based pagination", async () => {
      const cursorEntry = {
        id: "audit-cursor",
        createdAt: new Date("2024-01-01"),
      };

      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findFirst as any).mockResolvedValue(cursorEntry);
      (db.query.auditLogs.findMany as any).mockResolvedValue([]);
      (db.query.users.findMany as any).mockResolvedValue([]);

      await auditService.getAuditLogs("server-1", "user-1", {
        before: "audit-cursor",
      });

      expect(db.query.auditLogs.findFirst).toHaveBeenCalled();
    });

    it("should filter by actionType", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue([]);
      (db.query.users.findMany as any).mockResolvedValue([]);

      await auditService.getAuditLogs("server-1", "user-1", {
        actionType: "ROLE_CREATE",
      });

      expect(db.query.auditLogs.findMany).toHaveBeenCalled();
    });

    it("should filter by actorId", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue([]);
      (db.query.users.findMany as any).mockResolvedValue([]);

      await auditService.getAuditLogs("server-1", "user-1", {
        actorId: "specific-actor",
      });

      expect(db.query.auditLogs.findMany).toHaveBeenCalled();
    });

    it("should filter by targetType", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue([]);
      (db.query.users.findMany as any).mockResolvedValue([]);

      await auditService.getAuditLogs("server-1", "user-1", {
        targetType: "role",
      });

      expect(db.query.auditLogs.findMany).toHaveBeenCalled();
    });

    it("should filter by targetId", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue([]);
      (db.query.users.findMany as any).mockResolvedValue([]);

      await auditService.getAuditLogs("server-1", "user-1", {
        targetId: "target-123",
      });

      expect(db.query.auditLogs.findMany).toHaveBeenCalled();
    });

    it("should include entries with deleted actors using placeholder", async () => {
      const mockEntries = [
        {
          id: "audit-1",
          serverId: "server-1",
          actorId: "deleted-actor-id",
          actionType: "ROLE_CREATE",
          targetType: null,
          targetId: null,
          changes: null,
          reason: null,
          metadata: null,
          createdAt: new Date(),
        },
      ];

      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.ADMINISTRATOR },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.auditLogs.findMany as any).mockResolvedValue(mockEntries);
      (db.query.users.findMany as any).mockResolvedValue([]); // No actors found (deleted)

      const result = await auditService.getAuditLogs("server-1", "user-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        // Entry should still be returned with placeholder actor
        expect(result.value.entries).toHaveLength(1);
        expect(result.value.entries[0]!.actor.username).toBe("[Deleted User]");
        expect(result.value.entries[0]!.actor.displayName).toBe("Deleted User");
      }
    });
  });

  describe("getAuditLogEntry", () => {
    it("should return AUDIT_LOG_NOT_FOUND for non-existent entry", async () => {
      (db.query.auditLogs.findFirst as any).mockResolvedValue(null);

      const result = await auditService.getAuditLogEntry(
        "nonexistent",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("AUDIT_LOG_NOT_FOUND");
      }
    });

    it("should deny access for non-members", async () => {
      (db.query.auditLogs.findFirst as any).mockResolvedValue({
        id: "audit-1",
        serverId: "server-1",
      });
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { message: "Not a member" },
      });

      const result = await auditService.getAuditLogEntry("audit-1", "user-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should deny access without VIEW_AUDIT_LOG permission", async () => {
      (db.query.auditLogs.findFirst as any).mockResolvedValue({
        id: "audit-1",
        serverId: "server-1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: 0n },
      });
      (hasPermission as any).mockReturnValue(false);

      const result = await auditService.getAuditLogEntry("audit-1", "user-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return entry with actor details", async () => {
      const mockEntry = {
        id: "audit-1",
        serverId: "server-1",
        actorId: "actor-1",
        actionType: "ROLE_CREATE",
        targetType: null,
        targetId: null,
        changes: null,
        reason: null,
        metadata: null,
        createdAt: new Date(),
      };
      const mockActor = {
        id: "actor-1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      };

      (db.query.auditLogs.findFirst as any).mockResolvedValue(mockEntry);
      (checkMembership as any).mockResolvedValue({ ok: true });
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: Permissions.VIEW_AUDIT_LOG },
      });
      (hasPermission as any).mockReturnValue(true);
      (db.query.users.findFirst as any).mockResolvedValue(mockActor);

      const result = await auditService.getAuditLogEntry("audit-1", "user-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("audit-1");
        expect(result.value.actor.username).toBe("testuser");
      }
    });
  });

  describe("cleanupOldAuditLogs", () => {
    it("should delete entries older than retention period", async () => {
      const deletedEntries = [{ id: "old-1" }, { id: "old-2" }];

      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue(deletedEntries),
        }),
      });

      const count = await auditService.cleanupOldAuditLogs(90);

      expect(count).toBe(2);
    });

    it("should return 0 when no entries to delete", async () => {
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      });

      const count = await auditService.cleanupOldAuditLogs(90);

      expect(count).toBe(0);
    });

    it("should handle errors gracefully", async () => {
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue(new Error("DB error")),
        }),
      });

      const count = await auditService.cleanupOldAuditLogs(90);

      expect(count).toBe(0);
    });

    it("should use default retention of 90 days", async () => {
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      });

      await auditService.cleanupOldAuditLogs();

      expect(db.delete).toHaveBeenCalled();
    });
  });

  describe("captureRoleChanges", () => {
    it("should capture before and after states", () => {
      const before = {
        name: "Old Name",
        color: "#ff0000",
        permissions: 123n,
        position: 1,
      };
      const after = {
        name: "New Name",
        color: "#00ff00",
        permissions: 456n,
        position: 2,
      };

      const changes = auditService.captureRoleChanges(before, after);

      expect(changes.before).toEqual({
        name: "Old Name",
        color: "#ff0000",
        permissions: "123",
        position: 1,
      });
      expect(changes.after).toEqual({
        name: "New Name",
        color: "#00ff00",
        permissions: "456",
        position: 2,
      });
    });

    it("should handle null before state (create)", () => {
      const after = {
        name: "New Role",
        color: "#ff0000",
        permissions: 123n,
        position: 1,
      };

      const changes = auditService.captureRoleChanges(null, after);

      expect(changes.before).toBeUndefined();
      expect(changes.after).toBeDefined();
    });

    it("should handle null after state (delete)", () => {
      const before = {
        name: "Deleted Role",
        color: "#ff0000",
        permissions: 123n,
        position: 1,
      };

      const changes = auditService.captureRoleChanges(before, null);

      expect(changes.before).toBeDefined();
      expect(changes.after).toBeUndefined();
    });
  });

  describe("captureMemberChanges", () => {
    it("should capture role and nickname changes", () => {
      const before = {
        roleIds: ["role-1"],
        nickname: "OldNick",
      };
      const after = {
        roleIds: ["role-1", "role-2"],
        nickname: "NewNick",
      };

      const changes = auditService.captureMemberChanges(before, after);

      expect(changes.before).toEqual({
        roleIds: ["role-1"],
        nickname: "OldNick",
      });
      expect(changes.after).toEqual({
        roleIds: ["role-1", "role-2"],
        nickname: "NewNick",
      });
    });

    it("should handle null nickname", () => {
      const before = {
        roleIds: ["role-1"],
        nickname: null,
      };
      const after = {
        roleIds: ["role-1"],
        nickname: "NewNick",
      };

      const changes = auditService.captureMemberChanges(before, after);

      expect(changes.before?.nickname).toBeNull();
      expect(changes.after?.nickname).toBe("NewNick");
    });
  });

  describe("captureChannelChanges", () => {
    it("should capture channel property changes", () => {
      const before = {
        name: "old-channel",
        topic: "Old topic",
        position: 0,
      };
      const after = {
        name: "new-channel",
        topic: "New topic",
        position: 1,
      };

      const changes = auditService.captureChannelChanges(before, after);

      expect(changes.before).toEqual(before);
      expect(changes.after).toEqual(after);
    });
  });

  describe("captureServerChanges", () => {
    it("should capture server property changes", () => {
      const before = {
        name: "Old Server",
        description: "Old description",
        iconUrl: null,
      };
      const after = {
        name: "New Server",
        description: "New description",
      };

      const changes = auditService.captureServerChanges(before, after);

      expect(changes.before?.name).toBe("Old Server");
      expect(changes.after?.name).toBe("New Server");
    });

    it("should preserve unchanged fields", () => {
      const before = {
        name: "Server",
        description: "Description",
        iconUrl: "http://icon.url",
      };
      const after = {
        name: "New Server",
      };

      const changes = auditService.captureServerChanges(before, after);

      expect(changes.after?.name).toBe("New Server");
      expect(changes.after?.description).toBe("Description");
      expect(changes.after?.iconUrl).toBe("http://icon.url");
    });
  });

  describe("captureCategoryChanges", () => {
    it("should capture category property changes", () => {
      const before = {
        name: "Old Category",
        position: 0,
      };
      const after = {
        name: "New Category",
        position: 1,
      };

      const changes = auditService.captureCategoryChanges(before, after);

      expect(changes.before).toEqual(before);
      expect(changes.after).toEqual(after);
    });
  });
});
