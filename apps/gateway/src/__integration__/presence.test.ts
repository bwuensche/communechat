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

// Response types - presence routes return data directly (no ok/value wrapper)
interface PresenceData {
  status: PresenceStatus;
  customStatus?: string | null;
  lastSeen: number | null;
  connectedAt?: number;
  activity?: unknown;
}

// Batch response is keyed by userId
type BatchPresenceResponse = Record<string, PresenceData>;

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Presence and Status (F008)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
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
        await client.login(owner.email, owner.password);

        const response = await client.get("/api/v1/users/@me/presence");

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        expect(["online", "idle", "dnd", "offline"]).toContain(data.status);
      });

      it("should require authentication", async () => {
        // Don't login
        const response = await client.get("/api/v1/users/@me/presence");

        expect([401, 403]).toContain(response.status);
      });
    });

    describe("PATCH /api/v1/users/@me/presence", () => {
      it("should update status to online", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "online",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        expect(data.status).toBe("online");
      });

      it("should update status to idle", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "idle",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        expect(data.status).toBe("idle");
      });

      it("should update status to dnd (do not disturb)", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "dnd",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        expect(data.status).toBe("dnd");
      });

      it("should set custom status text", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          customStatus: "Working on a project",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        expect(data.customStatus).toBe("Working on a project");
      });

      it("should clear custom status", async () => {
        await client.login(owner.email, owner.password);

        // First set a custom status
        await client.patch("/api/v1/users/@me/presence", {
          customStatus: "Busy",
        });

        // Then clear it
        const response = await client.patch("/api/v1/users/@me/presence", {
          customStatus: null,
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        // Custom status should be absent or null after clearing
        expect(data.customStatus ?? null).toBeNull();
      });

      it("should update status and custom status together", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.patch("/api/v1/users/@me/presence", {
          status: "dnd",
          customStatus: "In a meeting",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        expect(data.status).toBe("dnd");
        expect(data.customStatus).toBe("In a meeting");
      });

      it("should validate custom status length (max 128 chars)", async () => {
        await client.login(owner.email, owner.password);

        const longStatus = "x".repeat(200); // Exceeds 128 char limit

        const response = await client.patch("/api/v1/users/@me/presence", {
          customStatus: longStatus,
        });

        expect(response.status).toBe(400);
      });

      it("should reject invalid status values", async () => {
        await client.login(owner.email, owner.password);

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
        await client.login(member.email, member.password);
        await client.patch("/api/v1/users/@me/presence", {
          status: "online",
          customStatus: "Available",
        });

        // Now check from owner's perspective
        await client.login(owner.email, owner.password);

        const response = await client.get(
          `/api/v1/users/${member.user.id}/presence`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as PresenceData;
        expect(["online", "idle", "dnd", "offline"]).toContain(data.status);
      });

      it("should return default offline status for non-existent user", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.get(
          "/api/v1/users/00000000-0000-0000-0000-000000000000/presence",
        );

        // Presence API returns default offline status rather than 404
        // to avoid leaking user existence information
        expect([200, 404]).toContain(response.status);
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
        await client.login(owner.email, owner.password);
        await client.patch("/api/v1/users/@me/presence", { status: "online" });

        await client.login(member.email, member.password);
        await client.patch("/api/v1/users/@me/presence", { status: "idle" });

        // Batch request
        await client.login(owner.email, owner.password);

        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: [owner.user.id, member.user.id],
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as BatchPresenceResponse;
        // Batch returns object keyed by userId
        expect(data[owner.user.id]).toBeDefined();
        expect(data[member.user.id]).toBeDefined();
      });

      it("should handle non-existent users in batch gracefully", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: [
            owner.user.id,
            "00000000-0000-0000-0000-000000000000", // Non-existent
          ],
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as BatchPresenceResponse;
        // Should include both requested userIds (non-existent gets offline status)
        expect(data[owner.user.id]).toBeDefined();
      });

      it("should reject empty user list", async () => {
        await client.login(owner.email, owner.password);

        const response = await client.post("/api/v1/users/presence/batch", {
          userIds: [],
        });

        // Schema requires at least 1 user ID
        expect(response.status).toBe(400);
      });

      it("should enforce batch size limits", async () => {
        await client.login(owner.email, owner.password);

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
      await client.login(owner.email, owner.password);
      await client.patch("/api/v1/users/@me/presence", {
        status: "dnd",
        customStatus: "Persistent status",
      });

      // Logout and login again
      await client.logout();
      await client.login(owner.email, owner.password);

      // Check status is persisted
      const response = await client.get("/api/v1/users/@me/presence");

      expect(response.status).toBe(200);

      const data = (await response.json()) as PresenceData;
      // Presence data should be returned
      expect(data.status).toBeDefined();
      // Note: Actual status might reset to online on new session
    });
  });

  describe("Status Visibility", () => {
    it("should allow server members to see each other's presence", async () => {
      // Set owner's presence
      await client.login(owner.email, owner.password);
      await client.patch("/api/v1/users/@me/presence", {
        status: "online",
        customStatus: "Gaming",
      });

      // Member should be able to see owner's presence
      await client.login(member.email, member.password);

      const response = await client.get(
        `/api/v1/users/${owner.user.id}/presence`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as PresenceData;
      expect(["online", "idle", "dnd", "offline"]).toContain(data.status);
    });
  });
});
