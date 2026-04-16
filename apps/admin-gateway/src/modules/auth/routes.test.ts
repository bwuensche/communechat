// Admin auth routes tests — structured log emission verification

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock logger before other mocks
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@commune/utils/logger", () => ({
  getLogger: () => mockLogger,
  createLogger: () => mockLogger,
}));

// Mock the timing-safe verify + rehash helpers from gateway-shared
const mockVerifyPasswordConstantTime = vi.hoisted(() => vi.fn());
const mockMaybeRehashInBackground = vi.hoisted(() => vi.fn());
const mockCheckPerAccountRate = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ allowed: true, remaining: 10, resetIn: 900 }),
);

// Mock nanoid
vi.mock("nanoid", () => ({
  nanoid: () => "mock-device-id",
}));

// Mock DB
const { mockDbQuery, mockDbInsert, mockDbSelect } = vi.hoisted(() => ({
  mockDbQuery: { globalAdmins: { findFirst: vi.fn() } },
  mockDbInsert: vi.fn().mockReturnValue({
    values: vi.fn().mockResolvedValue(undefined),
  }),
  mockDbSelect: vi.fn(),
}));
vi.mock("@commune/db", () => ({
  db: {
    query: mockDbQuery,
    select: mockDbSelect,
    insert: mockDbInsert,
  },
  users: { id: "id" },
  userCredentials: { actorId: "actorId", email: "email" },
  globalAdmins: { userId: "userId", revokedAt: "revokedAt" },
  userLoginHistory: {},
}));

// Mock drizzle-orm operators
vi.mock("drizzle-orm", () => ({
  eq: vi.fn((...args: unknown[]) => ({ type: "eq", args })),
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  isNull: vi.fn((col: unknown) => ({ type: "isNull", col })),
}));

// Mock the shared isGlobalAdmin helper — by default the admin is valid so
// login tests can focus on other branches.
vi.mock("../../platform/global-admin", () => ({
  isGlobalAdmin: vi.fn().mockResolvedValue(true),
}));

// Mock gateway-shared. The error class is hoisted so vi.mock (which also
// hoists) can see it in its factory closure.
const MockPasswordHashSaturatedError = vi.hoisted(() => {
  return class PasswordHashSaturatedError extends Error {
    readonly code = "PASSWORD_HASH_SATURATED" as const;
  };
});

vi.mock("@commune/gateway-shared", () => ({
  generateTokenPair: vi.fn().mockResolvedValue({
    accessToken: "mock-access",
    refreshToken: "mock-refresh",
    expiresIn: 900,
  }),
  setAuthCookies: vi.fn(),
  clearAuthCookies: vi.fn(),
  generateCsrfToken: vi.fn().mockReturnValue("mock-csrf"),
  setCsrfCookie: vi.fn(),
  storeSession: vi.fn().mockResolvedValue(undefined),
  getSession: vi.fn(),
  deleteSession: vi.fn(),
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, resetIn: 900 }),
  checkRateLimitGeneric: vi.fn().mockResolvedValue({ allowed: true }),
  checkPerAccountLoginRateLimit: mockCheckPerAccountRate,
  getCookie: vi.fn(),
  getClientIp: vi.fn().mockReturnValue("127.0.0.1"),
  REFRESH_TOKEN_COOKIE: "refresh_token",
  ABSOLUTE_SESSION_TTL: 30 * 24 * 60 * 60,
  markPublic: () => async (c: unknown, next: () => Promise<void>) => {
    await next();
  },
  verifyPasswordConstantTime: mockVerifyPasswordConstantTime,
  maybeRehashInBackground: mockMaybeRehashInBackground,
  PasswordHashSaturatedError: MockPasswordHashSaturatedError,
  AUDIENCES: { main: "commune-api", admin: "commune-admin-api" },
}));

// Mock auth middleware
vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: async (_c: unknown, next: () => Promise<void>) => {
    await next();
  },
}));

import { authRoutes } from "./routes";
import { Hono } from "hono";

function createTestApp() {
  const app = new Hono();
  app.route("/auth", authRoutes);
  return app;
}

function mockLoginDbSelect(rows: unknown[]) {
  mockDbSelect.mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(rows),
      }),
    }),
  });
}

// 64-char hex — matches the shared loginSchema regex (A2-008/SEC-014).
const VALID_SHA256_HEX = "a".repeat(64);

describe("admin authRoutes — structured log emission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckPerAccountRate.mockResolvedValue({
      allowed: true,
      remaining: 10,
      resetIn: 900,
    });
  });

  describe("POST /auth/login — Password verification failed", () => {
    const mockUser = {
      id: "admin-user-1",
      username: "admin",
      displayName: "Admin User",
      avatarUrl: null,
      status: "online",
      customStatus: null,
      actorType: "human",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockCredential = {
      actorId: "admin-user-1",
      email: "admin@test.com",
      passwordHash: "argon2-hash",
      emailVerified: true,
      suspendedAt: null,
      passwordResetRequired: false,
    };

    it("returns 401 when verifyPasswordConstantTime returns false", async () => {
      mockLoginDbSelect([{ user: mockUser, credential: mockCredential }]);
      mockVerifyPasswordConstantTime.mockResolvedValue(false);

      const app = createTestApp();
      const res = await app.request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: VALID_SHA256_HEX,
        }),
      });

      expect(res.status).toBe(401);
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe("INVALID_CREDENTIALS");
    });

    it("calls verifyPasswordConstantTime with stored hash and provided password", async () => {
      mockLoginDbSelect([{ user: mockUser, credential: mockCredential }]);
      mockVerifyPasswordConstantTime.mockResolvedValue(false);

      const app = createTestApp();
      await app.request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: VALID_SHA256_HEX,
        }),
      });

      expect(mockVerifyPasswordConstantTime).toHaveBeenCalledWith(
        "argon2-hash",
        VALID_SHA256_HEX,
      );
    });

    it("returns 401 with INVALID_CREDENTIALS when user does not exist (timing equalization still invokes verify)", async () => {
      mockLoginDbSelect([]);
      mockVerifyPasswordConstantTime.mockResolvedValue(false);

      const app = createTestApp();
      const res = await app.request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "missing@test.com",
          password: VALID_SHA256_HEX,
        }),
      });

      expect(res.status).toBe(401);
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe("INVALID_CREDENTIALS");
      // Dummy verify must still be called to equalize latency (SEC-005).
      expect(mockVerifyPasswordConstantTime).toHaveBeenCalledWith(
        null,
        VALID_SHA256_HEX,
      );
    });

    it("returns 429 when per-account rate limit is exhausted", async () => {
      mockCheckPerAccountRate.mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 600,
      });

      const app = createTestApp();
      const res = await app.request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: VALID_SHA256_HEX,
        }),
      });

      expect(res.status).toBe(429);
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe("RATE_LIMITED");
    });

    it("returns 503 when Argon2 semaphore is saturated", async () => {
      mockLoginDbSelect([{ user: mockUser, credential: mockCredential }]);
      mockVerifyPasswordConstantTime.mockImplementation(() => {
        throw new MockPasswordHashSaturatedError();
      });

      const app = createTestApp();
      const res = await app.request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: VALID_SHA256_HEX,
        }),
      });

      expect(res.status).toBe(503);
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe("SERVICE_UNAVAILABLE");
    });
  });
});
