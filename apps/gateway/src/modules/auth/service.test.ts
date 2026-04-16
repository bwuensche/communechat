/**
 * Auth Service Tests
 * Tests for authentication service including token refresh with admin flag
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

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

// Mock dependencies before importing the service
vi.mock("@commune/db", () => {
  const selectMock = vi.fn();
  return {
    db: {
      query: {
        users: {
          findFirst: vi.fn(),
        },
        globalAdmins: {
          findFirst: vi.fn(),
        },
      },
      select: selectMock,
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: "new-user-id" }]),
        }),
      }),
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
    },
    users: {},
    userCredentials: { actorId: "actorId", email: "email" },
    globalAdmins: {},
    userLoginHistory: {},
    eq: vi.fn(),
  };
});

vi.mock("../../platform/redis", () => ({
  getSession: vi.fn(),
  storeSession: vi.fn().mockResolvedValue(undefined),
  deleteSession: vi.fn().mockResolvedValue(undefined),
  invalidateAllUserSessions: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../platform/jwt", () => ({
  generateTokenPair: vi.fn(),
}));

vi.mock("../../platform/password", () => ({
  hashPassword: vi.fn().mockResolvedValue("hashedpassword"),
  verifyPassword: vi.fn().mockResolvedValue(true),
}));

vi.mock("../../platform/email", () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@commune/db";
import {
  getSession,
  storeSession,
  deleteSession,
  invalidateAllUserSessions,
} from "../../platform/redis";
import { generateTokenPair } from "../../platform/jwt";
import { verifyPassword, hashPassword } from "../../platform/password";
import {
  refreshTokens,
  changePassword,
  updateProfile,
  loginUser,
  setAuthMetricsCounter,
} from "./service";

describe("auth-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("refreshTokens", () => {
    it("should return error for invalid refresh token", async () => {
      (getSession as any).mockResolvedValue(null);

      const result = await refreshTokens("invalid-token");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });

    it("should generate tokens with userId only (no admin flag)", async () => {
      const mockSession = {
        userId: "user-id",
        deviceId: "device-123",
        createdAt: new Date().toISOString(),
      };

      const mockTokens = {
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
        expiresIn: 900,
      };

      (getSession as any).mockResolvedValue(mockSession);
      (generateTokenPair as any).mockResolvedValue(mockTokens);

      const result = await refreshTokens("valid-refresh-token");

      expect(result.ok).toBe(true);
      expect(deleteSession).toHaveBeenCalledWith(
        "valid-refresh-token",
        "user-id",
      );
      expect(generateTokenPair).toHaveBeenCalledWith("user-id");
      expect(storeSession).toHaveBeenCalled();
    });

    it("stores the NEW session BEFORE deleting the OLD one (SEC-002 TOCTOU)", async () => {
      const mockSession = {
        userId: "user-id",
        deviceId: "device-123",
        createdAt: new Date().toISOString(),
      };
      const mockTokens = {
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
        expiresIn: 900,
      };

      (getSession as any).mockResolvedValue(mockSession);
      (generateTokenPair as any).mockResolvedValue(mockTokens);

      // Capture call order — regression guard against the old TOCTOU where
      // deleteSession ran before storeSession. If storeSession throws, the
      // user must not be left without any session (ergo store-before-delete).
      const order: string[] = [];
      (storeSession as any).mockImplementation(async () => {
        order.push("storeSession");
      });
      (deleteSession as any).mockImplementation(async () => {
        order.push("deleteSession");
      });

      const result = await refreshTokens("old-refresh-token");

      expect(result.ok).toBe(true);
      expect(order).toEqual(["storeSession", "deleteSession"]);
    });

    it("still returns the new token pair even if old-session cleanup fails", async () => {
      const mockSession = {
        userId: "user-id",
        deviceId: "device-123",
        createdAt: new Date().toISOString(),
      };
      const mockTokens = {
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
        expiresIn: 900,
      };

      (getSession as any).mockResolvedValue(mockSession);
      (generateTokenPair as any).mockResolvedValue(mockTokens);
      (storeSession as any).mockResolvedValue(undefined);
      // The old-session delete is best-effort; a transient Redis hiccup
      // must NOT fail the rotation — the new session is authoritative.
      (deleteSession as any).mockRejectedValueOnce(new Error("redis flaky"));

      const result = await refreshTokens("old-refresh-token");
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.accessToken).toBe("new-access-token");
      }
    });

    it("should rotate tokens and store new session", async () => {
      const mockSession = {
        userId: "user-id",
        deviceId: "device-123",
        createdAt: new Date().toISOString(),
      };

      const mockTokens = {
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
        expiresIn: 900,
      };

      (getSession as any).mockResolvedValue(mockSession);
      (generateTokenPair as any).mockResolvedValue(mockTokens);
      (db.query.globalAdmins.findFirst as any).mockResolvedValue(null);

      const result = await refreshTokens("old-refresh-token");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.accessToken).toBe("new-access-token");
        expect(result.value.refreshToken).toBe("new-refresh-token");
      }

      // Should delete old session (passing userId to skip redundant Redis GET)
      expect(deleteSession).toHaveBeenCalledWith(
        "old-refresh-token",
        "user-id",
      );

      // Should store new session with new refresh token
      expect(storeSession).toHaveBeenCalledWith(
        "new-refresh-token",
        expect.objectContaining({
          userId: "user-id",
          deviceId: "device-123",
        }),
      );
    });
  });

  describe("changePassword", () => {
    const mockCredential = {
      actorId: "user-123",
      email: "test@example.com",
      passwordHash: "existing-argon2-hash",
      emailVerified: true,
      passwordResetRequired: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    function mockSelectCredential(result: any[] | null) {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(result ?? []),
        }),
      });
    }

    it("should return error when user is not found", async () => {
      mockSelectCredential([]);

      const result = await changePassword(
        "nonexistent-user",
        "current-hash",
        "new-hash",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_CREDENTIALS");
        expect(result.error.message).toBe("User not found");
      }
    });

    it("should return error when current password is incorrect", async () => {
      mockSelectCredential([mockCredential]);
      (verifyPassword as any).mockResolvedValue(false);

      const result = await changePassword("user-123", "wrong-hash", "new-hash");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_CREDENTIALS");
        expect(result.error.message).toBe("Current password is incorrect");
      }
      expect(verifyPassword).toHaveBeenCalledWith(
        "existing-argon2-hash",
        "wrong-hash",
      );
    });

    it("should successfully change password when current password is correct", async () => {
      mockSelectCredential([mockCredential]);
      (verifyPassword as any).mockResolvedValue(true);
      (hashPassword as any).mockResolvedValue("new-argon2-hash");

      const result = await changePassword(
        "user-123",
        "correct-hash",
        "new-hash",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.success).toBe(true);
      }

      // Verify password was checked
      expect(verifyPassword).toHaveBeenCalledWith(
        "existing-argon2-hash",
        "correct-hash",
      );

      // Verify new password was hashed
      expect(hashPassword).toHaveBeenCalledWith("new-hash");

      // Verify database was updated
      expect(db.update).toHaveBeenCalled();
    });

    it("should clear passwordResetRequired flag when changing password", async () => {
      const credWithResetRequired = {
        ...mockCredential,
        passwordResetRequired: true,
      };

      mockSelectCredential([credWithResetRequired]);
      (verifyPassword as any).mockResolvedValue(true);
      (hashPassword as any).mockResolvedValue("new-argon2-hash");

      const result = await changePassword(
        "user-123",
        "correct-hash",
        "new-hash",
      );

      expect(result.ok).toBe(true);

      // Verify the update was called (passwordResetRequired: false is set in the service)
      expect(db.update).toHaveBeenCalled();
    });

    it("should invalidate all other sessions after password change (F13)", async () => {
      mockSelectCredential([mockCredential]);
      (verifyPassword as any).mockResolvedValue(true);
      (hashPassword as any).mockResolvedValue("new-argon2-hash");

      const result = await changePassword(
        "user-123",
        "correct-hash",
        "new-hash",
        "current-refresh-token",
      );

      expect(result.ok).toBe(true);

      // Should invalidate all sessions except the current one
      expect(invalidateAllUserSessions).toHaveBeenCalledWith(
        "user-123",
        "current-refresh-token",
      );
    });

    it("should invalidate all sessions when no refresh token is provided (F13)", async () => {
      mockSelectCredential([mockCredential]);
      (verifyPassword as any).mockResolvedValue(true);
      (hashPassword as any).mockResolvedValue("new-argon2-hash");

      const result = await changePassword(
        "user-123",
        "correct-hash",
        "new-hash",
      );

      expect(result.ok).toBe(true);

      // Should invalidate all sessions (no exceptToken)
      expect(invalidateAllUserSessions).toHaveBeenCalledWith(
        "user-123",
        undefined,
      );
    });

    it("should not invalidate sessions if password verification fails", async () => {
      mockSelectCredential([mockCredential]);
      (verifyPassword as any).mockResolvedValue(false);

      const result = await changePassword("user-123", "wrong-hash", "new-hash");

      expect(result.ok).toBe(false);
      expect(invalidateAllUserSessions).not.toHaveBeenCalled();
    });
  });

  describe("changePassword — structured log emission", () => {
    const mockCredential = {
      actorId: "user-log-test",
      email: "log@example.com",
      passwordHash: "existing-hash",
      emailVerified: true,
      passwordResetRequired: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    function mockSelectCredential(result: any[] | null) {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(result ?? []),
        }),
      });
    }

    it("should emit 'Password changed' info log on successful password change", async () => {
      mockSelectCredential([mockCredential]);
      (verifyPassword as any).mockResolvedValue(true);
      (hashPassword as any).mockResolvedValue("new-argon2-hash");

      const result = await changePassword(
        "user-log-test",
        "correct-hash",
        "new-hash",
      );

      expect(result.ok).toBe(true);
      expect(mockLogger.info).toHaveBeenCalledWith(
        "Password changed",
        expect.objectContaining({ userId: "user-log-test" }),
      );
    });

    it("should NOT emit 'Password changed' log when password verification fails", async () => {
      mockSelectCredential([mockCredential]);
      (verifyPassword as any).mockResolvedValue(false);

      await changePassword("user-log-test", "wrong-hash", "new-hash");

      expect(mockLogger.info).not.toHaveBeenCalledWith(
        "Password changed",
        expect.anything(),
      );
    });
  });

  describe("loginUser — structured log emission", () => {
    function mockLoginDbSelect(rows: any[]) {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(rows),
          }),
        }),
      });
    }

    it("should emit 'Login failed' warn log when user is not found", async () => {
      mockLoginDbSelect([]);

      await loginUser("unknown@test.com", "password", "1.2.3.4");

      expect(mockLogger.warn).toHaveBeenCalledWith(
        "Login failed",
        expect.objectContaining({
          reason: "USER_NOT_FOUND",
          email: "unknown@test.com",
          ipAddress: "1.2.3.4",
        }),
      );
    });

    it("should emit 'Login failed' warn log when password is invalid", async () => {
      const mockUser = {
        id: "user-1",
        username: "test",
        displayName: "Test",
        avatarUrl: null,
        status: "online",
        customStatus: null,
        actorType: "human",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const mockCredential = {
        actorId: "user-1",
        email: "test@test.com",
        passwordHash: "hash",
        emailVerified: true,
        suspendedAt: null,
        passwordResetRequired: false,
      };

      mockLoginDbSelect([{ user: mockUser, credential: mockCredential }]);
      (verifyPassword as any).mockResolvedValue(false);

      await loginUser("test@test.com", "wrong-pass", "5.6.7.8");

      expect(mockLogger.warn).toHaveBeenCalledWith(
        "Login failed",
        expect.objectContaining({
          reason: "INVALID_PASSWORD",
        }),
      );
    });
  });

  describe("updateProfile", () => {
    const mockUser = {
      id: "user-123",
      username: "testuser",
      displayName: "Test User",
      avatarUrl: null,
      status: "online",
      customStatus: null,
      actorType: "human",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    function setupUpdateAndSelect(updatedUser: any) {
      // Mock db.update().set().where().returning() for profile update
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([updatedUser]),
          }),
        }),
      });
      // Mock db.select().from(userCredentials).where() for email fetch
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ email: "test@example.com" }]),
        }),
      });
    }

    beforeEach(() => {
      setupUpdateAndSelect(mockUser);
    });

    it("should update displayName successfully", async () => {
      const updatedUser = { ...mockUser, displayName: "New Display Name" };
      setupUpdateAndSelect(updatedUser);

      const result = await updateProfile("user-123", {
        displayName: "New Display Name",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.displayName).toBe("New Display Name");
      }
      expect(db.update).toHaveBeenCalled();
    });

    it("should update avatarUrl successfully", async () => {
      const updatedUser = {
        ...mockUser,
        avatarUrl: "https://example.com/avatar.jpg",
      };
      setupUpdateAndSelect(updatedUser);

      const result = await updateProfile("user-123", {
        avatarUrl: "https://example.com/avatar.jpg",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.avatarUrl).toBe("https://example.com/avatar.jpg");
      }
    });

    it("should update customStatus successfully", async () => {
      const updatedUser = { ...mockUser, customStatus: "Away for lunch" };
      setupUpdateAndSelect(updatedUser);

      const result = await updateProfile("user-123", {
        customStatus: "Away for lunch",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.customStatus).toBe("Away for lunch");
      }
    });

    it("should allow clearing avatarUrl with null", async () => {
      const updatedUser = { ...mockUser, avatarUrl: null };
      setupUpdateAndSelect(updatedUser);

      const result = await updateProfile("user-123", { avatarUrl: null });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.avatarUrl).toBeNull();
      }
    });

    it("should return error when user is not found", async () => {
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await updateProfile("nonexistent-user", {
        displayName: "Test",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_CREDENTIALS");
      }
    });

    it("should handle database errors gracefully", async () => {
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockRejectedValue(new Error("Database error")),
          }),
        }),
      });

      const result = await updateProfile("user-123", { displayName: "Test" });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.message).toBe("Failed to update profile");
      }
    });
  });

  describe("loginUser metrics", () => {
    const mockLoginFailuresCounter = { inc: vi.fn() };

    function mockLoginDbSelect(rows: any[]) {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(rows),
          }),
        }),
      });
    }

    beforeEach(() => {
      setAuthMetricsCounter(mockLoginFailuresCounter);
    });

    afterEach(() => {
      setAuthMetricsCounter(null as any);
    });

    it("increments auth_login_failures_total with type='USER_NOT_FOUND' on user not found", async () => {
      mockLoginDbSelect([]);

      // db.insert for recordLoginAttempt
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockResolvedValue(undefined),
      });

      const result = await loginUser("unknown@test.com", "password");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_CREDENTIALS");
      }
      expect(mockLoginFailuresCounter.inc).toHaveBeenCalledWith({
        type: "USER_NOT_FOUND",
      });
      expect(mockLoginFailuresCounter.inc).toHaveBeenCalledTimes(1);
    });

    it("increments auth_login_failures_total with type='INVALID_PASSWORD' on wrong password", async () => {
      const mockUser = {
        id: "user-1",
        username: "test",
        displayName: "Test",
        avatarUrl: null,
        status: "online",
        customStatus: null,
        actorType: "human",
        showActivityStatus: "everyone",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const mockCredential = {
        actorId: "user-1",
        email: "test@test.com",
        passwordHash: "hash",
        emailVerified: true,
        suspendedAt: null,
        passwordResetRequired: false,
      };

      mockLoginDbSelect([{ user: mockUser, credential: mockCredential }]);
      (verifyPassword as any).mockResolvedValue(false);

      // db.insert for recordLoginAttempt
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockResolvedValue(undefined),
      });

      const result = await loginUser("test@test.com", "wrong-pass");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_CREDENTIALS");
      }
      expect(mockLoginFailuresCounter.inc).toHaveBeenCalledWith({
        type: "INVALID_PASSWORD",
      });
      expect(mockLoginFailuresCounter.inc).toHaveBeenCalledTimes(1);
    });
  });
});
