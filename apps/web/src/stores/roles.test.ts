/**
 * Roles Store Tests (F005, F008)
 * Tests for role and member state management, including members panel UI state
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useRolesStore } from "./roles";

// Mock RPC client
const mockPermissionsCatalogGet = vi.fn();
const mockServerRolesGet = vi.fn();
const mockServerRolesPost = vi.fn();
const mockRoleByIdPatch = vi.fn();
const mockRoleByIdDelete = vi.fn();
const mockServerRolesPositionsPatch = vi.fn();
const mockServerMembersGet = vi.fn();
const mockMemberRolesPatch = vi.fn();
const mockMemberNicknamePatch = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        permissions: {
          catalog: {
            $get: (args?: unknown) => mockPermissionsCatalogGet(args),
          },
        },
        servers: {
          [":serverId"]: {
            roles: {
              $get: (args: unknown) => mockServerRolesGet(args),
              $post: (args: unknown) => mockServerRolesPost(args),
              positions: {
                $patch: (args: unknown) => mockServerRolesPositionsPatch(args),
              },
            },
            members: {
              $get: (args: unknown) => mockServerMembersGet(args),
              [":targetUserId"]: {
                roles: {
                  $patch: (args: unknown) => mockMemberRolesPatch(args),
                },
                nickname: {
                  $patch: (args: unknown) => mockMemberNicknamePatch(args),
                },
              },
            },
          },
        },
        roles: {
          [":roleId"]: {
            $patch: (args: unknown) => mockRoleByIdPatch(args),
            $delete: (args: unknown) => mockRoleByIdDelete(args),
          },
        },
      },
    },
  },
}));

// Mock WebSocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: vi.fn(() => ({
      send: vi.fn(),
      connected: true,
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    })),
  },
}));

// ---------- Helpers ----------

function mockOkResponse(body: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(body),
  };
}

function mockErrorResponse(message: string, status = 400) {
  return {
    ok: false,
    status,
    json: () => Promise.resolve({ message }),
  };
}

describe("Roles Store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    useRolesStore.setState({
      roles: [],
      members: [],
      permissionCatalog: [],
      permissionCatalogLoaded: false,
      catalogError: null,
      loading: false,
      error: null,
      showMembersPanel: new Map(),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("Members Panel UI State (F008)", () => {
    describe("toggleMembersPanel", () => {
      it("should open panel when closed", () => {
        const serverId = "server-123";

        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );

        useRolesStore.getState().toggleMembersPanel(serverId);

        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          true,
        );
      });

      it("should close panel when open", () => {
        const serverId = "server-123";

        // First, open the panel
        useRolesStore.getState().toggleMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          true,
        );

        // Toggle again to close
        useRolesStore.getState().toggleMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );
      });

      it("should handle multiple servers independently", () => {
        const server1 = "server-1";
        const server2 = "server-2";

        // Open panel for server1
        useRolesStore.getState().toggleMembersPanel(server1);
        expect(useRolesStore.getState().isMembersPanelOpen(server1)).toBe(true);
        expect(useRolesStore.getState().isMembersPanelOpen(server2)).toBe(
          false,
        );

        // Open panel for server2
        useRolesStore.getState().toggleMembersPanel(server2);
        expect(useRolesStore.getState().isMembersPanelOpen(server1)).toBe(true);
        expect(useRolesStore.getState().isMembersPanelOpen(server2)).toBe(true);

        // Close panel for server1
        useRolesStore.getState().toggleMembersPanel(server1);
        expect(useRolesStore.getState().isMembersPanelOpen(server1)).toBe(
          false,
        );
        expect(useRolesStore.getState().isMembersPanelOpen(server2)).toBe(true);
      });
    });

    describe("closeMembersPanel", () => {
      it("should close an open panel", () => {
        const serverId = "server-123";

        // Open the panel first
        useRolesStore.getState().toggleMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          true,
        );

        // Close it
        useRolesStore.getState().closeMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );
      });

      it("should do nothing for already closed panel", () => {
        const serverId = "server-123";

        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );

        useRolesStore.getState().closeMembersPanel(serverId);

        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );
      });

      it("should only close specified server panel", () => {
        const server1 = "server-1";
        const server2 = "server-2";

        // Open both panels
        useRolesStore.getState().toggleMembersPanel(server1);
        useRolesStore.getState().toggleMembersPanel(server2);

        // Close only server1
        useRolesStore.getState().closeMembersPanel(server1);

        expect(useRolesStore.getState().isMembersPanelOpen(server1)).toBe(
          false,
        );
        expect(useRolesStore.getState().isMembersPanelOpen(server2)).toBe(true);
      });
    });

    describe("isMembersPanelOpen", () => {
      it("should return false for unknown server", () => {
        expect(
          useRolesStore.getState().isMembersPanelOpen("unknown-server"),
        ).toBe(false);
      });

      it("should return correct state after multiple toggles", () => {
        const serverId = "server-123";

        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );
        useRolesStore.getState().toggleMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          true,
        );
        useRolesStore.getState().toggleMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );
        useRolesStore.getState().toggleMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          true,
        );
      });
    });

    describe("reset", () => {
      it("should clear members panel state", () => {
        const serverId = "server-123";

        // Open panel
        useRolesStore.getState().toggleMembersPanel(serverId);
        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          true,
        );

        // Reset
        useRolesStore.getState().reset();

        expect(useRolesStore.getState().isMembersPanelOpen(serverId)).toBe(
          false,
        );
        expect(useRolesStore.getState().showMembersPanel.size).toBe(0);
      });
    });
  });

  describe("fetchMembers", () => {
    it("should fetch members and update state", async () => {
      const mockMembers = [
        {
          userId: "user-1",
          serverId: "server-1",
          nickname: null,
          roleIds: ["role-1"],
          joinedAt: new Date().toISOString(),
          user: {
            id: "user-1",
            username: "testuser1",
            displayName: "Test User 1",
            avatarUrl: null,
          },
        },
        {
          userId: "user-2",
          serverId: "server-1",
          nickname: "Nickname",
          roleIds: ["role-1", "role-2"],
          joinedAt: new Date().toISOString(),
          user: {
            id: "user-2",
            username: "testuser2",
            displayName: "Test User 2",
            avatarUrl: "https://example.com/avatar.png",
          },
        },
      ];

      mockServerMembersGet.mockResolvedValueOnce(
        mockOkResponse({ members: mockMembers }),
      );

      await useRolesStore.getState().fetchMembers("server-1");

      expect(mockServerMembersGet).toHaveBeenCalledWith(
        expect.objectContaining({ param: { serverId: "server-1" } }),
      );

      expect(useRolesStore.getState().members).toEqual(mockMembers);
      expect(useRolesStore.getState().loading).toBe(false);
    });

    it("should handle fetch error", async () => {
      mockServerMembersGet.mockResolvedValueOnce(
        mockErrorResponse("Failed to fetch members"),
      );

      await useRolesStore.getState().fetchMembers("server-1");

      expect(useRolesStore.getState().error).toBe("Failed to fetch members");
      expect(useRolesStore.getState().loading).toBe(false);
    });
  });

  describe("getRoleById", () => {
    it("should return role by id", () => {
      const mockRoles = [
        {
          id: "role-1",
          serverId: "server-1",
          name: "Admin",
          position: 2,
          color: "#ff0000",
          permissions: "0",
          isDefault: false,
          createdAt: new Date(),
        },
        {
          id: "role-2",
          serverId: "server-1",
          name: "Member",
          position: 1,
          color: null,
          permissions: "0",
          isDefault: true,
          createdAt: new Date(),
        },
      ];

      useRolesStore.setState({ roles: mockRoles });

      expect(useRolesStore.getState().getRoleById("role-1")).toEqual(
        mockRoles[0],
      );
      expect(useRolesStore.getState().getRoleById("role-2")).toEqual(
        mockRoles[1],
      );
    });

    it("should return undefined for non-existent role", () => {
      expect(useRolesStore.getState().getRoleById("unknown")).toBeUndefined();
    });
  });

  describe("getMembersByRole", () => {
    it("should return members with specific role", () => {
      const mockMembers = [
        {
          userId: "user-1",
          serverId: "server-1",
          nickname: null,
          roleIds: ["role-1", "role-2"],
          joinedAt: new Date(),
          user: {
            id: "user-1",
            username: "user1",
            displayName: "User 1",
            avatarUrl: null,
          },
        },
        {
          userId: "user-2",
          serverId: "server-1",
          nickname: null,
          roleIds: ["role-1"],
          joinedAt: new Date(),
          user: {
            id: "user-2",
            username: "user2",
            displayName: "User 2",
            avatarUrl: null,
          },
        },
        {
          userId: "user-3",
          serverId: "server-1",
          nickname: null,
          roleIds: ["role-2"],
          joinedAt: new Date(),
          user: {
            id: "user-3",
            username: "user3",
            displayName: "User 3",
            avatarUrl: null,
          },
        },
      ];

      useRolesStore.setState({ members: mockMembers });

      const membersWithRole1 = useRolesStore
        .getState()
        .getMembersByRole("role-1");
      expect(membersWithRole1).toHaveLength(2);
      expect(membersWithRole1.map((m) => m.userId)).toEqual([
        "user-1",
        "user-2",
      ]);

      const membersWithRole2 = useRolesStore
        .getState()
        .getMembersByRole("role-2");
      expect(membersWithRole2).toHaveLength(2);
      expect(membersWithRole2.map((m) => m.userId)).toEqual([
        "user-1",
        "user-3",
      ]);
    });

    it("should return empty array for non-existent role", () => {
      expect(useRolesStore.getState().getMembersByRole("unknown")).toEqual([]);
    });
  });

  describe("clearError", () => {
    it("should clear error state", () => {
      useRolesStore.setState({ error: "Some error" });

      useRolesStore.getState().clearError();

      expect(useRolesStore.getState().error).toBeNull();
    });
  });
});
