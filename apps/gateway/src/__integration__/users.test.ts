// Integration tests for Users/Profile feature (F034)
// Tests user profile CRUD, password change, avatar upload/delete, and user search

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  truncateAllTables,
  getClientPasswordHash,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord } from "@commune/db";
import { sql } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

// Response types
interface UserData {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  status: string;
  customStatus: string | null;
  showActivityStatus: string;
  isGlobalAdmin: boolean;
  emailVerified: boolean;
  passwordResetRequired: boolean;
  suspendedAt: string | null;
  suspendedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

interface MeResponse {
  data: UserData;
}

interface ErrorResponse {
  code: string;
  message: string;
}

interface SearchResponse {
  users: Array<{
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    status: string;
  }>;
}

describe("Users/Profile (F034)", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; email: string; password: string };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    await testDb.execute(sql`SET session_replication_role = 'replica'`);
    await testDb.execute(sql.raw(`TRUNCATE TABLE "user_credentials" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "actors" CASCADE`));
    await testDb.execute(sql`SET session_replication_role = 'origin'`);
    client.clearAllCookies();

    testUser = await createTestUser({
      email: "usrprofile@test.commune.local",
      username: "usrprofile",
      emailVerified: true,
    });
  });

  // ─── GET /@me ──────────────────────────────────────────────────────

  describe("GET /api/v1/users/@me", () => {
    it("should return the authenticated user's profile", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.get("/api/v1/users/@me");
      expect(response.status).toBe(200);

      const data = (await response.json()) as MeResponse;
      expect(data.data.id).toBe(testUser.user.id);
      expect(data.data.email).toBe(testUser.email);
      expect(data.data.username).toBe("usrprofile");
      expect(data.data.displayName).toBe("usrprofile");
      expect(data.data.avatarUrl).toBeNull();
      expect(data.data.status).toBe("offline");
      expect(data.data.customStatus).toBeNull();
      expect(data.data.showActivityStatus).toBe("everyone");
      expect(data.data.isGlobalAdmin).toBe(false);
      expect(data.data.emailVerified).toBe(true);
      expect(data.data.passwordResetRequired).toBe(false);
      expect(data.data.suspendedAt).toBeNull();
      expect(data.data.suspendedUntil).toBeNull();
      expect(data.data.createdAt).toBeDefined();
      expect(data.data.updatedAt).toBeDefined();
    });

    it("should require authentication", async () => {
      const response = await client.get("/api/v1/users/@me");
      expect([401, 403]).toContain(response.status);
    });

    it("should issue a CSRF cookie if one is missing", async () => {
      await client.login(testUser.email, testUser.password);

      // Clear CSRF token only
      client.clearCsrfToken();
      expect(client.getCsrfToken()).toBeNull();

      // GET /@me should re-issue CSRF
      const response = await client.get("/api/v1/users/@me");
      expect(response.status).toBe(200);
      expect(client.getCsrfToken()).not.toBeNull();
    });
  });

  // ─── PATCH /@me ────────────────────────────────────────────────────

  describe("PATCH /api/v1/users/@me", () => {
    it("should update display name", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        displayName: "New Display Name",
      });
      expect(response.status).toBe(200);

      const data = (await response.json()) as MeResponse;
      expect(data.data.displayName).toBe("New Display Name");
      expect(data.data.id).toBe(testUser.user.id);
    });

    it("should update custom status", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        customStatus: "Working on tests",
      });
      expect(response.status).toBe(200);

      const data = (await response.json()) as MeResponse;
      expect(data.data.customStatus).toBe("Working on tests");
    });

    it("should clear custom status with null", async () => {
      await client.login(testUser.email, testUser.password);

      // Set a status first
      await client.patch("/api/v1/users/@me", {
        customStatus: "Busy",
      });

      // Clear it
      const response = await client.patch("/api/v1/users/@me", {
        customStatus: null,
      });
      expect(response.status).toBe(200);

      const data = (await response.json()) as MeResponse;
      expect(data.data.customStatus).toBeNull();
    });

    it("should update showActivityStatus", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        showActivityStatus: "nobody",
      });
      expect(response.status).toBe(200);

      const data = (await response.json()) as MeResponse;
      expect(data.data.showActivityStatus).toBe("nobody");
    });

    it("should update multiple fields at once", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        displayName: "Multi Update",
        customStatus: "All fields",
        showActivityStatus: "friends",
      });
      expect(response.status).toBe(200);

      const data = (await response.json()) as MeResponse;
      expect(data.data.displayName).toBe("Multi Update");
      expect(data.data.customStatus).toBe("All fields");
      expect(data.data.showActivityStatus).toBe("friends");
    });

    it("should reject empty update (no fields)", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {});
      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_REQUEST");
    });

    it("should reject display name that is too long", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        displayName: "x".repeat(65),
      });
      expect(response.status).toBe(400);
    });

    it("should reject display name that is empty string", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        displayName: "",
      });
      expect(response.status).toBe(400);
    });

    it("should reject custom status that is too long", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        customStatus: "x".repeat(129),
      });
      expect(response.status).toBe(400);
    });

    it("should reject invalid showActivityStatus value", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.patch("/api/v1/users/@me", {
        showActivityStatus: "invalid",
      });
      expect(response.status).toBe(400);
    });

    it("should require authentication", async () => {
      const response = await client.patch("/api/v1/users/@me", {
        displayName: "Unauthed",
      });
      expect([401, 403]).toContain(response.status);
    });

    it("should persist changes across requests", async () => {
      await client.login(testUser.email, testUser.password);

      await client.patch("/api/v1/users/@me", {
        displayName: "Persisted Name",
        customStatus: "Still here",
      });

      // Fetch again to verify persistence
      const response = await client.get("/api/v1/users/@me");
      expect(response.status).toBe(200);

      const data = (await response.json()) as MeResponse;
      expect(data.data.displayName).toBe("Persisted Name");
      expect(data.data.customStatus).toBe("Still here");
    });
  });

  // ─── POST /me/password ────────────────────────────────────────────

  describe("POST /api/v1/users/me/password", () => {
    it("should change password with correct current password", async () => {
      await client.login(testUser.email, testUser.password);

      const currentHash = getClientPasswordHash(testUser.password);
      const newHash = getClientPasswordHash("newpassword456");

      const response = await client.post("/api/v1/users/me/password", {
        currentPassword: currentHash,
        newPassword: newHash,
      });
      expect(response.status).toBe(200);

      const data = (await response.json()) as { success: boolean };
      expect(data.success).toBe(true);
    });

    it("should allow login with new password after change", async () => {
      await client.login(testUser.email, testUser.password);

      const currentHash = getClientPasswordHash(testUser.password);
      const newPassword = "newpassword456";
      const newHash = getClientPasswordHash(newPassword);

      await client.post("/api/v1/users/me/password", {
        currentPassword: currentHash,
        newPassword: newHash,
      });

      // Logout and login with new password
      await client.logout();
      client.clearAllCookies();

      const loginResponse = await client.login(testUser.email, newPassword);
      expect(loginResponse.status).toBe(200);
    });

    it("should reject login with old password after change", async () => {
      await client.login(testUser.email, testUser.password);

      const currentHash = getClientPasswordHash(testUser.password);
      const newHash = getClientPasswordHash("newpassword456");

      await client.post("/api/v1/users/me/password", {
        currentPassword: currentHash,
        newPassword: newHash,
      });

      // Logout and try old password
      await client.logout();
      client.clearAllCookies();

      const loginResponse = await client.login(
        testUser.email,
        testUser.password,
      );
      expect(loginResponse.status).toBe(401);
    });

    it("should fail with wrong current password", async () => {
      await client.login(testUser.email, testUser.password);

      const wrongHash = getClientPasswordHash("wrongpassword");
      const newHash = getClientPasswordHash("newpassword456");

      const response = await client.post("/api/v1/users/me/password", {
        currentPassword: wrongHash,
        newPassword: newHash,
      });
      // INVALID_CREDENTIALS maps to 401 via serviceError
      expect(response.status).toBe(401);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_CREDENTIALS");
    });

    it("should reject invalid hash format (not 64 chars)", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.post("/api/v1/users/me/password", {
        currentPassword: "tooshort",
        newPassword: "alsonotahash",
      });
      expect(response.status).toBe(400);
    });

    it("should require authentication", async () => {
      const currentHash = getClientPasswordHash("whatever");
      const newHash = getClientPasswordHash("newpass");

      const response = await client.post("/api/v1/users/me/password", {
        currentPassword: currentHash,
        newPassword: newHash,
      });
      expect([401, 403]).toContain(response.status);
    });
  });

  // ─── POST /@me/avatar ─────────────────────────────────────────────

  describe("POST /api/v1/users/@me/avatar", () => {
    it("should reject request without avatar file", async () => {
      await client.login(testUser.email, testUser.password);

      const formData = new FormData();
      // No avatar file added

      const response = await fetch(`${SERVER_URL}/api/v1/users/@me/avatar`, {
        method: "POST",
        headers: {
          Cookie: client.getCookieHeader(),
          "X-CSRF-Token": client.getCsrfToken() || "",
        },
        body: formData,
      });
      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_REQUEST");
    });

    it("should reject non-image file", async () => {
      await client.login(testUser.email, testUser.password);

      const formData = new FormData();
      const textFile = new File(["hello world"], "test.txt", {
        type: "text/plain",
      });
      formData.append("avatar", textFile);

      const response = await fetch(`${SERVER_URL}/api/v1/users/@me/avatar`, {
        method: "POST",
        headers: {
          Cookie: client.getCookieHeader(),
          "X-CSRF-Token": client.getCsrfToken() || "",
        },
        body: formData,
      });
      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_TYPE");
    });

    it("should require authentication", async () => {
      const formData = new FormData();
      const fakeImage = new File(["fake"], "avatar.png", {
        type: "image/png",
      });
      formData.append("avatar", fakeImage);

      const response = await fetch(`${SERVER_URL}/api/v1/users/@me/avatar`, {
        method: "POST",
        body: formData,
      });
      expect([401, 403]).toContain(response.status);
    });
  });

  // ─── DELETE /@me/avatar ────────────────────────────────────────────

  describe("DELETE /api/v1/users/@me/avatar", () => {
    it("should delete avatar and return null avatarUrl", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.delete("/api/v1/users/@me/avatar");
      expect(response.status).toBe(200);

      const data = (await response.json()) as { data: { avatarUrl: null } };
      expect(data.data.avatarUrl).toBeNull();
    });

    it("should require authentication", async () => {
      const response = await client.delete("/api/v1/users/@me/avatar");
      expect([401, 403]).toContain(response.status);
    });
  });

  // ─── GET /search ──────────────────────────────────────────────────

  describe("GET /api/v1/users/search", () => {
    let otherUser: { user: UserRecord; email: string; password: string };

    beforeEach(async () => {
      otherUser = await createTestUser({
        email: "searchable@test.commune.local",
        username: "searchableuser",
        emailVerified: true,
      });
    });

    it("should find users by partial username match", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.get(
        "/api/v1/users/search?q=searchable&limit=10",
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      expect(data.users.length).toBeGreaterThanOrEqual(1);
      expect(data.users.some((u) => u.id === otherUser.user.id)).toBe(true);
    });

    it("should exclude the current user from results", async () => {
      await client.login(testUser.email, testUser.password);

      // Search for the current user's own username
      const response = await client.get(
        "/api/v1/users/search?q=usrprofile&limit=10",
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      expect(data.users.every((u) => u.id !== testUser.user.id)).toBe(true);
    });

    it("should return empty array for no matches", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.get(
        "/api/v1/users/search?q=zzz_no_match_zzz&limit=10",
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      expect(data.users).toEqual([]);
    });

    it("should respect the limit parameter", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.get(
        "/api/v1/users/search?q=searchable&limit=1",
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as SearchResponse;
      expect(data.users.length).toBeLessThanOrEqual(1);
    });

    it("should require authentication", async () => {
      const response = await client.get("/api/v1/users/search?q=test&limit=10");
      expect([401, 403]).toContain(response.status);
    });

    it("should require the q parameter", async () => {
      await client.login(testUser.email, testUser.password);

      const response = await client.get("/api/v1/users/search?limit=10");
      expect(response.status).toBe(400);
    });
  });
});
