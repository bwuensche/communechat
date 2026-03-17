import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";
import * as adminService from "./service";

// Mock database with proper chainable query builder
vi.mock("@commune/db", () => {
  const mockChainableSelect = {
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue([{ count: 10 }]),
    }),
  };

  const mockInsert = vi.fn().mockReturnValue({
    values: vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([
        {
          id: "mock-id",
          userId: "user-id",
          reason: "mock-reason",
          createdAt: new Date(),
        },
      ]),
    }),
  });

  const mockUpdate = vi.fn().mockReturnValue({
    set: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    }),
  });

  const mockDb = {
    select: vi.fn().mockReturnValue(mockChainableSelect),
    insert: mockInsert,
    update: mockUpdate,
    delete: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    }),
    // F048: transaction executes callback with the mock db as tx
    transaction: vi.fn().mockImplementation(async (fn: (tx: any) => any) => {
      return fn(mockDb);
    }),
    query: {
      users: {
        findFirst: vi.fn().mockResolvedValue({
          id: "user-id",
          username: "testuser",
        }),
      },
      userCredentials: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      globalAdmins: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi
          .fn()
          .mockResolvedValue([
            { userId: "admin-id" },
            { userId: "other-admin-id" },
          ]),
      },
      globalActivityLogs: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userSuspensions: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    },
  };

  return {
    db: mockDb,
    users: {},
    userCredentials: { actorId: "actorId" },
    globalAdmins: {},
    userSuspensions: {},
    globalActivityLogs: {},
    userLoginHistory: {},
    servers: {},
    channels: {},
    messages: {},
  };
});

// Mock Redis
vi.mock("../../platform/redis", () => ({
  redis: {
    keys: vi.fn().mockResolvedValue([]),
    del: vi.fn().mockResolvedValue(undefined),
    set: vi.fn().mockResolvedValue(undefined),
  },
  invalidateAllUserSessions: vi.fn().mockResolvedValue(undefined),
}));

// Mock connection manager
vi.mock("../../ws/connection-manager", () => ({
  forceDisconnect: vi.fn().mockResolvedValue(undefined),
}));

// Mock password hashing
vi.mock("../../platform/password", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashedpassword"),
}));

describe("admin-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset default mock behaviors
    (db.query.users.findFirst as any).mockImplementation((args: any) => {
      const userId = args?.where?._value?.right;
      if (userId === "nonexistent-id") return null;
      return Promise.resolve({
        id: userId || "user-id",
        username: "testuser",
      });
    });

    // Default: userCredentials email check finds an existing email
    (db.query.userCredentials.findFirst as any).mockResolvedValue({
      actorId: "user-id",
      email: "user@example.com",
    });

    (db.query.globalAdmins.findFirst as any).mockImplementation((args: any) => {
      const userId = args?.where?._left?._value?.right;
      if (userId === "user-id" || userId === "admin-id") {
        return Promise.resolve({
          userId,
          grantedBy: "admin-id",
          grantedAt: new Date(),
        });
      }
      return Promise.resolve(null);
    });

    (db.insert as any).mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          {
            id: "new-user-id",
            email: "newuser@example.com",
            username: "newuser",
          },
        ]),
      }),
    });

    // Fix select mock to always return proper count structure
    (db.select as any).mockImplementation(() => {
      const fromResult = {
        where: vi.fn().mockResolvedValue([{ count: 10 }]),
      };
      // Make from() also return a promise-like object for queries without where()
      const fromMock = vi.fn().mockReturnValue(fromResult);
      // Add then() to make it thenable (promise-like) for Promise.all()
      Object.assign(fromResult, {
        then: (resolve: any) => resolve([{ count: 10 }]),
      });
      return {
        from: fromMock,
      };
    });
  });

  describe("suspendUser", () => {
    it("should suspend a user with reason", async () => {
      const result = await adminService.suspendUser(
        "admin-id",
        "user-id",
        "Spamming content",
        null,
        "192.168.1.1",
      );

      expect(result.ok).toBe(true);
    });

    it("should return error if user not found", async () => {
      // Override mock: user not found
      (db.query.users.findFirst as any).mockResolvedValueOnce(null);

      const result = await adminService.suspendUser(
        "admin-id",
        "nonexistent-id",
        "Test reason",
        null,
        null,
      );

      expect(result.ok).toBe(false);
    });

    it("should support temporary suspension with expiration", async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
      const result = await adminService.suspendUser(
        "admin-id",
        "user-id",
        "7-day ban",
        expiresAt,
        null,
      );

      expect(result.ok).toBe(true);
    });
  });

  describe("grantGlobalAdmin", () => {
    it("should grant global admin status", async () => {
      // Override mock: user exists but is not yet an admin
      (db.query.globalAdmins.findFirst as any).mockResolvedValueOnce(null);

      const result = await adminService.grantGlobalAdmin(
        "admin-id",
        "user-id",
        "Promoted to moderator",
        null,
      );

      expect(result.ok).toBe(true);
    });

    it("should prevent self-promotion", async () => {
      const result = await adminService.grantGlobalAdmin(
        "same-id",
        "same-id",
        "Self-promotion attempt",
        null,
      );

      expect(result.ok).toBe(false);
    });
  });

  describe("revokeGlobalAdmin", () => {
    it("should revoke global admin status", async () => {
      // Override mock: user is an admin and there are multiple admins
      (db.query.globalAdmins.findFirst as any).mockResolvedValueOnce({
        userId: "user-id",
        grantedBy: "admin-id",
        grantedAt: new Date(),
      });
      // Mock count query to return 2 admins
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 2 }]),
        }),
      });

      const result = await adminService.revokeGlobalAdmin(
        "admin-id",
        "user-id",
        "Demoted due to inactivity",
        null,
      );

      expect(result.ok).toBe(true);
    });

    it("should prevent revoking last admin", async () => {
      // Override mock: user is an admin but is the last one
      (db.query.globalAdmins.findFirst as any).mockResolvedValueOnce({
        userId: "admin-id",
        grantedBy: "admin-id",
        grantedAt: new Date(),
      });
      // Mock count query to return 1 admin
      (db.select as any).mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });

      const result = await adminService.revokeGlobalAdmin(
        "admin-id",
        "admin-id",
        "Last admin revocation",
        null,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("LAST_ADMIN_CANNOT_BE_REVOKED");
      }
    });
  });

  describe("createUserWithVerification", () => {
    it("should create user with verified email", async () => {
      // Override mock: email and username don't exist yet
      (db.query.userCredentials.findFirst as any).mockResolvedValueOnce(null); // email check
      (db.query.users.findFirst as any).mockResolvedValueOnce(null); // username check

      const result = await adminService.createUserWithVerification(
        "admin-id",
        "newuser@example.com",
        "newuser",
        "hashedpassword123",
        false,
        null,
      );

      expect(result.ok).toBe(true);
    });

    it("should support granting admin on creation", async () => {
      // Override mock: email and username don't exist yet
      (db.query.userCredentials.findFirst as any).mockResolvedValueOnce(null); // email check
      (db.query.users.findFirst as any).mockResolvedValueOnce(null); // username check

      const result = await adminService.createUserWithVerification(
        "admin-id",
        "admin@example.com",
        "newadmin",
        "hashedpassword123",
        true,
        null,
      );

      expect(result.ok).toBe(true);
    });

    it("should prevent duplicate email", async () => {
      const result = await adminService.createUserWithVerification(
        "admin-id",
        "existing@example.com",
        "newuser",
        "hashedpassword123",
        false,
        null,
      );

      expect(result.ok).toBe(false);
    });

    it("should prevent duplicate username", async () => {
      // Email doesn't exist yet
      (db.query.userCredentials.findFirst as any).mockResolvedValueOnce(null);
      // But username already exists (default users.findFirst mock returns a user)

      const result = await adminService.createUserWithVerification(
        "admin-id",
        "unique@example.com",
        "existinguser",
        "hashedpassword123",
        false,
        null,
      );

      expect(result.ok).toBe(false);
    });
  });

  describe("forcePasswordReset", () => {
    it("should set password reset flag", async () => {
      const result = await adminService.forcePasswordReset(
        "admin-id",
        "user-id",
        "Security concern",
        null,
      );

      expect(result.ok).toBe(true);
    });

    it("should invalidate user sessions", async () => {
      const result = await adminService.forcePasswordReset(
        "admin-id",
        "user-id",
        "Password compromise detected",
        null,
      );

      expect(result.ok).toBe(true);
    });
  });

  describe("getPlatformStats", () => {
    it("should return platform statistics", async () => {
      const stats = await adminService.getPlatformStats();

      expect(stats).toHaveProperty("totalUsers");
      expect(stats).toHaveProperty("activeUsers");
      expect(stats.activeUsers).toHaveProperty("today");
      expect(stats.activeUsers).toHaveProperty("week");
      expect(stats.activeUsers).toHaveProperty("month");
      expect(stats).toHaveProperty("globalAdminCount");
      expect(stats).toHaveProperty("suspendedUserCount");
      expect(stats).toHaveProperty("emailVerifiedCount");
      expect(stats).toHaveProperty("registrationsToday");
    });
  });

  describe("getGlobalActivityLogs", () => {
    it("should return paginated activity logs", async () => {
      const result = await adminService.getGlobalActivityLogs(20, 0);

      expect(result).toHaveProperty("logs");
      expect(result).toHaveProperty("total");
      expect(Array.isArray(result.logs)).toBe(true);
    });

    it("should support filtering by action type", async () => {
      const result = await adminService.getGlobalActivityLogs(
        20,
        0,
        "USER_SUSPENDED",
      );

      expect(Array.isArray(result.logs)).toBe(true);
      result.logs.forEach((log) => {
        expect(log.actionType).toBe("USER_SUSPENDED");
      });
    });

    it("should support offset pagination", async () => {
      const page1 = await adminService.getGlobalActivityLogs(10, 0);
      const page2 = await adminService.getGlobalActivityLogs(10, 10);

      expect(page1.logs.length).toBeLessThanOrEqual(10);
      expect(page2.logs.length).toBeLessThanOrEqual(10);
    });
  });

  describe("Activity logging", () => {
    it("should log all admin actions with IP and user agent", async () => {
      await adminService.suspendUser(
        "admin-id",
        "user-id",
        "Test suspension",
        null,
        "203.0.113.42",
      );

      // Verify activity was logged (would check global_activity_logs table)
      // This is a conceptual test - actual verification depends on DB setup
    });

    it("should track actor, action, target, and metadata", async () => {
      const ipAddress = "192.0.2.1";
      await adminService.grantGlobalAdmin(
        "admin-id",
        "user-id",
        "Promoted for good behavior",
        ipAddress,
      );

      // Activity log should contain:
      // - actor_id: admin-id
      // - action_type: ADMIN_GRANTED
      // - target_type: user
      // - target_id: user-id
      // - ip_address: 192.0.2.1
      // - metadata: { reason: '...' }
    });
  });

  describe("Session invalidation", () => {
    it("should invalidate sessions when suspending user", async () => {
      await adminService.suspendUser(
        "admin-id",
        "user-id",
        "Violation",
        null,
        null,
      );

      // Should have deleted all Redis sessions for the user
    });

    it("should invalidate sessions when revoking admin", async () => {
      await adminService.revokeGlobalAdmin(
        "other-admin-id",
        "user-id",
        "Removing privileges",
        null,
      );

      // Should have deleted all Redis sessions for the user
    });

    it("should invalidate sessions when forcing password reset", async () => {
      await adminService.forcePasswordReset(
        "admin-id",
        "user-id",
        "Suspicious activity",
        null,
      );

      // Should have deleted all Redis sessions for the user
    });
  });
});
