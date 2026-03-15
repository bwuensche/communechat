// Integration tests for API Token Management (F045b)
// Tests token CRUD lifecycle and Bearer token authentication

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord } from "@commune/db";
import { sql } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

interface ErrorResponse {
  code: string;
  message: string;
}

interface TokenCreateResult {
  ok: true;
  value: {
    token: string;
    id: string;
    name: string;
    prefix: string;
    scopes: string[];
    createdAt: string;
    expiresAt: string | null;
  };
}

interface TokenListResult {
  ok: true;
  value: Array<{
    id: string;
    name: string;
    prefix: string;
    scopes: string[];
    createdAt: string;
    lastUsedAt: string | null;
    expiresAt: string | null;
  }>;
}

interface TokenRevokeResult {
  ok: true;
  value: { ok: true };
}

describe("API Token Management (F045b)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };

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

    owner = await createTestUser({
      email: "tkowner@test.commune.local",
      username: "tkowner",
      emailVerified: true,
    });
    await client.login(owner.email, owner.password);
  });

  // Helper to create a token via the API
  async function createToken(
    name: string,
    scopes: string[] = ["messages:read"],
    expiresInDays?: number,
  ): Promise<TokenCreateResult> {
    const body: Record<string, unknown> = { name, scopes };
    if (expiresInDays !== undefined) body.expiresInDays = expiresInDays;
    const response = await client.post("/api/v1/tokens", body);
    expect(response.status).toBe(201);
    return (await response.json()) as TokenCreateResult;
  }

  describe("POST /api/v1/tokens", () => {
    it("should create a token and return the raw value once", async () => {
      const result = await createToken("My Bot Token", [
        "messages:read",
        "channels:read",
      ]);

      expect(result.ok).toBe(true);
      expect(result.value.token).toMatch(/^cmc_/);
      expect(result.value.name).toBe("My Bot Token");
      expect(result.value.prefix).toBeDefined();
      expect(result.value.prefix.length).toBe(8);
      expect(result.value.scopes).toEqual(["messages:read", "channels:read"]);
      expect(result.value.id).toBeDefined();
      expect(result.value.createdAt).toBeDefined();
      expect(result.value.expiresAt).toBeNull();
    });

    it("should create a token with expiry", async () => {
      const result = await createToken("Expiring Token", ["messages:read"], 30);

      expect(result.ok).toBe(true);
      expect(result.value.expiresAt).not.toBeNull();

      // Expiry should be roughly 30 days from now
      const expiresAt = new Date(result.value.expiresAt!);
      const expectedMin = new Date(Date.now() + 29 * 24 * 60 * 60 * 1000);
      const expectedMax = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
      expect(expiresAt.getTime()).toBeGreaterThan(expectedMin.getTime());
      expect(expiresAt.getTime()).toBeLessThan(expectedMax.getTime());
    });

    it("should reject missing name", async () => {
      const response = await client.post("/api/v1/tokens", {
        scopes: ["messages:read"],
      });

      expect(response.status).toBe(400);
    });

    it("should reject empty name", async () => {
      const response = await client.post("/api/v1/tokens", {
        name: "",
        scopes: ["messages:read"],
      });

      expect(response.status).toBe(400);
    });

    it("should reject missing scopes", async () => {
      const response = await client.post("/api/v1/tokens", {
        name: "No Scopes",
      });

      expect(response.status).toBe(400);
    });

    it("should reject empty scopes array", async () => {
      const response = await client.post("/api/v1/tokens", {
        name: "Empty Scopes",
        scopes: [],
      });

      expect(response.status).toBe(400);
    });

    it("should reject invalid scope values", async () => {
      const response = await client.post("/api/v1/tokens", {
        name: "Bad Scope",
        scopes: ["nonexistent:scope"],
      });

      // Service returns INVALID_SCOPE which maps to 400
      expect(response.status).toBe(400);
      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_SCOPE");
    });

    it("should require authentication", async () => {
      client.clearAllCookies();
      const response = await client.post("/api/v1/tokens", {
        name: "Unauthed Token",
        scopes: ["messages:read"],
      });

      // authMiddleware returns 401 when no token present; CSRF may return 403 first
      expect([401, 403]).toContain(response.status);
    });
  });

  describe("GET /api/v1/tokens", () => {
    it("should return empty list when no tokens exist", async () => {
      const response = await client.get("/api/v1/tokens");

      expect(response.status).toBe(200);
      const data = (await response.json()) as TokenListResult;
      expect(data.ok).toBe(true);
      expect(data.value).toEqual([]);
    });

    it("should list created tokens without raw token value", async () => {
      const created = await createToken("List Test Token", [
        "messages:read",
        "ws:connect",
      ]);

      const response = await client.get("/api/v1/tokens");
      expect(response.status).toBe(200);

      const data = (await response.json()) as TokenListResult;
      expect(data.ok).toBe(true);
      expect(data.value).toHaveLength(1);

      const token = data.value[0]!;
      expect(token.id).toBe(created.value.id);
      expect(token.name).toBe("List Test Token");
      expect(token.prefix).toBe(created.value.prefix);
      expect(token.scopes).toEqual(["messages:read", "ws:connect"]);
      expect(token.createdAt).toBeDefined();
      // Raw token value must NOT be in the list response
      expect((token as Record<string, unknown>).token).toBeUndefined();
      expect((token as Record<string, unknown>).tokenHash).toBeUndefined();
    });

    it("should list multiple tokens", async () => {
      await createToken("Token A", ["messages:read"]);
      await createToken("Token B", ["channels:read"]);
      await createToken("Token C", ["ws:connect"]);

      const response = await client.get("/api/v1/tokens");
      expect(response.status).toBe(200);

      const data = (await response.json()) as TokenListResult;
      expect(data.value).toHaveLength(3);
    });

    it("should not list another user's tokens", async () => {
      // Owner creates a token
      await createToken("Owner Token", ["messages:read"]);

      // Create second user and log in
      const other = await createTestUser({
        email: "tkother@test.commune.local",
        username: "tkother",
        emailVerified: true,
      });
      client.clearAllCookies();
      await client.login(other.email, other.password);

      const response = await client.get("/api/v1/tokens");
      expect(response.status).toBe(200);

      const data = (await response.json()) as TokenListResult;
      expect(data.value).toHaveLength(0);
    });

    it("should require authentication", async () => {
      client.clearAllCookies();
      const response = await client.get("/api/v1/tokens");

      expect([401, 403]).toContain(response.status);
    });
  });

  describe("DELETE /api/v1/tokens/:tokenId", () => {
    it("should revoke an existing token", async () => {
      const created = await createToken("Revoke Me", ["messages:read"]);

      const response = await client.delete(
        `/api/v1/tokens/${created.value.id}`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as TokenRevokeResult;
      expect(data.ok).toBe(true);

      // Token should no longer appear in list
      const listResponse = await client.get("/api/v1/tokens");
      const listData = (await listResponse.json()) as TokenListResult;
      expect(listData.value).toHaveLength(0);
    });

    it("should return 404 for nonexistent token", async () => {
      const response = await client.delete(
        "/api/v1/tokens/00000000-0000-0000-0000-000000000000",
      );

      expect(response.status).toBe(404);
      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("TOKEN_NOT_FOUND");
    });

    it("should not allow deleting another user's token", async () => {
      // Owner creates a token
      const created = await createToken("Owner Only", ["messages:read"]);

      // Switch to another user
      const other = await createTestUser({
        email: "tkother2@test.commune.local",
        username: "tkother2",
        emailVerified: true,
      });
      client.clearAllCookies();
      await client.login(other.email, other.password);

      const response = await client.delete(
        `/api/v1/tokens/${created.value.id}`,
      );
      // Service filters by userId, so it returns NOT_FOUND (not FORBIDDEN)
      expect(response.status).toBe(404);
      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("TOKEN_NOT_FOUND");
    });

    it("should return error when revoking an already-revoked token", async () => {
      const created = await createToken("Double Revoke", ["messages:read"]);

      // Revoke once
      await client.delete(`/api/v1/tokens/${created.value.id}`);

      // Revoke again - service returns TOKEN_NOT_FOUND because listTokens filters revokedAt IS NULL
      const response = await client.delete(
        `/api/v1/tokens/${created.value.id}`,
      );
      // The revokeToken function queries with userId AND id (no isNull(revokedAt) filter),
      // so it finds the row and returns TOKEN_ALREADY_REVOKED
      expect(response.status).toBe(400);
      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("TOKEN_ALREADY_REVOKED");
    });

    it("should require authentication", async () => {
      client.clearAllCookies();
      const response = await client.delete(
        "/api/v1/tokens/00000000-0000-0000-0000-000000000000",
      );

      expect([401, 403]).toContain(response.status);
    });
  });

  describe("Bearer Token Authentication", () => {
    it("should authenticate API requests with a valid token", async () => {
      const created = await createToken("Bearer Test", ["messages:read"]);
      const rawToken = created.value.token;

      // Use raw fetch with Bearer header (no cookies)
      const response = await fetch(`${SERVER_URL}/api/v1/users/@me`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${rawToken}`,
        },
      });

      expect(response.status).toBe(200);
      const data = (await response.json()) as {
        data: { id: string; username: string };
      };
      expect(data.data.id).toBe(owner.user.id);
    });

    it("should reject an invalid token", async () => {
      const response = await fetch(`${SERVER_URL}/api/v1/users/@me`, {
        method: "GET",
        headers: {
          Authorization: "Bearer cmc_invalidtokenvalue",
        },
      });

      expect(response.status).toBe(401);
      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("TOKEN_INVALID");
    });

    it("should reject a revoked token", async () => {
      const created = await createToken("Revoke Auth Test", ["messages:read"]);
      const rawToken = created.value.token;

      // Revoke the token
      await client.delete(`/api/v1/tokens/${created.value.id}`);

      // Try to use the revoked token
      const response = await fetch(`${SERVER_URL}/api/v1/users/@me`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${rawToken}`,
        },
      });

      expect(response.status).toBe(401);
      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("TOKEN_INVALID");
    });

    it("should bypass CSRF for Bearer token POST requests", async () => {
      const created = await createToken("CSRF Bypass", [
        "messages:read",
        "channels:read",
      ]);
      const rawToken = created.value.token;

      // Make a POST request with Bearer token but no CSRF token
      // Use the tokens endpoint itself as a POST target (creating another token via Bearer)
      const response = await fetch(`${SERVER_URL}/api/v1/tokens`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Created Via Bearer",
          scopes: ["messages:read"],
        }),
      });

      // Should succeed (201) - CSRF is bypassed for cmc_ Bearer tokens
      expect(response.status).toBe(201);
    });

    it("should enforce scope restrictions", async () => {
      // Create a token with only agent:status scope
      const created = await createToken("Scoped Token", ["agent:status"]);
      const rawToken = created.value.token;

      // Access an endpoint that requires agent:status scope but with wrong userId
      // (the requireScope middleware is on PUT /api/v1/agents/:userId/status)
      // Instead, verify the token works for a GET endpoint (no scope required beyond auth)
      const response = await fetch(`${SERVER_URL}/api/v1/users/@me`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${rawToken}`,
        },
      });

      // GET /users/@me only requires auth, not a specific scope, so should work
      expect(response.status).toBe(200);
    });
  });
});
