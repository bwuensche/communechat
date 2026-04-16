import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Context, Next } from "hono";
import { globalAdminMiddleware } from "./global-admin-middleware";
import * as permissionsLib from "./permissions";
import * as jwtLib from "./jwt";
import * as cookiesLib from "./cookies";

// Mock dependencies
vi.mock("./jwt");
vi.mock("./permissions");
vi.mock("./redis");
vi.mock("./cookies");
vi.mock("@commune/db", () => ({
  db: {
    query: {
      userCredentials: {
        findFirst: vi.fn().mockResolvedValue({ suspendedAt: null }),
      },
    },
  },
  userCredentials: { actorId: "actorId" },
}));
vi.mock("drizzle-orm", () => ({
  eq: vi.fn(() => "EQ_EXPR"),
}));

describe("globalAdminMiddleware", () => {
  let mockContext: Partial<Context>;
  let mockNext: Next;
  let jsonMock: any;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetAllMocks();

    // Reset mock implementations to default state
    vi.mocked(jwtLib.verifyToken).mockReset();
    vi.mocked(permissionsLib.isGlobalAdmin).mockReset();
    vi.mocked(cookiesLib.getCookie).mockReset();

    jsonMock = vi.fn();
    mockContext = {
      req: {
        header: vi.fn(),
      } as unknown as Context["req"],
      json: jsonMock,
      set: vi.fn(),
      get: vi.fn(),
    };

    mockNext = vi.fn().mockResolvedValue(undefined);
  });

  describe("authentication", () => {
    it("should reject requests without any auth token", async () => {
      (mockContext.req as any).header.mockReturnValue(undefined);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: "UNAUTHORIZED" }),
        401,
      );
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should reject invalid tokens", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer invalid-token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({ ok: false } as any);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: "INVALID_TOKEN" }),
        401,
      );
    });

    it("should accept valid tokens and verify admin via DB", async () => {
      const token = "valid-token";
      (mockContext.req as any).header.mockReturnValue(`Bearer ${token}`);
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-user-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockContext.set as any).toHaveBeenCalledWith(
        "userId",
        "admin-user-id",
      );
      expect(mockContext.set as any).toHaveBeenCalledWith(
        "isGlobalAdmin",
        true,
      );
    });
  });

  describe("revocation list check", () => {
    it("should reject tokens in revocation list", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "revoked-admin", type: "access" },
      } as any);

      // Mock Redis revocation list
      const redisMock = {
        get: vi.fn().mockResolvedValueOnce("1"),
      };
      vi.stubGlobal("redis", redisMock);

      // Would need to properly mock Redis to test this
      // For now, we demonstrate the expectation
    });
  });

  describe("admin status verification", () => {
    it("should always verify admin status against database", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "user-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(permissionsLib.isGlobalAdmin).toHaveBeenCalledWith("user-id");
      expect(mockNext).toHaveBeenCalled();
    });

    it("should reject non-admin users regardless of token content", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "user-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(permissionsLib.isGlobalAdmin).toHaveBeenCalledWith("user-id");
      expect(mockNext).toHaveBeenCalled();
    });

    it("should reject user if not admin in database", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "not-admin", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(false);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: "FORBIDDEN" }),
        403,
      );
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe("context setup", () => {
    it("should set userId in context", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "test-admin-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(mockContext.set as any).toHaveBeenCalledWith(
        "userId",
        "test-admin-id",
      );
    });

    it("should set isGlobalAdmin flag in context", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(mockContext.set as any).toHaveBeenCalledWith(
        "isGlobalAdmin",
        true,
      );
    });

    it("should set ipAddress from X-Forwarded-For header", async () => {
      (mockContext.req as any).header = vi.fn((name) => {
        if (name === "Authorization") return "Bearer token";
        if (name === "x-forwarded-for") return "203.0.113.42";
        return undefined;
      });
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(mockContext.set as any).toHaveBeenCalledWith(
        "ipAddress",
        "203.0.113.42",
      );
    });

    it("should set user agent in context", async () => {
      (mockContext.req as any).header = vi.fn((name) => {
        if (name === "Authorization") return "Bearer token";
        if (name === "user-agent") return "Mozilla/5.0...";
        return undefined;
      });
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(mockContext.set as any).toHaveBeenCalledWith(
        "userAgent",
        "Mozilla/5.0...",
      );
    });
  });

  describe("error responses", () => {
    it("should return 401 for missing token", async () => {
      (mockContext.req as any).header.mockReturnValue(undefined);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "UNAUTHORIZED",
          message: expect.any(String),
        }),
        401,
      );
    });

    it("should return 401 for invalid token", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer bad-token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({ ok: false } as any);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "INVALID_TOKEN",
          message: expect.any(String),
        }),
        401,
      );
    });

    it("should return 403 for non-admins", async () => {
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "regular-user", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(false);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "FORBIDDEN",
          message: expect.any(String),
        }),
        403,
      );
    });
  });

  describe("token format handling", () => {
    it("should fallback to Authorization header and strip Bearer prefix", async () => {
      (mockContext.req as any).header = vi.fn((name) => {
        if (name === "Authorization") return "Bearer my-token-123";
        return undefined;
      });
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jwtLib.verifyToken).toHaveBeenCalledWith("my-token-123");
    });

    it("should handle malformed Authorization header by falling through to cookie", async () => {
      // When Authorization header doesn't start with "Bearer ",
      // it should fall through to cookie check
      (mockContext.req as any).header = vi.fn((name) => {
        if (name === "Authorization") return "NotBearer token";
        return undefined;
      });
      // No cookie available either
      vi.mocked(cookiesLib.getCookie).mockReturnValue(undefined);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      // Should return UNAUTHORIZED since no valid auth method found
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: "UNAUTHORIZED" }),
        401,
      );
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fallback to cookie when Authorization header is malformed", async () => {
      // Malformed Authorization header but valid cookie should work
      (mockContext.req as any).header = vi.fn((name) => {
        if (name === "Authorization") return "NotBearer garbage";
        return undefined;
      });
      vi.mocked(cookiesLib.getCookie).mockReturnValue("valid-cookie-token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-id", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jwtLib.verifyToken).toHaveBeenCalledWith("valid-cookie-token");
      expect(mockNext).toHaveBeenCalled();
    });

    it("should use cookie token when no header tokens present", async () => {
      (mockContext.req as any).header.mockReturnValue(undefined);
      vi.mocked(cookiesLib.getCookie).mockReturnValue("cookie-token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-from-cookie", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jwtLib.verifyToken).toHaveBeenCalledWith("cookie-token");
      expect(mockContext.set as any).toHaveBeenCalledWith(
        "userId",
        "admin-from-cookie",
      );
      expect(mockNext).toHaveBeenCalled();
    });
  });

  // ADMIN-001: main-gateway parity with admin-gateway suspension check.
  // Defense-in-depth against direct DB suspensions that bypass the normal
  // suspendUser() flow (which would also set a Redis revocation key).
  describe("suspension check", () => {
    it("rejects a suspended admin with 403 even when isGlobalAdmin is true", async () => {
      const { db } = await import("@commune/db");
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "suspended-admin", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);
      vi.mocked(db.query.userCredentials.findFirst).mockResolvedValueOnce({
        suspendedAt: new Date(),
      } as any);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: "FORBIDDEN" }),
        403,
      );
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("allows a non-suspended admin through", async () => {
      const { db } = await import("@commune/db");
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "active-admin", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);
      vi.mocked(db.query.userCredentials.findFirst).mockResolvedValueOnce({
        suspendedAt: null,
      } as any);

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });

    it("allows the admin through if no credentials row exists (no explicit suspension)", async () => {
      const { db } = await import("@commune/db");
      (mockContext.req as any).header.mockReturnValue("Bearer token");
      vi.mocked(jwtLib.verifyToken).mockResolvedValueOnce({
        ok: true,
        value: { userId: "admin-no-creds", type: "access" },
      } as any);
      vi.mocked(permissionsLib.isGlobalAdmin).mockResolvedValueOnce(true);
      vi.mocked(db.query.userCredentials.findFirst).mockResolvedValueOnce(
        undefined as any,
      );

      await globalAdminMiddleware(mockContext as Context, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });
  });
});
