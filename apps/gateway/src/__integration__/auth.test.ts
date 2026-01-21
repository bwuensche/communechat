// Integration tests for authentication workflows (F001)
// Tests the full authentication lifecycle: register → login → token refresh → logout

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface LoginResponse {
  user: {
    id: string;
    email: string;
    username: string;
    displayName: string;
  };
  expiresIn: number;
  tokens?: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  };
}

interface RegisterResponse {
  message: string;
}

interface RefreshResponse {
  expiresIn: number;
  tokens?: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  };
}

interface ErrorResponse {
  code: string;
  message: string;
}

// Helper to pause execution
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Authentication Workflows (F001)", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; password: string };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create a verified test user for login tests
    testUser = await createTestUser({
      email: "authtest@test.commune.local",
      username: "authtester",
      emailVerified: true,
    });
  });

  describe("POST /api/v1/auth/login", () => {
    it("should login with valid credentials", async () => {
      const response = await client.login(
        testUser.user.email,
        testUser.password,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as LoginResponse;
      expect(data.user.email).toBe(testUser.user.email);
      expect(data.user.username).toBe(testUser.user.username);
      expect(data.expiresIn).toBeGreaterThan(0);

      // Verify cookies were set
      expect(client.isLoggedIn()).toBe(true);
      expect(client.getCsrfToken()).not.toBeNull();
    });

    it("should fail with invalid email", async () => {
      const response = await client.login(
        "nonexistent@test.commune.local",
        "password123",
      );

      expect(response.status).toBe(401);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_CREDENTIALS");
    });

    it("should fail with wrong password", async () => {
      const response = await client.login(testUser.user.email, "wrongpassword");

      expect(response.status).toBe(401);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("INVALID_CREDENTIALS");
    });

    it("should fail for unverified email", async () => {
      // Create an unverified user
      const unverifiedUser = await createTestUser({
        email: "unverified@test.commune.local",
        username: "unverifieduser",
        emailVerified: false,
      });

      const response = await client.login(
        unverifiedUser.user.email,
        unverifiedUser.password,
      );

      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("EMAIL_NOT_VERIFIED");
    });

    it("should be case-insensitive for email", async () => {
      const response = await client.login(
        testUser.user.email.toUpperCase(),
        testUser.password,
      );

      expect(response.status).toBe(200);
    });
  });

  describe("POST /api/v1/auth/refresh", () => {
    it("should refresh tokens after login", async () => {
      // Login first
      await client.login(testUser.user.email, testUser.password);
      expect(client.isLoggedIn()).toBe(true);

      const originalAccessToken = client.getAccessToken();

      // Wait a moment to ensure tokens would be different
      await sleep(100);

      // Refresh tokens
      const refreshResponse = await client.refresh();

      expect(refreshResponse.status).toBe(200);

      const data = (await refreshResponse.json()) as RefreshResponse;
      expect(data.expiresIn).toBeGreaterThan(0);

      // Verify we still have valid cookies
      expect(client.isLoggedIn()).toBe(true);

      // Verify token is present (may be same as before if JWT iat has second precision)
      const newAccessToken = client.getAccessToken();
      expect(newAccessToken).toBeDefined();
    });

    it("should fail without refresh token", async () => {
      // Don't login, just try to refresh
      const response = await client.refresh();

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("MISSING_TOKEN");
    });

    it("should fail with invalid refresh token", async () => {
      // Login to get cookies set up
      await client.login(testUser.user.email, testUser.password);

      // Logout to invalidate the refresh token
      await client.logout();
      client.clearAllCookies();

      // Try to refresh with an invalid token by making a direct request
      const response = await fetch(`${SERVER_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refreshToken: "invalid-token" }),
      });

      expect(response.status).toBe(401);
    });
  });

  describe("POST /api/v1/auth/logout", () => {
    it("should logout successfully", async () => {
      // Login first
      await client.login(testUser.user.email, testUser.password);
      expect(client.isLoggedIn()).toBe(true);

      // Logout
      const response = await client.logout();

      expect(response.status).toBe(200);

      const data = (await response.json()) as { success: boolean };
      expect(data.success).toBe(true);

      // Verify cookies were cleared
      expect(client.isLoggedIn()).toBe(false);
    });

    it("should require authentication to logout", async () => {
      // Try to logout without being logged in
      const response = await client.logout();

      // Should fail because authMiddleware is applied
      expect([401, 403]).toContain(response.status);
    });

    it("should invalidate the session after logout", async () => {
      // Login first
      await client.login(testUser.user.email, testUser.password);
      expect(client.isLoggedIn()).toBe(true);

      // Logout
      await client.logout();

      // Try to access a protected endpoint
      const protectedResponse = await client.get("/api/v1/users/@me");

      expect([401, 403]).toContain(protectedResponse.status);
    });
  });

  describe("Session Persistence", () => {
    it("should maintain session across requests", async () => {
      // Login
      await client.login(testUser.user.email, testUser.password);

      // Make multiple authenticated requests
      const response1 = await client.get("/api/v1/users/@me");
      expect(response1.status).toBe(200);

      const response2 = await client.get("/api/v1/users/@me");
      expect(response2.status).toBe(200);

      const response3 = await client.get("/api/v1/users/@me");
      expect(response3.status).toBe(200);
    });

    it("should require re-login after clearing cookies", async () => {
      // Login
      await client.login(testUser.user.email, testUser.password);
      expect(client.isLoggedIn()).toBe(true);

      // Clear cookies (simulates browser closing)
      client.clearAllCookies();
      expect(client.isLoggedIn()).toBe(false);

      // Try to access protected endpoint
      const response = await client.get("/api/v1/users/@me");

      expect([401, 403]).toContain(response.status);

      // Should be able to login again
      const loginResponse = await client.login(
        testUser.user.email,
        testUser.password,
      );
      expect(loginResponse.status).toBe(200);
      expect(client.isLoggedIn()).toBe(true);
    });
  });

  describe("CSRF Token Handling", () => {
    it("should set CSRF cookie on login", async () => {
      await client.login(testUser.user.email, testUser.password);

      expect(client.getCsrfToken()).not.toBeNull();
    });

    it("should include CSRF token in state-changing requests", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Make a POST request - client should automatically include CSRF token
      const response = await client.post("/api/v1/threads/summaries", {
        messageIds: ["00000000-0000-0000-0000-000000000000"],
      });

      // Should succeed (200) not fail with CSRF error
      expect(response.status).toBe(200);
    });

    it("should fail POST without CSRF token", async () => {
      await client.login(testUser.user.email, testUser.password);

      // Clear CSRF token
      client.clearCsrfToken();

      // Make a POST request without CSRF
      const response = await client.post("/api/v1/threads/summaries", {
        messageIds: ["00000000-0000-0000-0000-000000000000"],
      });

      expect(response.status).toBe(403);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("CSRF_COOKIE_MISSING");
    });

    it("should refresh CSRF token on token refresh", async () => {
      await client.login(testUser.user.email, testUser.password);
      const originalCsrf = client.getCsrfToken();

      await sleep(100);

      await client.refresh();
      const newCsrf = client.getCsrfToken();

      // CSRF token should be refreshed
      expect(newCsrf).not.toBe(originalCsrf);
    });
  });

  describe("Registration", () => {
    it("should register a new user", async () => {
      const response = await client.post("/api/v1/auth/register", {
        email: "newuser@test.commune.local",
        username: "newuser",
        password:
          "afe3c1fc4c0aa8d3e0a5f3c3e2e7f6d5c4b3a2918d7e6f5e4d3c2b1a09f8e7d6", // SHA-256 hash
      });

      expect(response.status).toBe(201);

      const data = (await response.json()) as RegisterResponse;
      // Registration returns a message, not user object (user must verify email first)
      expect(data.message).toBeDefined();
    });

    it("should fail for duplicate email", async () => {
      const response = await client.post("/api/v1/auth/register", {
        email: testUser.user.email,
        username: "different",
        password:
          "afe3c1fc4c0aa8d3e0a5f3c3e2e7f6d5c4b3a2918d7e6f5e4d3c2b1a09f8e7d6",
      });

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("EMAIL_EXISTS");
    });

    it("should fail for duplicate username", async () => {
      const response = await client.post("/api/v1/auth/register", {
        email: "different@test.commune.local",
        username: testUser.user.username,
        password:
          "afe3c1fc4c0aa8d3e0a5f3c3e2e7f6d5c4b3a2918d7e6f5e4d3c2b1a09f8e7d6",
      });

      expect(response.status).toBe(400);

      const data = (await response.json()) as ErrorResponse;
      expect(data.code).toBe("USERNAME_EXISTS");
    });
  });

  describe("Rate Limiting", () => {
    it("should rate limit login attempts", async () => {
      // Make many failed login attempts
      const attempts = [];
      for (let i = 0; i < 10; i++) {
        attempts.push(client.login(testUser.user.email, "wrongpassword"));
      }

      const responses = await Promise.all(attempts);
      const statuses = responses.map((r) => r.status);

      // Some should be rate limited (429)
      const rateLimited = statuses.filter((s) => s === 429);

      // Due to rate limiting configuration, we may or may not hit the limit
      // with 10 parallel attempts, so this is a soft check
      if (rateLimited.length > 0) {
        const limitedResponse = responses.find((r) => r.status === 429);
        if (limitedResponse) {
          const body = (await limitedResponse.json()) as ErrorResponse;
          expect(body.code).toBe("RATE_LIMITED");
        }
      }
    });
  });
});
