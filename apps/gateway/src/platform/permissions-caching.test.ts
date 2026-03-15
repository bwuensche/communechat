/**
 * Regression tests for request-scoped permission caching.
 *
 * Verifies that calling the same permission function twice within a
 * withRequestCache scope hits the database only once (the second call
 * returns the cached Promise).
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      members: { findFirst: vi.fn() },
      channels: { findFirst: vi.fn() },
      roles: { findFirst: vi.fn() },
      globalAdmins: { findFirst: vi.fn() },
      memberServerPermissions: { findFirst: vi.fn() },
      memberChannelPermissions: { findFirst: vi.fn() },
      channelPermissionOverrides: { findFirst: vi.fn() },
    },
  },
  members: { serverId: "serverId", userId: "userId" },
  memberRoles: { userId: "userId", serverId: "serverId", roleId: "roleId" },
  roles: {
    id: "id",
    serverId: "serverId",
    position: "position",
    isDefault: "isDefault",
  },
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
  channelPermissionOverrides: { channelId: "channelId", roleId: "roleId" },
  channels: { id: "id", serverId: "serverId" },
  globalAdmins: { userId: "userId", revokedAt: "revokedAt" },
}));

import { withRequestCache } from "./request-cache";
import {
  isGlobalAdmin,
  checkMembership,
  getUserServerPermissions,
  getChannelPermissions,
} from "./permissions";

describe("Permission caching regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("isGlobalAdmin", () => {
    it("queries DB once for duplicate calls within request scope", async () => {
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);

      await withRequestCache(async () => {
        const r1 = await isGlobalAdmin("user1");
        const r2 = await isGlobalAdmin("user1");
        expect(r1).toBe(false);
        expect(r2).toBe(false);
      });

      expect(db.query.globalAdmins.findFirst).toHaveBeenCalledTimes(1);
    });

    it("queries DB separately for different users", async () => {
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);

      await withRequestCache(async () => {
        await isGlobalAdmin("user1");
        await isGlobalAdmin("user2");
      });

      expect(db.query.globalAdmins.findFirst).toHaveBeenCalledTimes(2);
    });

    it("queries DB every time outside request scope", async () => {
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);

      await isGlobalAdmin("user1");
      await isGlobalAdmin("user1");

      expect(db.query.globalAdmins.findFirst).toHaveBeenCalledTimes(2);
    });
  });

  describe("checkMembership", () => {
    it("queries DB once for duplicate calls within request scope", async () => {
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });

      await withRequestCache(async () => {
        const r1 = await checkMembership("user1", "server1");
        const r2 = await checkMembership("user1", "server1");
        expect(r1.ok).toBe(true);
        expect(r2.ok).toBe(true);
      });

      expect(db.query.members.findFirst).toHaveBeenCalledTimes(1);
    });

    it("caches NOT_MEMBER results too", async () => {
      (db.query.members.findFirst as any).mockResolvedValue(null);

      await withRequestCache(async () => {
        const r1 = await checkMembership("user1", "server1");
        const r2 = await checkMembership("user1", "server1");
        expect(r1.ok).toBe(false);
        expect(r2.ok).toBe(false);
      });

      expect(db.query.members.findFirst).toHaveBeenCalledTimes(1);
    });
  });

  describe("getUserServerPermissions", () => {
    it("queries DB once for duplicate calls within request scope", async () => {
      // Not a global admin
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);
      // Is a member
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });
      // Has projected permissions
      (db.query.memberServerPermissions.findFirst as any).mockResolvedValue({
        permissions: 0n,
      });
      // Role context
      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });
      (db.query.roles.findFirst as any).mockResolvedValue({
        id: "everyone",
        position: 0,
      });

      await withRequestCache(async () => {
        const r1 = await getUserServerPermissions("user1", "server1");
        const r2 = await getUserServerPermissions("user1", "server1");
        expect(r1.ok).toBe(true);
        expect(r2.ok).toBe(true);
      });

      // getUserServerPermissions internally calls isGlobalAdmin, members.findFirst,
      // memberServerPermissions.findFirst, and getMemberRoleContext.
      // Second call should hit cache — so each DB query happens exactly once.
      expect(db.query.globalAdmins.findFirst).toHaveBeenCalledTimes(1);
      expect(db.query.members.findFirst).toHaveBeenCalledTimes(1);
      expect(db.query.memberServerPermissions.findFirst).toHaveBeenCalledTimes(
        1,
      );
    });

    it("caches independently per serverId", async () => {
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);
      (db.query.members.findFirst as any).mockResolvedValue(null);

      await withRequestCache(async () => {
        await getUserServerPermissions("user1", "server1");
        await getUserServerPermissions("user1", "server2");
      });

      // isGlobalAdmin is same userId, cached. members lookup differs per serverId.
      expect(db.query.globalAdmins.findFirst).toHaveBeenCalledTimes(1);
      expect(db.query.members.findFirst).toHaveBeenCalledTimes(2);
    });
  });

  describe("getChannelPermissions", () => {
    it("queries DB once for duplicate calls within request scope", async () => {
      // Channel exists
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      // Not a global admin
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);
      // Is a member
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "user1",
        serverId: "server1",
      });
      // Has projected server permissions
      (db.query.memberServerPermissions.findFirst as any).mockResolvedValue({
        permissions: 0n,
      });
      // No channel projection
      (db.query.memberChannelPermissions.findFirst as any).mockResolvedValue(
        null,
      );
      // No overrides — falls back to base perms
      (db.query.channelPermissionOverrides.findFirst as any).mockResolvedValue(
        null,
      );
      // Role context
      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });
      (db.query.roles.findFirst as any).mockResolvedValue({
        id: "everyone",
        position: 0,
      });

      await withRequestCache(async () => {
        const r1 = await getChannelPermissions("user1", "channel1");
        const r2 = await getChannelPermissions("user1", "channel1");
        expect(r1.ok).toBe(true);
        expect(r2.ok).toBe(true);
      });

      // Channel lookup only once (cached at getChannelPermissions level)
      expect(db.query.channels.findFirst).toHaveBeenCalledTimes(1);
      // getUserServerPermissions also cached (nested cache hit)
      expect(db.query.globalAdmins.findFirst).toHaveBeenCalledTimes(1);
    });
  });

  describe("cross-request isolation", () => {
    it("does not leak cached results across requests", async () => {
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);

      await withRequestCache(async () => {
        await isGlobalAdmin("user1");
      });

      await withRequestCache(async () => {
        await isGlobalAdmin("user1");
      });

      // Each request scope hits DB independently
      expect(db.query.globalAdmins.findFirst).toHaveBeenCalledTimes(2);
    });
  });
});
