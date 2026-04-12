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

// Mock argon2
const mockArgon2 = vi.hoisted(() => ({
  verify: vi.fn(),
}));
vi.mock("argon2", () => ({
  default: mockArgon2,
  ...mockArgon2,
}));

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

// Mock gateway-shared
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
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  resetRateLimit: vi.fn(),
  getCookie: vi.fn(),
  getClientIp: vi.fn().mockReturnValue("127.0.0.1"),
  REFRESH_TOKEN_COOKIE: "refresh_token",
  markPublic: () => async (c: any, next: () => Promise<void>) => {
    await next();
  },
}));

// Mock auth middleware
vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: async (_c: any, next: () => Promise<void>) => {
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

function mockLoginDbSelect(rows: any[]) {
  mockDbSelect.mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(rows),
      }),
    }),
  });
}

describe("admin authRoutes — structured log emission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

    it("should emit 'Password verification failed' error log when argon2.verify throws", async () => {
      mockLoginDbSelect([{ user: mockUser, credential: mockCredential }]);
      mockArgon2.verify.mockRejectedValue(new Error("argon2 internal error"));

      // Mock recordLoginAttempt's insert
      mockDbInsert.mockReturnValue({
        values: vi.fn().mockResolvedValue(undefined),
      });

      const app = createTestApp();
      const res = await app.request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: "some-password",
        }),
      });

      expect(res.status).toBe(401);
      expect(mockLogger.error).toHaveBeenCalledWith(
        "Password verification failed",
        expect.objectContaining({ error: expect.any(Error) }),
      );
    });

    it("should NOT emit 'Password verification failed' log when argon2.verify succeeds (returns false)", async () => {
      mockLoginDbSelect([{ user: mockUser, credential: mockCredential }]);
      mockArgon2.verify.mockResolvedValue(false);
      mockDbInsert.mockReturnValue({
        values: vi.fn().mockResolvedValue(undefined),
      });

      const app = createTestApp();
      await app.request("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@test.com",
          password: "wrong-password",
        }),
      });

      expect(mockLogger.error).not.toHaveBeenCalledWith(
        "Password verification failed",
        expect.anything(),
      );
    });
  });
});
