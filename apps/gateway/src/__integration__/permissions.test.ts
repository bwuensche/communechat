// Integration tests for Permission System (F005)
// Tests role creation, permission assignment, channel overrides, effective permission calculation

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestChannel,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type {
  UserRecord,
  ServerRecord,
  ChannelRecord,
  RoleRecord,
} from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Permission bit constants (must match @commune/types)
const Permissions = {
  VIEW_CHANNELS: 1n << 0n,
  MANAGE_CHANNELS: 1n << 1n,
  MANAGE_ROLES: 1n << 2n,
  MANAGE_SERVER: 1n << 3n,
  SEND_MESSAGES: 1n << 4n,
  MANAGE_MESSAGES: 1n << 5n,
  EMBED_LINKS: 1n << 6n,
  ATTACH_FILES: 1n << 7n,
  MENTION_EVERYONE: 1n << 8n,
  CONNECT: 1n << 9n,
  SPEAK: 1n << 10n,
  MUTE_MEMBERS: 1n << 11n,
  DEAFEN_MEMBERS: 1n << 12n,
  MOVE_MEMBERS: 1n << 13n,
  ADMINISTRATOR: 1n << 14n,
  BAN_MEMBERS: 1n << 15n,
  KICK_MEMBERS: 1n << 16n,
  ADD_REACTIONS: 1n << 17n,
  VIEW_AUDIT_LOG: 1n << 18n,
  USE_SOUNDBOARD: 1n << 19n,
};

// Response types
interface Role {
  id: string;
  serverId: string;
  name: string;
  color: string | null;
  permissions: string; // BigInt as string
  isDefault: boolean;
  position: number;
  createdAt: string;
}

interface Member {
  userId: string;
  serverId: string;
  nickname: string | null;
  joinedAt: string;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  roleIds: string[];
}

interface ChannelOverride {
  channelId: string;
  roleId: string;
  allow: string;
  deny: string;
}

interface RoleResponse {
  role: Role;
}

interface RolesResponse {
  roles: Role[];
}

interface MemberResponse {
  member: Member;
}

interface OverrideResponse {
  override: ChannelOverride;
}

interface OverridesResponse {
  overrides: ChannelOverride[];
}

interface PermissionCatalogResponse {
  permissions: Array<{
    key: string;
    bit: string;
    configurableScopes: string[];
  }>;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Permission System (F005)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; password: string };
  let member: { user: UserRecord; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
    defaultRole?: RoleRecord;
  };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create server owner
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });

    // Create regular member
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Permission Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("Role Management", () => {
    describe("GET /api/v1/permissions/catalog", () => {
      it("should return canonical permission metadata for authenticated users", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get("/api/v1/permissions/catalog");
        expect(response.status).toBe(200);

        const data = (await response.json()) as PermissionCatalogResponse;
        expect(data.permissions.length).toBeGreaterThan(0);

        const sendMessages = data.permissions.find(
          (permission) => permission.key === "SEND_MESSAGES",
        );
        expect(sendMessages?.bit).toBe(String(Permissions.SEND_MESSAGES));
        expect(sendMessages?.configurableScopes).toContain("channel");
      });

      it("should require authentication", async () => {
        const response = await client.get("/api/v1/permissions/catalog");
        expect(response.status).toBe(401);
      });
    });

    describe("GET /api/v1/servers/:serverId/roles", () => {
      it("should list all roles for server", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}/roles`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as RolesResponse;
        expect(data.roles).toBeDefined();
        expect(data.roles.length).toBeGreaterThanOrEqual(1); // At least @everyone

        // Verify @everyone role exists
        const everyoneRole = data.roles.find((r) => r.name === "@everyone");
        expect(everyoneRole).toBeDefined();
        expect(everyoneRole?.isDefault).toBe(true);
      });

      it("should not allow non-member to list roles", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.user.email, nonMember.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}/roles`,
        );

        expect(response.status).toBe(403);
      });
    });

    describe("POST /api/v1/servers/:serverId/roles", () => {
      it("should create a new role (owner)", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/roles`,
          {
            name: "Moderator",
            color: "#FF5500",
            permissions: String(
              Permissions.MANAGE_MESSAGES | Permissions.KICK_MEMBERS,
            ),
          },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as RoleResponse;
        expect(data.role.name).toBe("Moderator");
        expect(data.role.color).toBe("#FF5500");
        expect(data.role.isDefault).toBe(false);
      });

      it("should not allow regular member to create role", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/roles`,
          {
            name: "Hacker Role",
            permissions: String(Permissions.ADMINISTRATOR),
          },
        );

        expect(response.status).toBe(403);
      });
    });

    describe("PATCH /api/v1/roles/:roleId", () => {
      it("should update role permissions", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a role first
        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/roles`,
          {
            name: "Test Role",
            permissions: String(Permissions.VIEW_CHANNELS),
          },
        );

        const createData = (await createResponse.json()) as RoleResponse;
        const roleId = createData.role.id;

        // Update the role
        const updateResponse = await client.patch(`/api/v1/roles/${roleId}`, {
          name: "Updated Role",
          permissions: String(
            Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
          ),
        });

        expect(updateResponse.status).toBe(200);

        const updateData = (await updateResponse.json()) as RoleResponse;
        expect(updateData.role.name).toBe("Updated Role");
      });

      it("should not allow editing @everyone role name", async () => {
        await client.login(owner.user.email, owner.password);

        // Get @everyone role
        const listResponse = await client.get(
          `/api/v1/servers/${testServer.server.id}/roles`,
        );

        const listData = (await listResponse.json()) as RolesResponse;
        const everyoneRole = listData.roles.find((r) => r.isDefault);

        if (everyoneRole) {
          // Try to rename @everyone
          const updateResponse = await client.patch(
            `/api/v1/roles/${everyoneRole.id}`,
            {
              name: "NotEveryone",
            },
          );

          // Should either fail or ignore the name change
          if (updateResponse.status === 200) {
            const updateData = (await updateResponse.json()) as RoleResponse;
            expect(updateData.role.name).toBe("@everyone");
          }
        }
      });
    });

    describe("DELETE /api/v1/roles/:roleId", () => {
      it("should delete a role", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a role
        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/roles`,
          {
            name: "Temporary Role",
            permissions: "0",
          },
        );

        const createData = (await createResponse.json()) as RoleResponse;
        const roleId = createData.role.id;

        // Delete the role
        const deleteResponse = await client.delete(`/api/v1/roles/${roleId}`);

        expect(deleteResponse.status).toBe(200);

        // Verify it's gone
        const getResponse = await client.get(`/api/v1/roles/${roleId}`);
        expect(getResponse.status).toBe(404);
      });

      it("should not delete @everyone role", async () => {
        await client.login(owner.user.email, owner.password);

        // Get @everyone role
        const listResponse = await client.get(
          `/api/v1/servers/${testServer.server.id}/roles`,
        );

        const listData = (await listResponse.json()) as RolesResponse;
        const everyoneRole = listData.roles.find((r) => r.isDefault);

        if (everyoneRole) {
          const deleteResponse = await client.delete(
            `/api/v1/roles/${everyoneRole.id}`,
          );

          expect(deleteResponse.status).toBe(400);

          const errorData = (await deleteResponse.json()) as ErrorResponse;
          expect(errorData.code).toBe("CANNOT_DELETE_DEFAULT");
        }
      });
    });
  });

  describe("Role Assignment", () => {
    let customRoleId: string;

    beforeEach(async () => {
      // Create a custom role for assignment tests
      await client.login(owner.user.email, owner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/roles`,
        {
          name: "Custom Role",
          permissions: String(Permissions.MANAGE_MESSAGES),
        },
      );

      const data = (await response.json()) as RoleResponse;
      customRoleId = data.role.id;
    });

    it("should assign role to member", async () => {
      await client.login(owner.user.email, owner.password);

      // Get current roles
      const memberResponse1 = await client.get(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}`,
      );

      const memberData1 = (await memberResponse1.json()) as MemberResponse;
      const currentRoleIds = memberData1.member.roleIds;

      // Add custom role
      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/roles`,
        {
          roleIds: [...currentRoleIds, customRoleId],
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as MemberResponse;
      const roleIds = data.member.roleIds;
      expect(roleIds).toContain(customRoleId);
    });

    it("should remove role from member", async () => {
      await client.login(owner.user.email, owner.password);

      // First assign the role
      const memberResponse1 = await client.get(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}`,
      );

      const memberData1 = (await memberResponse1.json()) as MemberResponse;
      const currentRoleIds = memberData1.member.roleIds;

      await client.patch(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/roles`,
        {
          roleIds: [...currentRoleIds, customRoleId],
        },
      );

      // Now remove the custom role (keep only default roles)
      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/roles`,
        {
          roleIds: currentRoleIds,
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as MemberResponse;
      const roleIds = data.member.roleIds;
      expect(roleIds).not.toContain(customRoleId);
    });

    it("should not allow regular member to assign roles", async () => {
      await client.login(member.user.email, member.password);

      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/roles`,
        {
          roleIds: [customRoleId],
        },
      );

      expect(response.status).toBe(403);
    });
  });

  describe("Channel Permission Overrides", () => {
    let customRoleId: string;
    let channelId: string;

    beforeEach(async () => {
      channelId = testServer.defaultChannel!.id;

      // Create a custom role
      await client.login(owner.user.email, owner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/roles`,
        {
          name: "Override Test Role",
          permissions: String(
            Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
          ),
        },
      );

      const data = (await response.json()) as RoleResponse;
      customRoleId = data.role.id;
    });

    it("should set channel permission override", async () => {
      await client.login(owner.user.email, owner.password);

      // Deny SEND_MESSAGES in this channel for the role
      const response = await client.put(
        `/api/v1/channels/${channelId}/overrides/${customRoleId}`,
        {
          allow: "0",
          deny: String(Permissions.SEND_MESSAGES),
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as OverrideResponse;
      expect(data.override.channelId).toBe(channelId);
      expect(data.override.roleId).toBe(customRoleId);
      expect(data.override.deny).toBe(String(Permissions.SEND_MESSAGES));
    });

    it("should get channel permission overrides", async () => {
      await client.login(owner.user.email, owner.password);

      // Set an override first
      await client.put(
        `/api/v1/channels/${channelId}/overrides/${customRoleId}`,
        {
          allow: String(Permissions.ATTACH_FILES),
          deny: String(Permissions.SEND_MESSAGES),
        },
      );

      // Get overrides
      const response = await client.get(
        `/api/v1/channels/${channelId}/overrides`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as OverridesResponse;
      expect(data.overrides).toBeDefined();

      const override = data.overrides.find((o) => o.roleId === customRoleId);
      expect(override).toBeDefined();
    });

    it("should update existing override", async () => {
      await client.login(owner.user.email, owner.password);

      // Set initial override
      await client.put(
        `/api/v1/channels/${channelId}/overrides/${customRoleId}`,
        {
          allow: "0",
          deny: String(Permissions.SEND_MESSAGES),
        },
      );

      // Update override
      const response = await client.put(
        `/api/v1/channels/${channelId}/overrides/${customRoleId}`,
        {
          allow: String(Permissions.ATTACH_FILES),
          deny: "0",
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as OverrideResponse;
      expect(data.override.allow).toBe(String(Permissions.ATTACH_FILES));
      expect(data.override.deny).toBe("0");
    });

    it("should delete channel permission override", async () => {
      await client.login(owner.user.email, owner.password);

      // Set an override first
      await client.put(
        `/api/v1/channels/${channelId}/overrides/${customRoleId}`,
        {
          allow: "0",
          deny: String(Permissions.SEND_MESSAGES),
        },
      );

      // Delete override
      const response = await client.delete(
        `/api/v1/channels/${channelId}/overrides/${customRoleId}`,
      );

      expect(response.status).toBe(200);

      // Verify it's gone
      const getResponse = await client.get(
        `/api/v1/channels/${channelId}/overrides`,
      );

      const getData = (await getResponse.json()) as OverridesResponse;
      const override = getData.overrides.find((o) => o.roleId === customRoleId);
      expect(override).toBeUndefined();
    });

    it("should not allow non-admin to set overrides", async () => {
      await client.login(member.user.email, member.password);

      const response = await client.put(
        `/api/v1/channels/${channelId}/overrides/${customRoleId}`,
        {
          allow: String(Permissions.ADMINISTRATOR),
          deny: "0",
        },
      );

      expect(response.status).toBe(403);
    });
  });

  describe("Role Reordering", () => {
    let role1Id: string;
    let role2Id: string;

    beforeEach(async () => {
      await client.login(owner.user.email, owner.password);

      // Create two roles
      const response1 = await client.post(
        `/api/v1/servers/${testServer.server.id}/roles`,
        {
          name: "Role One",
          permissions: "0",
        },
      );

      const data1 = (await response1.json()) as RoleResponse;
      role1Id = data1.role.id;

      const response2 = await client.post(
        `/api/v1/servers/${testServer.server.id}/roles`,
        {
          name: "Role Two",
          permissions: "0",
        },
      );

      const data2 = (await response2.json()) as RoleResponse;
      role2Id = data2.role.id;
    });

    it("should reorder roles", async () => {
      await client.login(owner.user.email, owner.password);

      // Reorder roles
      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/roles/positions`,
        {
          roles: [
            { id: role1Id, position: 2 },
            { id: role2Id, position: 1 },
          ],
        },
      );

      expect(response.status).toBe(200);

      // Verify new positions
      const listResponse = await client.get(
        `/api/v1/servers/${testServer.server.id}/roles`,
      );

      const listData = (await listResponse.json()) as RolesResponse;
      const role1 = listData.roles.find((r) => r.id === role1Id);
      const role2 = listData.roles.find((r) => r.id === role2Id);

      expect(role1?.position).toBe(2);
      expect(role2?.position).toBe(1);
    });
  });

  describe("Server Owner Permissions", () => {
    it("server owner should have full permissions regardless of roles", async () => {
      await client.login(owner.user.email, owner.password);

      // Owner should be able to manage roles even without explicit MANAGE_ROLES
      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/roles`,
        {
          name: "Owner Created Role",
          permissions: String(Permissions.ADMINISTRATOR),
        },
      );

      expect(response.status).toBe(201);
    });

    it("server owner should be able to delete any role", async () => {
      await client.login(owner.user.email, owner.password);

      // Create a role
      const createResponse = await client.post(
        `/api/v1/servers/${testServer.server.id}/roles`,
        {
          name: "Deletable Role",
          permissions: String(Permissions.ADMINISTRATOR),
        },
      );

      const createData = (await createResponse.json()) as RoleResponse;

      // Owner should be able to delete it
      const deleteResponse = await client.delete(
        `/api/v1/roles/${createData.role.id}`,
      );

      expect(deleteResponse.status).toBe(200);
    });
  });

  describe("Administrator Permission Bypass", () => {
    let adminRoleId: string;

    beforeEach(async () => {
      await client.login(owner.user.email, owner.password);

      // Create an admin role
      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/roles`,
        {
          name: "Admin Role",
          permissions: String(Permissions.ADMINISTRATOR),
        },
      );

      const data = (await response.json()) as RoleResponse;
      adminRoleId = data.role.id;
    });

    it("admin role should allow managing channels", async () => {
      await client.login(owner.user.email, owner.password);

      // Assign admin role to member
      const memberResponse = await client.get(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}`,
      );

      const memberData = (await memberResponse.json()) as MemberResponse;
      const currentRoleIds = memberData.member.roleIds;

      await client.patch(
        `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/roles`,
        {
          roleIds: [...currentRoleIds, adminRoleId],
        },
      );

      // Now member should be able to create channels
      client.clearAllCookies();
      await client.login(member.user.email, member.password);

      const channelResponse = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        {
          name: "admin-created-channel",
          type: "text",
        },
      );

      expect(channelResponse.status).toBe(201);
    });
  });

  describe("Member Management", () => {
    describe("GET /api/v1/servers/:serverId/members", () => {
      it("should list server members", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}/members?limit=50`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as {
          members: Member[];
          hasMore: boolean;
        };
        expect(data.members).toBeDefined();
        expect(data.members.length).toBeGreaterThanOrEqual(2); // Owner and member
      });

      it("should paginate members", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}/members?limit=1`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as {
          members: Member[];
          hasMore: boolean;
        };
        expect(data.members).toHaveLength(1);
      });
    });

    describe("PATCH /api/v1/servers/:serverId/members/:userId/nickname", () => {
      it("should update own nickname", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.patch(
          `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/nickname`,
          {
            nickname: "Cool Nickname",
          },
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as MemberResponse;
        expect(data.member.nickname).toBe("Cool Nickname");
      });

      it("should allow admin to change other's nickname", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.patch(
          `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/nickname`,
          {
            nickname: "Admin Set Nickname",
          },
        );

        expect(response.status).toBe(200);
      });

      it("should clear nickname with null", async () => {
        await client.login(member.user.email, member.password);

        // Set nickname first
        await client.patch(
          `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/nickname`,
          {
            nickname: "Temporary Nickname",
          },
        );

        // Clear it
        const response = await client.patch(
          `/api/v1/servers/${testServer.server.id}/members/${member.user.id}/nickname`,
          {
            nickname: null,
          },
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as MemberResponse;
        expect(data.member.nickname).toBeNull();
      });
    });
  });
});
