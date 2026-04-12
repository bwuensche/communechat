// Channel override service tests (F005)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          where: vi.fn(),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(),
    })),
    query: {
      channels: {
        findFirst: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
      },
      channelPermissionOverrides: {
        findFirst: vi.fn(),
      },
    },
  },
  channels: {
    id: "id",
    serverId: "serverId",
  },
  roles: {
    id: "id",
    serverId: "serverId",
    name: "name",
    color: "color",
    position: "position",
  },
  channelPermissionOverrides: {
    channelId: "channelId",
    roleId: "roleId",
    allow: "allow",
    deny: "deny",
  },
  eq: vi.fn((a, b) => ({ type: "eq", a, b })),
  and: vi.fn((...args) => ({ type: "and", args })),
}));

// Mock pubsub
vi.mock("../../platform/pubsub", () => ({
  publishChannelEvent: vi.fn(),
}));

// Mock permissions
vi.mock("../../platform/permissions", () => ({
  checkManageChannelsPermission: vi.fn(),
  hasPermission: vi.fn(),
}));

vi.mock("../admin/audit-service", () => ({
  createAuditLog: vi.fn().mockResolvedValue(undefined),
}));

// Mock permission projections (recompute is now fire-through, not swallowed)
vi.mock("../../platform/permissions-projection", () => ({
  recomputePermissionProjectionsForChannel: vi
    .fn()
    .mockResolvedValue(undefined),
}));

// Import after mocking
import * as channelOverrideService from "./override-service";
import { checkManageChannelsPermission } from "../../platform/permissions";
import { publishChannelEvent } from "../../platform/pubsub";

describe("Channel Override Service", () => {
  const mockChannel = {
    id: "channel-1",
    serverId: "server-1",
    name: "general",
    categoryId: "category-1",
    type: "text",
    topic: null,
    position: 0,
    createdAt: new Date(),
  };

  const mockRole = {
    id: "role-1",
    serverId: "server-1",
    name: "Moderators",
    color: "#ff0000",
    permissions: 0n,
    position: 1,
    isDefault: false,
    createdAt: new Date(),
  };

  const mockOverride = {
    channelId: "channel-1",
    roleId: "role-1",
    allow: 16n, // SEND_MESSAGES
    deny: 256n, // MENTION_EVERYONE
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getChannelOverrides", () => {
    it("should return CHANNEL_NOT_FOUND when channel does not exist", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await channelOverrideService.getChannelOverrides(
        "nonexistent",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
        expect(result.error.message).toBe("Channel not found");
      }
    });

    it("should return PERMISSION_DENIED when user lacks MANAGE_CHANNELS", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Missing MANAGE_CHANNELS permission",
        },
      });

      const result = await channelOverrideService.getChannelOverrides(
        "channel-1",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
      expect(checkManageChannelsPermission).toHaveBeenCalledWith(
        "user-1",
        "server-1",
      );
    });

    it("should return NOT_MEMBER when user is not a server member", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "User is not a member of this server",
        },
      });

      const result = await channelOverrideService.getChannelOverrides(
        "channel-1",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return empty array when no overrides exist", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });

      // Mock the chained query to return empty array
      const mockWhere = vi.fn().mockResolvedValue([]);
      const mockInnerJoin = vi.fn(() => ({ where: mockWhere }));
      const mockFrom = vi.fn(() => ({ innerJoin: mockInnerJoin }));
      (db.select as ReturnType<typeof vi.fn>).mockReturnValue({
        from: mockFrom,
      });

      const result = await channelOverrideService.getChannelOverrides(
        "channel-1",
        "user-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it("should return overrides with role info when they exist", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });

      const dbOverrides = [
        {
          channelId: "channel-1",
          roleId: "role-1",
          allow: 16n,
          deny: 256n,
          role: {
            id: "role-1",
            name: "Moderators",
            color: "#ff0000",
            position: 1,
          },
        },
      ];

      const mockWhere = vi.fn().mockResolvedValue(dbOverrides);
      const mockInnerJoin = vi.fn(() => ({ where: mockWhere }));
      const mockFrom = vi.fn(() => ({ innerJoin: mockInnerJoin }));
      (db.select as ReturnType<typeof vi.fn>).mockReturnValue({
        from: mockFrom,
      });

      const result = await channelOverrideService.getChannelOverrides(
        "channel-1",
        "user-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(1);
        expect(result.value[0]).toEqual({
          channelId: "channel-1",
          roleId: "role-1",
          allow: "16", // bigint serialized as string
          deny: "256",
          role: {
            id: "role-1",
            name: "Moderators",
            color: "#ff0000",
            position: 1,
          },
        });
      }
    });
  });

  describe("setChannelOverride", () => {
    it("should return CHANNEL_NOT_FOUND when channel does not exist", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await channelOverrideService.setChannelOverride(
        "nonexistent",
        "role-1",
        16n,
        256n,
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED when user lacks MANAGE_CHANNELS", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Missing MANAGE_CHANNELS permission",
        },
      });

      const result = await channelOverrideService.setChannelOverride(
        "channel-1",
        "role-1",
        16n,
        256n,
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return ROLE_NOT_FOUND when role does not exist", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        null,
      );

      const result = await channelOverrideService.setChannelOverride(
        "channel-1",
        "nonexistent-role",
        16n,
        256n,
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("ROLE_NOT_FOUND");
        expect(result.error.message).toBe(
          "Role not found or does not belong to this server",
        );
      }
    });

    it("should return ROLE_NOT_FOUND when role belongs to different server", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      // Role query returns null because the AND condition (role.serverId = channel.serverId) fails
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        null,
      );

      const result = await channelOverrideService.setChannelOverride(
        "channel-1",
        "role-from-other-server",
        16n,
        256n,
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("ROLE_NOT_FOUND");
      }
    });

    it("should create new override when none exists", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        mockRole,
      );
      (
        db.query.channelPermissionOverrides.findFirst as ReturnType<
          typeof vi.fn
        >
      ).mockResolvedValue(null);

      const mockValues = vi.fn().mockResolvedValue(undefined);
      (db.insert as ReturnType<typeof vi.fn>).mockReturnValue({
        values: mockValues,
      });

      const result = await channelOverrideService.setChannelOverride(
        "channel-1",
        "role-1",
        16n,
        256n,
        "user-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.channelId).toBe("channel-1");
        expect(result.value.roleId).toBe("role-1");
        expect(result.value.allow).toBe("16");
        expect(result.value.deny).toBe("256");
        expect(result.value.role.name).toBe("Moderators");
      }
      expect(db.insert).toHaveBeenCalled();
      expect(publishChannelEvent).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          type: "channel:override_updated",
          channelId: "channel-1",
          roleId: "role-1",
        }),
      );
    });

    it("should update existing override when one exists", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        mockRole,
      );
      (
        db.query.channelPermissionOverrides.findFirst as ReturnType<
          typeof vi.fn
        >
      ).mockResolvedValue(mockOverride);

      const mockWhere = vi.fn().mockResolvedValue(undefined);
      const mockSet = vi.fn(() => ({ where: mockWhere }));
      (db.update as ReturnType<typeof vi.fn>).mockReturnValue({ set: mockSet });

      const result = await channelOverrideService.setChannelOverride(
        "channel-1",
        "role-1",
        32n, // Updated allow
        512n, // Updated deny
        "user-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.allow).toBe("32");
        expect(result.value.deny).toBe("512");
      }
      expect(db.update).toHaveBeenCalled();
      expect(publishChannelEvent).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          type: "channel:override_updated",
        }),
      );
    });

    it("should publish channel:override_updated event on success", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      (db.query.roles.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
        mockRole,
      );
      (
        db.query.channelPermissionOverrides.findFirst as ReturnType<
          typeof vi.fn
        >
      ).mockResolvedValue(null);

      const mockValues = vi.fn().mockResolvedValue(undefined);
      (db.insert as ReturnType<typeof vi.fn>).mockReturnValue({
        values: mockValues,
      });

      await channelOverrideService.setChannelOverride(
        "channel-1",
        "role-1",
        16n,
        256n,
        "user-1",
      );

      expect(publishChannelEvent).toHaveBeenCalledWith("server-1", {
        type: "channel:override_updated",
        channelId: "channel-1",
        roleId: "role-1",
        override: expect.objectContaining({
          channelId: "channel-1",
          roleId: "role-1",
        }),
      });
    });
  });

  describe("deleteChannelOverride", () => {
    it("should return CHANNEL_NOT_FOUND when channel does not exist", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await channelOverrideService.deleteChannelOverride(
        "nonexistent",
        "role-1",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return PERMISSION_DENIED when user lacks MANAGE_CHANNELS", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Missing MANAGE_CHANNELS permission",
        },
      });

      const result = await channelOverrideService.deleteChannelOverride(
        "channel-1",
        "role-1",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return OVERRIDE_NOT_FOUND when override does not exist", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      (
        db.query.channelPermissionOverrides.findFirst as ReturnType<
          typeof vi.fn
        >
      ).mockResolvedValue(null);

      const result = await channelOverrideService.deleteChannelOverride(
        "channel-1",
        "role-1",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("OVERRIDE_NOT_FOUND");
        expect(result.error.message).toBe("Permission override not found");
      }
    });

    it("should successfully delete existing override", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      (
        db.query.channelPermissionOverrides.findFirst as ReturnType<
          typeof vi.fn
        >
      ).mockResolvedValue(mockOverride);

      const mockWhere = vi.fn().mockResolvedValue(undefined);
      (db.delete as ReturnType<typeof vi.fn>).mockReturnValue({
        where: mockWhere,
      });

      const result = await channelOverrideService.deleteChannelOverride(
        "channel-1",
        "role-1",
        "user-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe(true);
      }
      expect(db.delete).toHaveBeenCalled();
    });

    it("should publish channel:override_deleted event on success", async () => {
      (
        db.query.channels.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(mockChannel);
      (
        checkManageChannelsPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: { permissions: 2n, roleIds: ["role-1"], highestPosition: 1 },
      });
      (
        db.query.channelPermissionOverrides.findFirst as ReturnType<
          typeof vi.fn
        >
      ).mockResolvedValue(mockOverride);

      const mockWhere = vi.fn().mockResolvedValue(undefined);
      (db.delete as ReturnType<typeof vi.fn>).mockReturnValue({
        where: mockWhere,
      });

      await channelOverrideService.deleteChannelOverride(
        "channel-1",
        "role-1",
        "user-1",
      );

      expect(publishChannelEvent).toHaveBeenCalledWith("server-1", {
        type: "channel:override_deleted",
        channelId: "channel-1",
        roleId: "role-1",
      });
    });
  });
});
