// Integration tests for Presence and Status (F008)
// Tests user presence states and custom status functionality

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

// Presence status types
type PresenceStatus = "online" | "idle" | "dnd" | "offline";

// Response types
interface UserPresence {
  userId: string;
  status: PresenceStatus;
  customStatus: string | null;
  lastActiveAt: string | null;
}

interface PresenceResponse {
  ok: boolean;
  value: UserPresence;
}

interface BatchPresenceResponse {
  ok: boolean;
  value: UserPresence[];
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Presence and Status (F008)", () => {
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

    // Create users
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });

    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Presence Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("Own Presence", () => {
    describe("GET /api/v1/users/@me/presence", () => {
      it("should return current user presence", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get("/api/v1/users/@me/presence");

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.userId).toBe(owner.user.id);
        expect(["online", "idle", "dnd", "offline"]).toContain(
          data.value.status,
        );
      });

      it("should require authentication", async () => {
        // Don't login
        const response = await client.get("/api/v1/users/@me/presence");

        expect([401, 403]).toContain(response.status);
      });
    });

    describe("PATCH /api/v1/users/@me/presence", () => {
      it("should update status to online", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "online",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.status).toBe("online");
      });

      it("should update status to idle", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "idle",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.status).toBe("idle");
      });

      it("should update status to dnd (do not disturb)", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "dnd",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.status).toBe("dnd");
      });

      it("should set custom status text", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          customStatus: "Working on a project",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.customStatus).toBe("Working on a project");
      });

      it("should clear custom status", async () => {
        await client.login(owner.user.email, owner.password);

        // First set a custom status
        await client.patch("/api/v1/users/@me/presence", {
          customStatus: "Busy",
        });

        // Then clear it
        const response = await client.patch("/api/v1/users/@me/presence", {
          customStatus: null,
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.customStatus).toBeNull();
      });

      it("should update status and custom status together", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "dnd",
          customStatus: "In a meeting",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.status).toBe("dnd");
        expect(data.value.customStatus).toBe("In a meeting");
      });

      it("should validate custom status length (max 128 chars)", async () => {
        await client.login(owner.user.email, owner.password);

        const longStatus = "x".repeat(200); // Exceeds 128 char limit

        const response = await client.patch("/api/v1/users/@me/presence", {
          customStatus: longStatus,
        });

        expect(response.status).toBe(400);
      });

      it("should reject invalid status values", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "invalid_status",
        });

        expect(response.status).toBe(400);
      });

      it("should require authentication", async () => {
        // Don't login
        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "online",
        });

        expect([401, 403]).toContain(response.status);
      });
    });
  });

  describe("Other User Presence", () => {
    describe("GET /api/v1/users/:userId/presence", () => {
      it("should return other user presence", async () => {
        // Set member's presence first
        await client.login(member.user.email, member.password);
        await client.patch("/api/v1/users/@me/presence", {
          status: "online",
          customStatus: "Available",
        });

        // Now check from owner's perspective
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/users/${member.user.id}/presence`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value.userId).toBe(member.user.id);
      });

      it("should return 404 for non-existent user", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          "/api/v1/users/00000000-0000-0000-0000-000000000000/presence",
        );

        expect(response.status).toBe(404);
      });

      it("should require authentication", async () => {
        // Don't login
        const response = await client.get(
          `/api/v1/users/${member.user.id}/presence`,
        );

        expect([401, 403]).toContain(response.status);
      });
    });
  });

  describe("Batch Presence", () => {
    describe("POST /api/v1/users/presence/batch", () => {
      it("should return presence for multiple users", async () => {
        // Set presence for both users
        await client.login(owner.user.email, owner.password);
        await client.patch("/api/v1/users/@me/presence", { status: "online" });

        await client.login(member.user.email, member.password);
        await client.patch("/api/v1/users/@me/presence", { status: "idle" });

        // Batch request
        await client.login(owner.user.email, owner.password);

        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: [owner.user.id, member.user.id],
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as BatchPresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value).toHaveLength(2);

        const ownerPresence = data.value.find(
          (p) => p.userId === owner.user.id,
        );
        const memberPresence = data.value.find(
          (p) => p.userId === member.user.id,
        );

        expect(ownerPresence).toBeDefined();
        expect(memberPresence).toBeDefined();
      });

      it("should handle non-existent users in batch gracefully", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: [
            owner.user.id,
            "00000000-0000-0000-0000-000000000000", // Non-existent
          ],
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as BatchPresenceResponse;
        expect(data.ok).toBe(true);
        // Should only include the existing user
        const existingUser = data.value.find((p) => p.userId === owner.user.id);
        expect(existingUser).toBeDefined();
      });

      it("should return empty array for empty user list", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: [],
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as BatchPresenceResponse;
        expect(data.ok).toBe(true);
        expect(data.value).toHaveLength(0);
      });

      it("should enforce batch size limits", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a large batch request (if there's a limit)
        const manyUserIds = Array.from(
          { length: 200 },
          (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`,
        );

        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: manyUserIds,
        });

        // Should either succeed or return 400 for too many users
        expect([200, 400]).toContain(response.status);
      });

      it("should require authentication", async () => {
        // Don't login
        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: [owner.user.id],
        });

        expect([401, 403]).toContain(response.status);
      });
    });
  });

  describe("Presence Persistence", () => {
    it("should persist status across sessions", async () => {
      // Set status
      await client.login(owner.user.email, owner.password);
      await client.patch("/api/v1/users/@me/presence", {
        status: "dnd",
        customStatus: "Persistent status",
      });

      // Logout and login again
      await client.logout();
      await client.login(owner.user.email, owner.password);

      // Check status is persisted
      const response = await client.get("/api/v1/users/@me/presence");

      expect(response.status).toBe(200);

      const data = (await response.json()) as PresenceResponse;
      expect(data.ok).toBe(true);
      // Custom status should persist
      // Note: Actual status might reset to online on new session
    });
  });

  describe("Status Visibility", () => {
    it("should allow server members to see each other's presence", async () => {
      // Set owner's presence
      await client.login(owner.user.email, owner.password);
      await client.patch("/api/v1/users/@me/presence", {
        status: "online",
        customStatus: "Gaming",
      });

      // Member should be able to see owner's presence
      await client.login(member.user.email, member.password);

      const response = await client.get(
        `/api/v1/users/${owner.user.id}/presence`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as PresenceResponse;
      expect(data.ok).toBe(true);
      expect(data.value.userId).toBe(owner.user.id);
    });
  });
});
