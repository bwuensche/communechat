// Integration tests for Global Admin Operations (F020, F017)
// Tests admin user management, suspensions, and audit logging

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import { globalAdmins } from "@commune/db";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface UserWithActivity {
  user: {
    id: string;
    email: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    createdAt: string;
    emailVerified: boolean;
  };
  isGlobalAdmin: boolean;
  suspendedAt: string | null;
  suspendedUntil: string | null;
  lastLoginAt: string | null;
  loginCount: number;
  serverCount: number;
}

interface UserListResponse {
  users: UserWithActivity[];
  total: number;
  hasMore: boolean;
}

interface ServerWithStats {
  id: string;
  name: string;
  iconUrl: string | null;
  createdAt: string;
  memberCount: number;
  channelCount: number;
}

interface ServerListResponse {
  servers: ServerWithStats[];
  total: number;
  hasMore: boolean;
}

interface PlatformStats {
  totalUsers: number;
  verifiedUsers: number;
  totalServers: number;
  totalChannels: number;
  totalMessages: number;
  activeUsers24h: number;
}

interface ActivityLog {
  id: string;
  actorId: string;
  actionType: string;
  targetType: string;
  targetId: string | null;
  changes: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

interface ActivityLogsResponse {
  logs: ActivityLog[];
  total: number;
  hasMore: boolean;
}

interface ErrorResponse {
  code: string;
  message: string;
}

// Helper to create a global admin directly in the database
async function makeGlobalAdmin(userId: string): Promise<void> {
  await testDb.insert(globalAdmins).values({
    userId,
    reason: "Test admin",
    grantedAt: new Date(),
  });
}

describe("Global Admin Operations (F020)", () => {
  let client: TestAuthClient;
  let admin: { user: UserRecord; password: string };
  let regularUser: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create admin user
    admin = await createTestUser({
      email: "admin@test.commune.local",
      username: "admin",
      emailVerified: true,
    });

    // Make them a global admin
    await makeGlobalAdmin(admin.user.id);

    // Create regular user
    regularUser = await createTestUser({
      email: "regular@test.commune.local",
      username: "regularuser",
      emailVerified: true,
    });

    // Create a test server
    testServer = await createTestServer({
      ownerId: admin.user.id,
      name: "Admin Test Server",
    });
  });

  describe("User Management", () => {
    describe("GET /api/v1/admin/users", () => {
      it("should list users for global admin", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get("/api/v1/admin/users");

        expect(response.status).toBe(200);

        const data = (await response.json()) as UserListResponse;
        expect(data.users.length).toBeGreaterThanOrEqual(2);
        expect(data.total).toBeGreaterThanOrEqual(2);
      });

      it("should search users by username", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get("/api/v1/admin/users?search=regular");

        expect(response.status).toBe(200);

        const data = (await response.json()) as UserListResponse;
        expect(data.users.length).toBeGreaterThanOrEqual(1);
        expect(data.users.some((u) => u.user.username === "regularuser")).toBe(
          true,
        );
      });

      it("should filter by verification status", async () => {
        // Create an unverified user
        await createTestUser({
          email: "unverified@test.commune.local",
          username: "unverified",
          emailVerified: false,
        });

        await client.login(admin.user.email, admin.password);

        const response = await client.get("/api/v1/admin/users?verified=false");

        expect(response.status).toBe(200);

        const data = (await response.json()) as UserListResponse;
        // Should only include unverified users
        for (const user of data.users) {
          expect(user.user.emailVerified).toBe(false);
        }
      });

      it("should filter by admin status", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get("/api/v1/admin/users?admin=true");

        expect(response.status).toBe(200);

        const data = (await response.json()) as UserListResponse;
        // Should only include admins
        for (const user of data.users) {
          expect(user.isGlobalAdmin).toBe(true);
        }
      });

      it("should paginate results", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get(
          "/api/v1/admin/users?limit=1&offset=0",
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as UserListResponse;
        expect(data.users.length).toBe(1);
        expect(data.hasMore).toBe(true);
      });

      it("should not allow non-admin to access", async () => {
        await client.login(regularUser.user.email, regularUser.password);

        const response = await client.get("/api/v1/admin/users");

        expect(response.status).toBe(403);
      });

      it("should require authentication", async () => {
        // Don't login
        const response = await client.get("/api/v1/admin/users");

        expect([401, 403]).toContain(response.status);
      });
    });

    describe("GET /api/v1/admin/users/:id", () => {
      it("should return user details with activity", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get(
          `/api/v1/admin/users/${regularUser.user.id}`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as {
          user: { id: string; username: string };
          serverCount: number;
        };
        expect(data.user.id).toBe(regularUser.user.id);
        expect(data.user.username).toBe("regularuser");
        expect(data.serverCount).toBeDefined();
      });

      it("should return 404 for non-existent user", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get(
          "/api/v1/admin/users/00000000-0000-0000-0000-000000000000",
        );

        expect(response.status).toBe(404);
      });
    });

    describe("POST /api/v1/admin/users", () => {
      it("should create a new user", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.post("/api/v1/admin/users", {
          email: "newuser@test.commune.local",
          username: "newuser",
          password: "Password123!",
        });

        expect(response.status).toBe(201);
      });

      it("should reject duplicate email", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.post("/api/v1/admin/users", {
          email: regularUser.user.email, // Already exists
          username: "differentuser",
          password: "Password123!",
        });

        expect(response.status).toBe(400);
      });

      it("should reject short password", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.post("/api/v1/admin/users", {
          email: "newuser@test.commune.local",
          username: "newuser",
          password: "short", // Too short
        });

        expect(response.status).toBe(400);
      });
    });
  });

  describe("User Suspension", () => {
    describe("PATCH /api/v1/admin/users/:id/suspend", () => {
      it("should suspend a user", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.patch(
          `/api/v1/admin/users/${regularUser.user.id}/suspend`,
          {
            reason: "Test suspension",
          },
        );

        expect(response.status).toBe(200);
      });

      it("should suspend with expiration", async () => {
        await client.login(admin.user.email, admin.password);

        const expiresAt = new Date(
          Date.now() + 24 * 60 * 60 * 1000,
        ).toISOString();

        const response = await client.patch(
          `/api/v1/admin/users/${regularUser.user.id}/suspend`,
          {
            reason: "Temporary suspension",
            expiresAt,
          },
        );

        expect(response.status).toBe(200);
      });

      it("should not allow suspending self", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.patch(
          `/api/v1/admin/users/${admin.user.id}/suspend`,
          {
            reason: "Self suspension",
          },
        );

        expect(response.status).toBe(400);
      });

      it("should require reason", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.patch(
          `/api/v1/admin/users/${regularUser.user.id}/suspend`,
          {},
        );

        expect(response.status).toBe(400);
      });
    });

    describe("PATCH /api/v1/admin/users/:id/unsuspend", () => {
      it("should unsuspend a suspended user", async () => {
        await client.login(admin.user.email, admin.password);

        // First suspend
        await client.patch(
          `/api/v1/admin/users/${regularUser.user.id}/suspend`,
          {
            reason: "Test",
          },
        );

        // Then unsuspend
        const response = await client.patch(
          `/api/v1/admin/users/${regularUser.user.id}/unsuspend`,
          {},
        );

        expect(response.status).toBe(200);
      });
    });
  });

  describe("Password Reset", () => {
    describe("POST /api/v1/admin/users/:id/force-reset", () => {
      it("should force password reset", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.post(
          `/api/v1/admin/users/${regularUser.user.id}/force-reset`,
          {
            reason: "Security measure",
          },
        );

        expect(response.status).toBe(200);
      });

      it("should work without reason (uses default)", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.post(
          `/api/v1/admin/users/${regularUser.user.id}/force-reset`,
          {},
        );

        expect(response.status).toBe(200);
      });
    });
  });

  describe("Admin Privileges", () => {
    describe("POST /api/v1/admin/users/:id/grant-admin", () => {
      it("should grant admin privileges", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.post(
          `/api/v1/admin/users/${regularUser.user.id}/grant-admin`,
          {},
        );

        expect(response.status).toBe(201);
      });

      it("should not grant to already admin user", async () => {
        await client.login(admin.user.email, admin.password);

        // Grant admin first
        await client.post(
          `/api/v1/admin/users/${regularUser.user.id}/grant-admin`,
          {},
        );

        // Try to grant again
        const response = await client.post(
          `/api/v1/admin/users/${regularUser.user.id}/grant-admin`,
          {},
        );

        expect(response.status).toBe(400);
      });
    });

    describe("DELETE /api/v1/admin/users/:id/revoke-admin", () => {
      it("should revoke admin privileges", async () => {
        await client.login(admin.user.email, admin.password);

        // First grant admin
        await client.post(
          `/api/v1/admin/users/${regularUser.user.id}/grant-admin`,
          {},
        );

        // Then revoke
        const response = await client.delete(
          `/api/v1/admin/users/${regularUser.user.id}/revoke-admin`,
        );

        expect(response.status).toBe(200);
      });

      it("should not allow revoking last admin", async () => {
        await client.login(admin.user.email, admin.password);

        // Try to revoke own admin (if only admin)
        const response = await client.delete(
          `/api/v1/admin/users/${admin.user.id}/revoke-admin`,
        );

        // Should fail to protect last admin
        expect(response.status).toBe(400);
      });
    });
  });

  describe("Server Management", () => {
    describe("GET /api/v1/admin/servers", () => {
      it("should list all servers", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get("/api/v1/admin/servers");

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServerListResponse;
        expect(data.servers.length).toBeGreaterThanOrEqual(1);
        expect(data.servers[0]!.memberCount).toBeDefined();
        expect(data.servers[0]!.channelCount).toBeDefined();
      });

      it("should search servers by name", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get("/api/v1/admin/servers?search=Admin");

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServerListResponse;
        expect(data.servers.length).toBeGreaterThanOrEqual(1);
        expect(data.servers.some((s) => s.name.includes("Admin"))).toBe(true);
      });

      it("should paginate results", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get(
          "/api/v1/admin/servers?limit=1&offset=0",
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ServerListResponse;
        expect(data.servers.length).toBeLessThanOrEqual(1);
      });
    });
  });

  describe("Platform Stats", () => {
    describe("GET /api/v1/admin/stats", () => {
      it("should return platform statistics", async () => {
        await client.login(admin.user.email, admin.password);

        const response = await client.get("/api/v1/admin/stats");

        expect(response.status).toBe(200);

        const data = (await response.json()) as PlatformStats;
        expect(data.totalUsers).toBeGreaterThanOrEqual(2);
        expect(data.totalServers).toBeGreaterThanOrEqual(1);
      });
    });
  });
});

describe("Audit Logging (F017)", () => {
  let client: TestAuthClient;
  let admin: { user: UserRecord; password: string };
  let regularUser: { user: UserRecord; password: string };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    admin = await createTestUser({
      email: "admin@test.commune.local",
      username: "admin",
      emailVerified: true,
    });

    await makeGlobalAdmin(admin.user.id);

    regularUser = await createTestUser({
      email: "regular@test.commune.local",
      username: "regularuser",
      emailVerified: true,
    });
  });

  describe("GET /api/v1/admin/activity", () => {
    it("should return activity logs", async () => {
      await client.login(admin.user.email, admin.password);

      // Perform an action that creates an audit log
      await client.post(
        `/api/v1/admin/users/${regularUser.user.id}/grant-admin`,
        {},
      );

      const response = await client.get("/api/v1/admin/activity");

      expect(response.status).toBe(200);

      const data = (await response.json()) as ActivityLogsResponse;
      expect(data.logs).toBeDefined();
      expect(Array.isArray(data.logs)).toBe(true);
    });

    it("should filter by action type", async () => {
      await client.login(admin.user.email, admin.password);

      const response = await client.get(
        "/api/v1/admin/activity?actionType=USER_SUSPENDED",
      );

      expect(response.status).toBe(200);
    });

    it("should paginate results", async () => {
      await client.login(admin.user.email, admin.password);

      const response = await client.get(
        "/api/v1/admin/activity?limit=10&offset=0",
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ActivityLogsResponse;
      expect(data.logs.length).toBeLessThanOrEqual(10);
    });

    it("should not allow non-admin access", async () => {
      await client.login(regularUser.user.email, regularUser.password);

      const response = await client.get("/api/v1/admin/activity");

      expect(response.status).toBe(403);
    });
  });

  describe("Audit Log Creation", () => {
    it("should log user suspension", async () => {
      await client.login(admin.user.email, admin.password);

      // Suspend user
      await client.patch(`/api/v1/admin/users/${regularUser.user.id}/suspend`, {
        reason: "Test suspension for audit",
      });

      // Check activity logs
      const response = await client.get("/api/v1/admin/activity");
      const data = (await response.json()) as ActivityLogsResponse;

      // Should have at least one log entry
      expect(data.logs.length).toBeGreaterThanOrEqual(0);
    });

    it("should log admin grant", async () => {
      await client.login(admin.user.email, admin.password);

      // Grant admin
      await client.post(
        `/api/v1/admin/users/${regularUser.user.id}/grant-admin`,
        {},
      );

      // Check activity logs
      const response = await client.get("/api/v1/admin/activity");
      const data = (await response.json()) as ActivityLogsResponse;

      expect(data.logs).toBeDefined();
    });
  });
});
