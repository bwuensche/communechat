// Permission utilities tests (F005, F047)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Permissions } from "@commune/types";

// Mock @commune/db for DB-backed permission functions
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    query: {
      globalAdmins: { findFirst: vi.fn() },
      members: { findFirst: vi.fn() },
      memberServerPermissions: { findFirst: vi.fn() },
      memberChannelPermissions: { findFirst: vi.fn() },
      channelPermissionOverrides: { findFirst: vi.fn() },
      channels: { findFirst: vi.fn() },
      roles: { findFirst: vi.fn() },
    },
  },
  members: { serverId: "serverId", userId: "userId" },
  memberRoles: { userId: "userId", serverId: "serverId", roleId: "roleId" },
  memberServerPermissions: {
    userId: "userId",
    serverId: "serverId",
    permissions: "permissions",
  },
  memberChannelPermissions: {
    userId: "userId",
    serverId: "serverId",
    channelId: "channelId",
    permissions: "permissions",
  },
  roles: {
    id: "id",
    serverId: "serverId",
    position: "position",
    isDefault: "isDefault",
  },
  channelPermissionOverrides: {
    channelId: "channelId",
    roleId: "roleId",
  },
  channels: { id: "id", serverId: "serverId", type: "type" },
  globalAdmins: { userId: "userId", revokedAt: "revokedAt" },
}));

// Mock drizzle-orm operators (used by permissions.ts imports)
vi.mock("drizzle-orm", () => ({
  eq: vi.fn((a, b) => ({ type: "eq", a, b })),
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  desc: vi.fn((col: unknown) => ({ type: "desc", col })),
  inArray: vi.fn((col: unknown, vals: unknown) => ({
    type: "inArray",
    col,
    vals,
  })),
  isNull: vi.fn((col: unknown) => ({ type: "isNull", col })),
}));

import { db } from "@commune/db";
import {
  computePermissions,
  hasPermission,
  canManageRole,
  getHighestRolePosition,
  getUserServerPermissions,
  getChannelPermissions,
} from "./permissions";

describe("Permission Utilities", () => {
  describe("computePermissions", () => {
    it("should combine permissions with bitwise OR", () => {
      const permissions = [
        Permissions.VIEW_CHANNELS,
        Permissions.SEND_MESSAGES,
        Permissions.CONNECT,
      ];

      const result = computePermissions(permissions);

      expect(result).toBe(
        Permissions.VIEW_CHANNELS |
          Permissions.SEND_MESSAGES |
          Permissions.CONNECT,
      );
    });

    it("should return 0n for empty roles array", () => {
      const result = computePermissions([]);
      expect(result).toBe(0n);
    });

    it("should handle overlapping permissions", () => {
      const permissions = [
        Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
        Permissions.SEND_MESSAGES | Permissions.CONNECT,
      ];

      const result = computePermissions(permissions);

      expect(result).toBe(
        Permissions.VIEW_CHANNELS |
          Permissions.SEND_MESSAGES |
          Permissions.CONNECT,
      );
    });
  });

  describe("hasPermission", () => {
    it("should return true when user has exact permission", () => {
      const userPerms = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

      expect(hasPermission(userPerms, Permissions.VIEW_CHANNELS)).toBe(true);
      expect(hasPermission(userPerms, Permissions.SEND_MESSAGES)).toBe(true);
    });

    it("should return false when user lacks permission", () => {
      const userPerms = Permissions.VIEW_CHANNELS;

      expect(hasPermission(userPerms, Permissions.SEND_MESSAGES)).toBe(false);
      expect(hasPermission(userPerms, Permissions.ADMINISTRATOR)).toBe(false);
    });

    it("should always return true for ADMINISTRATOR", () => {
      const userPerms = Permissions.ADMINISTRATOR;

      // ADMINISTRATOR bypasses all permission checks
      expect(hasPermission(userPerms, Permissions.VIEW_CHANNELS)).toBe(true);
      expect(hasPermission(userPerms, Permissions.MANAGE_SERVER)).toBe(true);
      expect(hasPermission(userPerms, Permissions.BAN_MEMBERS)).toBe(true);
    });

    it("should check multiple permissions correctly", () => {
      const userPerms = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;
      const required = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

      expect(hasPermission(userPerms, required)).toBe(true);
    });

    it("should fail when missing one of multiple required permissions", () => {
      const userPerms = Permissions.VIEW_CHANNELS;
      const required = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

      expect(hasPermission(userPerms, required)).toBe(false);
    });
  });

  describe("canManageRole", () => {
    it("should allow managing lower-positioned roles", () => {
      expect(canManageRole(10, 5)).toBe(true);
      expect(canManageRole(100, 1)).toBe(true);
    });

    it("should deny managing equal-positioned roles", () => {
      expect(canManageRole(10, 10)).toBe(false);
      expect(canManageRole(5, 5)).toBe(false);
    });

    it("should deny managing higher-positioned roles", () => {
      expect(canManageRole(5, 10)).toBe(false);
      expect(canManageRole(1, 100)).toBe(false);
    });
  });

  describe("getHighestRolePosition", () => {
    it("should return highest position from roles", () => {
      const roles = [{ position: 5 }, { position: 15 }, { position: 10 }];

      expect(getHighestRolePosition(roles)).toBe(15);
    });

    it("should return 0 for empty array", () => {
      expect(getHighestRolePosition([])).toBe(0);
    });

    it("should handle single role", () => {
      expect(getHighestRolePosition([{ position: 7 }])).toBe(7);
    });
  });
});

// ---- DB-backed permission function tests (F047) ----

/** Helper to set up the db.select() fluent mock chain for getMemberRoleContext */
function mockSelectChain(result: unknown[]) {
  const chain = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockResolvedValue(result),
  };
  (db.select as ReturnType<typeof vi.fn>).mockReturnValue(chain);
  return chain;
}

describe("getUserServerPermissions (F047)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return NOT_MEMBER when user is not a member", async () => {
    // Not a global admin
    (
      db.query.globalAdmins.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    // No membership
    (db.query.members.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      null,
    );

    const result = await getUserServerPermissions("user-1", "server-1");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("NOT_MEMBER");
    }
  });

  it("should return PERMISSION_DENIED when projection is missing (fail-closed)", async () => {
    // Not a global admin
    (
      db.query.globalAdmins.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    // Is a member
    (db.query.members.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      userId: "user-1",
      serverId: "server-1",
    });
    // No projection row
    (
      db.query.memberServerPermissions.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);

    const result = await getUserServerPermissions("user-1", "server-1");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERMISSION_DENIED");
      expect(result.error.message).toContain("projection");
    }
  });

  it("should return correct permissions with role context from projection", async () => {
    const projectedPermissions =
      Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

    // Not a global admin
    (
      db.query.globalAdmins.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    // Is a member
    (db.query.members.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      userId: "user-1",
      serverId: "server-1",
    });
    // Projection exists
    (
      db.query.memberServerPermissions.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      permissions: projectedPermissions,
    });
    // Role context: user has one assigned role
    mockSelectChain([{ roleId: "role-mod", position: 5 }]);
    // @everyone role
    (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "role-everyone",
      position: 0,
    });

    const result = await getUserServerPermissions("user-1", "server-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.isMember).toBe(true);
      expect(result.value.permissions).toBe(projectedPermissions);
      expect(result.value.roleIds).toContain("role-mod");
      expect(result.value.roleIds).toContain("role-everyone");
      expect(result.value.highestPosition).toBe(5);
    }
  });

  it("should use @everyone position when user has no assigned roles", async () => {
    const projectedPermissions = Permissions.VIEW_CHANNELS;

    (
      db.query.globalAdmins.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    (db.query.members.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      userId: "user-1",
      serverId: "server-1",
    });
    (
      db.query.memberServerPermissions.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      permissions: projectedPermissions,
    });
    // No assigned roles
    mockSelectChain([]);
    // @everyone role at position 0
    (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "role-everyone",
      position: 0,
    });

    const result = await getUserServerPermissions("user-1", "server-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.roleIds).toEqual(["role-everyone"]);
      expect(result.value.highestPosition).toBe(0);
    }
  });

  it("should grant ADMINISTRATOR permissions to global admin", async () => {
    // Is a global admin
    (
      db.query.globalAdmins.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      userId: "admin-1",
      revokedAt: null,
    });

    const result = await getUserServerPermissions("admin-1", "server-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.isMember).toBe(true);
      expect(result.value.permissions).toBe(Permissions.ADMINISTRATOR);
      expect(result.value.highestPosition).toBe(999999);
      expect(result.value.roleIds).toEqual([]);
    }
    // Should NOT query members or projections for global admin
    expect(db.query.members.findFirst).not.toHaveBeenCalled();
    expect(db.query.memberServerPermissions.findFirst).not.toHaveBeenCalled();
  });
});

describe("getChannelPermissions (F047)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** Helper to mock getUserServerPermissions dependencies for a normal member */
  function mockServerPermsForMember(permissions: bigint) {
    (
      db.query.globalAdmins.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    (db.query.members.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      userId: "user-1",
      serverId: "server-1",
    });
    (
      db.query.memberServerPermissions.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      permissions,
    });
    mockSelectChain([]);
    (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "role-everyone",
      position: 0,
    });
  }

  it("should return error when channel is not found", async () => {
    (db.query.channels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      null,
    );

    const result = await getChannelPermissions("user-1", "channel-missing");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERMISSION_DENIED");
      expect(result.error.message).toContain("Channel not found");
    }
  });

  it("should bypass channel checks for ADMINISTRATOR", async () => {
    (db.query.channels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      {
        id: "channel-1",
        serverId: "server-1",
      },
    );
    mockServerPermsForMember(Permissions.ADMINISTRATOR);

    const result = await getChannelPermissions("user-1", "channel-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value & Permissions.ADMINISTRATOR).toBeTruthy();
    }
    // Should NOT query channel projections or overrides
    expect(db.query.memberChannelPermissions.findFirst).not.toHaveBeenCalled();
    expect(
      db.query.channelPermissionOverrides.findFirst,
    ).not.toHaveBeenCalled();
  });

  it("should return channel projection when it exists", async () => {
    const channelPerms = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

    (db.query.channels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      {
        id: "channel-1",
        serverId: "server-1",
      },
    );
    mockServerPermsForMember(
      Permissions.VIEW_CHANNELS |
        Permissions.SEND_MESSAGES |
        Permissions.ATTACH_FILES,
    );

    // Channel projection exists with different (restricted) permissions
    (
      db.query.memberChannelPermissions.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      permissions: channelPerms,
    });

    const result = await getChannelPermissions("user-1", "channel-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(channelPerms);
    }
  });

  it("should fall back to server permissions when channel has no overrides", async () => {
    const serverPerms = Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES;

    (db.query.channels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      {
        id: "channel-1",
        serverId: "server-1",
      },
    );
    mockServerPermsForMember(serverPerms);

    // No channel projection
    (
      db.query.memberChannelPermissions.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    // No overrides on this channel
    (
      db.query.channelPermissionOverrides.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);

    const result = await getChannelPermissions("user-1", "channel-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(serverPerms);
    }
  });

  it("should return PERMISSION_DENIED when overrides exist but projection is missing (fail-closed)", async () => {
    (db.query.channels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      {
        id: "channel-1",
        serverId: "server-1",
      },
    );
    mockServerPermsForMember(
      Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
    );

    // No channel projection
    (
      db.query.memberChannelPermissions.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    // But overrides DO exist for this channel
    (
      db.query.channelPermissionOverrides.findFirst as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      roleId: "role-1",
    });

    const result = await getChannelPermissions("user-1", "channel-1");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERMISSION_DENIED");
      expect(result.error.message).toContain("projection");
    }
  });
});
