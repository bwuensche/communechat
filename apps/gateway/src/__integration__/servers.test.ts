// Integration tests for Server Creation and Membership (F002)
// Tests server CRUD, invites, and membership management

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface Server {
  id: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  ownerId: string;
  createdAt: string;
}

interface Channel {
  id: string;
  serverId: string;
  name: string;
  type: "text" | "voice";
}

interface Role {
  id: string;
  serverId: string;
  name: string;
  isDefault: boolean;
  position: number;
  permissions: string;
}

interface Member {
  userId: string;
  serverId: string;
  nickname: string | null;
  joinedAt: string;
}

interface ServersResponse {
  servers: Server[];
}

interface CreateServerResponse {
  server: Server;
  defaultChannel: Channel;
  defaultRole: Role;
}

interface ServerDetailsResponse {
  server: Server;
  member: Member;
  channels: Channel[];
  roles: Role[];
}

interface ServerResponse {
  server: Server;
}

// Response from GET /invites/:code
interface InviteDetailsResponse {
  server: {
    id: string;
    name: string;
    iconUrl: string | null;
    description: string | null;
    memberCount: number;
  };
  invite: {
    code: string;
    expiresAt: string | null;
  };
}

interface InviteResponse {
  code: string;
  url: string;
  expiresAt: string | null;
  maxUses: number | null;
}

interface JoinResponse {
  server: Server;
  member: Member;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Server Creation and Membership (F002)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; password: string };
  let member: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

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

    // Create regular user for joining tests
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("Server Creation", () => {
    describe("POST /api/v1/servers", () => {
      it("should create a server with name only", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        formData.append("name", "My New Server");

        const response = await fetch(`${SERVER_URL}/api/v1/servers`, {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        });

        expect(response.status).toBe(201);

        const data = (await response.json()) as CreateServerResponse;
        expect(data.server.name).toBe("My New Server");
        expect(data.server.ownerId).toBe(owner.user.id);
        expect(data.defaultChannel).toBeDefined();
        expect(data.defaultRole).toBeDefined();
        expect(data.defaultRole.name).toBe("@everyone");
      });

      it("should create a server with description", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        formData.append("name", "Server With Description");
        formData.append("description", "A great server for testing");

        const response = await fetch(`${SERVER_URL}/api/v1/servers`, {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        });

        expect(response.status).toBe(201);

        const data = (await response.json()) as CreateServerResponse;
        expect(data.server.description).toBe("A great server for testing");
      });

      it("should reject empty server name", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        formData.append("name", "");

        const response = await fetch(`${SERVER_URL}/api/v1/servers`, {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        });

        expect(response.status).toBe(400);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("INVALID_NAME");
      });

      it("should reject server name over 100 characters", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        formData.append("name", "a".repeat(101));

        const response = await fetch(`${SERVER_URL}/api/v1/servers`, {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        });

        expect(response.status).toBe(400);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("INVALID_NAME");
      });

      it("should auto-create default channel and role", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        formData.append("name", "Auto Create Test");

        const response = await fetch(`${SERVER_URL}/api/v1/servers`, {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        });

        const data = (await response.json()) as CreateServerResponse;

        // Should have default channel
        expect(data.defaultChannel).toBeDefined();
        expect(data.defaultChannel.name).toBe("general");
        expect(data.defaultChannel.type).toBe("text");

        // Should have default @everyone role
        expect(data.defaultRole).toBeDefined();
        expect(data.defaultRole.name).toBe("@everyone");
        expect(data.defaultRole.isDefault).toBe(true);
      });
    });
  });

  describe("Server Listing", () => {
    describe("GET /api/v1/servers", () => {
      it("should list user's servers", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get("/api/v1/servers");

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServersResponse;
        expect(data.servers).toBeDefined();
        expect(data.servers.length).toBeGreaterThanOrEqual(1);
      });

      it("should only show servers user is a member of", async () => {
        // Create a new user who isn't in any server
        const newUser = await createTestUser({
          email: "newuser@test.commune.local",
          username: "newuser",
          emailVerified: true,
        });

        await client.login(newUser.user.email, newUser.password);

        const response = await client.get("/api/v1/servers");

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServersResponse;
        expect(data.servers).toHaveLength(0);
      });
    });
  });

  describe("Server Details", () => {
    describe("GET /api/v1/servers/:id", () => {
      it("should return server details for member", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServerDetailsResponse;
        expect(data.server.id).toBe(testServer.server.id);
        expect(data.member).toBeDefined();
        expect(data.channels).toBeDefined();
        expect(data.roles).toBeDefined();
      });

      it("should include channels list", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}`,
        );

        const data = (await response.json()) as ServerDetailsResponse;
        expect(data.channels.length).toBeGreaterThanOrEqual(1);
      });

      it("should not allow non-member to view", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.user.email, nonMember.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}`,
        );

        expect(response.status).toBe(403);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("NOT_MEMBER");
      });

      it("should return 403 or 404 for non-existent server", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          "/api/v1/servers/00000000-0000-0000-0000-000000000000",
        );

        // API returns 403 (not member) rather than 404 to avoid leaking server existence
        expect([403, 404]).toContain(response.status);
      });
    });
  });

  describe("Server Updates", () => {
    describe("PATCH /api/v1/servers/:id", () => {
      it("should allow owner to update server name", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        formData.append("name", "Updated Server Name");

        const response = await fetch(
          `${SERVER_URL}/api/v1/servers/${testServer.server.id}`,
          {
            method: "PATCH",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServerResponse;
        expect(data.server.name).toBe("Updated Server Name");
      });

      it("should allow owner to update description", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        formData.append("description", "New description");

        const response = await fetch(
          `${SERVER_URL}/api/v1/servers/${testServer.server.id}`,
          {
            method: "PATCH",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServerResponse;
        expect(data.server.description).toBe("New description");
      });

      it("should not allow non-owner to update server", async () => {
        await client.login(member.user.email, member.password);

        const formData = new FormData();
        formData.append("name", "Hacked Name");

        const response = await fetch(
          `${SERVER_URL}/api/v1/servers/${testServer.server.id}`,
          {
            method: "PATCH",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        expect(response.status).toBe(403);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("NOT_OWNER");
      });
    });
  });

  describe("Server Deletion", () => {
    describe("DELETE /api/v1/servers/:id", () => {
      it("should allow owner to delete server", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.delete(
          `/api/v1/servers/${testServer.server.id}`,
        );

        expect(response.status).toBe(200);

        // Verify server is no longer accessible
        const getResponse = await client.get(
          `/api/v1/servers/${testServer.server.id}`,
        );
        expect(getResponse.status).toBe(404);
      });

      it("should not allow non-owner to delete server", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.delete(
          `/api/v1/servers/${testServer.server.id}`,
        );

        expect(response.status).toBe(403);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("NOT_OWNER");
      });
    });
  });

  describe("Server Invites", () => {
    describe("POST /api/v1/servers/:id/invites", () => {
      it("should create an invite", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          {},
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as InviteResponse;
        expect(data.code).toBeDefined();
        expect(data.url).toBeDefined();
      });

      it("should create invite with max uses", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          { maxUses: 10 },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as InviteResponse;
        expect(data.maxUses).toBe(10);
      });

      it("should create invite with expiration", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          { expiresIn: 86400 }, // 24 hours in seconds
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as InviteResponse;
        expect(data.expiresAt).not.toBeNull();
      });

      it("should not allow non-member to create invite", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.user.email, nonMember.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          {},
        );

        expect(response.status).toBe(403);
      });

      it("should allow regular member to create invite", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          {},
        );

        expect(response.status).toBe(201);
      });
    });

    describe("GET /api/v1/invites/:code", () => {
      it("should get invite details without auth", async () => {
        // Create an invite first
        await client.login(owner.user.email, owner.password);

        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          {},
        );

        const createData = (await createResponse.json()) as InviteResponse;
        const inviteCode = createData.code;

        // Clear auth and get invite details
        client.clearAllCookies();

        const response = await fetch(
          `${SERVER_URL}/api/v1/invites/${inviteCode}`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as InviteDetailsResponse;
        expect(data.invite.code).toBe(inviteCode);
        expect(data.server.name).toBeDefined();
      });

      it("should return 404 for non-existent invite", async () => {
        const response = await fetch(
          `${SERVER_URL}/api/v1/invites/nonexistent`,
        );

        expect(response.status).toBe(404);
      });
    });

    describe("POST /api/v1/invites/:code/join", () => {
      it("should join server via invite", async () => {
        // Create an invite
        await client.login(owner.user.email, owner.password);

        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          {},
        );

        const createData = (await createResponse.json()) as InviteResponse;
        const inviteCode = createData.code;

        // Login as a new user
        const newUser = await createTestUser({
          email: "joiner@test.commune.local",
          username: "joiner",
          emailVerified: true,
        });

        client.clearAllCookies();
        await client.login(newUser.user.email, newUser.password);

        // Join via invite
        const joinResponse = await client.post(
          `/api/v1/invites/${inviteCode}/join`,
          {},
        );

        expect(joinResponse.status).toBe(200);

        const joinData = (await joinResponse.json()) as JoinResponse;
        expect(joinData.server.id).toBe(testServer.server.id);
        expect(joinData.member.userId).toBe(newUser.user.id);
      });

      it("should reject if already a member", async () => {
        // Create an invite
        await client.login(owner.user.email, owner.password);

        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/invites`,
          {},
        );

        const createData = (await createResponse.json()) as InviteResponse;
        const inviteCode = createData.code;

        // Try to join as existing member
        client.clearAllCookies();
        await client.login(member.user.email, member.password);

        const joinResponse = await client.post(
          `/api/v1/invites/${inviteCode}/join`,
          {},
        );

        expect(joinResponse.status).toBe(409);

        const errorData = (await joinResponse.json()) as ErrorResponse;
        expect(errorData.code).toBe("ALREADY_MEMBER");
      });
    });
  });

  describe("Leave Server", () => {
    describe("DELETE /api/v1/servers/:id/members/@me", () => {
      it("should allow member to leave server", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.delete(
          `/api/v1/servers/${testServer.server.id}/members/@me`,
        );

        expect(response.status).toBe(200);

        // Verify member can no longer access server
        const getResponse = await client.get(
          `/api/v1/servers/${testServer.server.id}`,
        );
        expect(getResponse.status).toBe(403);
      });

      it("should not allow owner to leave their server", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.delete(
          `/api/v1/servers/${testServer.server.id}/members/@me`,
        );

        expect(response.status).toBe(400);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("CANNOT_LEAVE_AS_OWNER");
      });
    });
  });
});
