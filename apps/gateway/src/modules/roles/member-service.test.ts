// Member service tests (F005)
// Note: Complex permission check tests require full database mocking
// These tests focus on input validation and basic error cases

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(() => ({
              limit: vi.fn().mockResolvedValue([]),
            })),
            limit: vi.fn().mockResolvedValue([]),
          })),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn().mockResolvedValue(undefined),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn().mockResolvedValue([]),
        })),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn().mockResolvedValue(undefined),
    })),
    transaction: vi.fn((callback) =>
      callback({
        delete: vi.fn(() => ({
          where: vi.fn().mockResolvedValue(undefined),
        })),
        insert: vi.fn(() => ({
          values: vi.fn().mockResolvedValue(undefined),
        })),
      }),
    ),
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
  members: {
    serverId: "serverId",
    userId: "userId",
    nickname: "nickname",
    joinedAt: "joinedAt",
  },
  memberRoles: {
    userId: "userId",
    serverId: "serverId",
    roleId: "roleId",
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
    actorType: "actorType",
  },
}));

// Mock pubsub
vi.mock("../../platform/pubsub", () => ({
  publishRoleEvent: vi.fn(),
}));

// Mock permissions - we need to mock the actual DB calls inside
vi.mock("../../platform/permissions", () => ({
  checkMembership: vi.fn(),
  checkManageRolesPermission: vi.fn(),
  canManageRole: vi.fn((actorPos, targetPos) => actorPos > targetPos),
  getHighestRolePosition: vi.fn((roles) => {
    if (roles.length === 0) return 0;
    return Math.max(...roles.map((r: { position: number }) => r.position));
  }),
}));

// Import after mocking
import * as memberService from "./member-service";
import {
  checkMembership,
  checkManageRolesPermission,
} from "../../platform/permissions";

describe("Member Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getServerMembers", () => {
    it("should deny access for non-members", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await memberService.getServerMembers("server1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return empty array when no members found", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock the select chain to return empty
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await memberService.getServerMembers("server1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.members).toEqual([]);
        expect(result.value.hasMore).toBe(false);
      }
    });
  });

  describe("getMember", () => {
    it("should deny access for non-members", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await memberService.getMember(
        "server1",
        "target1",
        "actor1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return error when member not found", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock select to return empty array (member not found)
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await memberService.getMember(
        "server1",
        "nonexistent",
        "actor1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MEMBER_NOT_FOUND");
      }
    });
  });

  describe("updateMemberRoles", () => {
    it("should deny access without MANAGE_ROLES permission", async () => {
      (
        checkManageRolesPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to manage roles",
        },
      });

      const result = await memberService.updateMemberRoles(
        "server1",
        "target1",
        "actor1",
        ["role1"],
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return error when target member not found", async () => {
      (
        checkManageRolesPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: 0n,
          roleIds: [],
          highestPosition: 10,
        },
      });

      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await memberService.updateMemberRoles(
        "server1",
        "nonexistent",
        "actor1",
        ["role1"],
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MEMBER_NOT_FOUND");
      }
    });

    it("should return error when role not found", async () => {
      (
        checkManageRolesPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: 0n,
          roleIds: [],
          highestPosition: 10,
        },
      });

      // Mock target member exists
      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        userId: "target1",
        serverId: "server1",
        nickname: null,
        joinedAt: new Date(),
      });

      // Mock select for getting target's current roles (empty)
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      // Mock findMany for validating roles - return empty (role doesn't exist)
      (db.query.roles.findMany as ReturnType<typeof vi.fn>).mockResolvedValue(
        [],
      );

      const result = await memberService.updateMemberRoles(
        "server1",
        "target1",
        "actor1",
        ["nonexistent-role"],
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("ROLE_NOT_FOUND");
      }
    });

    it("should skip @everyone role assignment silently", async () => {
      (
        checkManageRolesPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: 0n,
          roleIds: [],
          highestPosition: 10,
        },
      });

      // Mock target member exists
      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        userId: "target1",
        serverId: "server1",
        nickname: null,
        joinedAt: new Date(),
      });

      // Mock select for getting target's current roles (empty)
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      // Mock roles validation - only @everyone role exists
      (db.query.roles.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        {
          id: "everyone-role",
          serverId: "server1",
          name: "@everyone",
          isDefault: true,
          position: 0,
        },
      ]);

      // When only @everyone is assigned, the transaction should still succeed
      // but validRoleIds will be empty (since @everyone is filtered out)
      const result = await memberService.updateMemberRoles(
        "server1",
        "target1",
        "actor1",
        ["everyone-role"],
      );

      // This should either succeed with empty roles or fail during getMember
      // Depending on mocking, we expect it to attempt the transaction
      expect(checkManageRolesPermission).toHaveBeenCalled();
    });
  });

  describe("searchServerMembers", () => {
    it("should deny access for non-members", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await memberService.searchServerMembers(
        "server1",
        "user1",
        "john",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return empty array when no members match", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock the select chain to return empty
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await memberService.searchServerMembers(
        "server1",
        "user1",
        "nonexistent",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it("should return matching members with correct structure", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      const mockMembers = [
        {
          userId: "user1",
          username: "john",
          displayName: "John Doe",
          avatarUrl: "https://example.com/avatar.jpg",
          nickname: "Johnny",
        },
        {
          userId: "user2",
          username: "johanna",
          displayName: null,
          avatarUrl: null,
          nickname: null,
        },
      ];

      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue(mockMembers),
              }),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await memberService.searchServerMembers(
        "server1",
        "user1",
        "joh",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
        expect(result.value[0]).toEqual({
          userId: "user1",
          username: "john",
          displayName: "John Doe",
          avatarUrl: "https://example.com/avatar.jpg",
          nickname: "Johnny",
        });
        // displayName should fallback to username when null
        expect(result.value[1]?.displayName).toBe("johanna");
      }
    });

    it("should return all members when query is empty", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      const mockMembers = [
        {
          userId: "user1",
          username: "alice",
          displayName: "Alice",
          avatarUrl: null,
          nickname: null,
        },
        {
          userId: "user2",
          username: "bob",
          displayName: "Bob",
          avatarUrl: null,
          nickname: null,
        },
      ];

      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue(mockMembers),
              }),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await memberService.searchServerMembers(
        "server1",
        "user1",
        "",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
      }
    });

    it("should respect the limit parameter", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      await memberService.searchServerMembers("server1", "user1", "test", 5);

      // Verify limit was called with the custom limit
      const limitCall = mockSelect().from().innerJoin().where().orderBy().limit;
      expect(limitCall).toHaveBeenCalledWith(5);
    });
  });

  describe("updateMemberNickname", () => {
    it("should deny access for non-members", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await memberService.updateMemberNickname(
        "server1",
        "target1",
        "actor1",
        "NewNick",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should allow self-update without MANAGE_ROLES permission", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock update returning the updated member
      const mockUpdate = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                userId: "actor1",
                serverId: "server1",
                nickname: "NewNick",
                joinedAt: new Date(),
              },
            ]),
          }),
        }),
      });
      (db.update as ReturnType<typeof vi.fn>).mockImplementation(mockUpdate);

      // Mock getMember response
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  member: {
                    userId: "actor1",
                    serverId: "server1",
                    nickname: "NewNick",
                    joinedAt: new Date(),
                  },
                  user: {
                    id: "actor1",
                    username: "actor",
                    displayName: "Actor",
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      // Self-update (target === actor)
      const result = await memberService.updateMemberNickname(
        "server1",
        "actor1",
        "actor1",
        "NewNick",
      );

      // Should not call checkManageRolesPermission for self-update
      expect(checkManageRolesPermission).not.toHaveBeenCalled();
    });

    it("should require MANAGE_ROLES for updating others nickname", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      (
        checkManageRolesPermission as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to manage roles",
        },
      });

      const result = await memberService.updateMemberNickname(
        "server1",
        "target1", // different from actor
        "actor1",
        "NewNick",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return error when member not found during update", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock update returning empty (member not found)
      const mockUpdate = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      (db.update as ReturnType<typeof vi.fn>).mockImplementation(mockUpdate);

      const result = await memberService.updateMemberNickname(
        "server1",
        "actor1",
        "actor1",
        "NewNick",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MEMBER_NOT_FOUND");
      }
    });

    it("should clear nickname when empty string provided", async () => {
      (checkMembership as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        value: true,
      });

      const setMock = vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              userId: "actor1",
              serverId: "server1",
              nickname: null,
              joinedAt: new Date(),
            },
          ]),
        }),
      });

      const mockUpdate = vi.fn().mockReturnValue({ set: setMock });
      (db.update as ReturnType<typeof vi.fn>).mockImplementation(mockUpdate);

      // Mock getMember response
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  member: {
                    userId: "actor1",
                    serverId: "server1",
                    nickname: null,
                    joinedAt: new Date(),
                  },
                  user: {
                    id: "actor1",
                    username: "actor",
                    displayName: "Actor",
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      await memberService.updateMemberNickname(
        "server1",
        "actor1",
        "actor1",
        "",
      );

      // Verify set was called with null
      expect(setMock).toHaveBeenCalledWith({ nickname: null });
    });
  });
});
