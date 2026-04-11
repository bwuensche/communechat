/**
 * Redis Session Management Tests
 *
 * Tests for session storage, deletion, and bulk invalidation.
 * Covers F15 (session revocation bypass) fix.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// Use vi.hoisted so the mock object is available when vi.mock factory runs
const mockRedis = vi.hoisted(() => ({
  set: vi.fn().mockResolvedValue("OK"),
  get: vi.fn().mockResolvedValue(null),
  del: vi.fn().mockResolvedValue(1),
  sadd: vi.fn().mockResolvedValue(1),
  srem: vi.fn().mockResolvedValue(1),
  smembers: vi.fn().mockResolvedValue([]),
  expire: vi.fn().mockResolvedValue(1),
}));

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => mockRedis,
}));

import {
  storeSession,
  getSession,
  deleteSession,
  invalidateAllUserSessions,
  type SessionData,
} from "../redis";

describe("redis-sessions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const testSessionData: SessionData = {
    userId: "user-123",
    deviceId: "device-abc",
    createdAt: "2026-01-01T00:00:00.000Z",
  };

  describe("storeSession", () => {
    it("should store session key and add token to user-sessions SET", async () => {
      await storeSession("refresh-token-1", testSessionData);

      // Should store session:refreshToken with session data
      expect(mockRedis.set).toHaveBeenCalledWith(
        "session:refresh-token-1",
        JSON.stringify(testSessionData),
        "EX",
        60 * 60 * 24 * 7, // 7 days
      );

      // Should add refresh token to user-sessions SET
      expect(mockRedis.sadd).toHaveBeenCalledWith(
        "user-sessions:user-123",
        "refresh-token-1",
      );

      // Should set TTL on the user-sessions SET
      expect(mockRedis.expire).toHaveBeenCalledWith(
        "user-sessions:user-123",
        60 * 60 * 24 * 7,
      );
    });
  });

  describe("getSession", () => {
    it("should return session data when session exists", async () => {
      mockRedis.get.mockResolvedValue(JSON.stringify(testSessionData));

      const session = await getSession("refresh-token-1");

      expect(mockRedis.get).toHaveBeenCalledWith("session:refresh-token-1");
      expect(session).toEqual(testSessionData);
    });

    it("should return null when session does not exist", async () => {
      mockRedis.get.mockResolvedValue(null);

      const session = await getSession("nonexistent-token");

      expect(session).toBeNull();
    });
  });

  describe("deleteSession", () => {
    it("should delete session key and remove token from user-sessions SET", async () => {
      // Session exists so we can look up the userId
      mockRedis.get.mockResolvedValue(JSON.stringify(testSessionData));

      await deleteSession("refresh-token-1");

      // Should delete session key
      expect(mockRedis.del).toHaveBeenCalledWith("session:refresh-token-1");

      // Should remove token from user-sessions SET
      expect(mockRedis.srem).toHaveBeenCalledWith(
        "user-sessions:user-123",
        "refresh-token-1",
      );
    });

    it("should accept optional userId to avoid extra Redis read", async () => {
      await deleteSession("refresh-token-1", "user-456");

      // Should delete session key
      expect(mockRedis.del).toHaveBeenCalledWith("session:refresh-token-1");

      // Should remove token from user-sessions SET using provided userId
      expect(mockRedis.srem).toHaveBeenCalledWith(
        "user-sessions:user-456",
        "refresh-token-1",
      );

      // Should NOT read session data when userId is provided
      expect(mockRedis.get).not.toHaveBeenCalled();
    });

    it("should still delete session key even if session data is not found", async () => {
      mockRedis.get.mockResolvedValue(null);

      await deleteSession("orphan-token");

      // Should still delete the session key
      expect(mockRedis.del).toHaveBeenCalledWith("session:orphan-token");

      // Should not call srem since we couldn't determine the userId
      expect(mockRedis.srem).not.toHaveBeenCalled();
    });
  });

  describe("invalidateAllUserSessions", () => {
    it("should delete all session keys and the user-sessions SET", async () => {
      mockRedis.smembers.mockResolvedValue(["token-1", "token-2", "token-3"]);

      await invalidateAllUserSessions("user-123");

      // Should fetch all tokens from the SET
      expect(mockRedis.smembers).toHaveBeenCalledWith("user-sessions:user-123");

      // Should delete all session keys + the SET itself
      expect(mockRedis.del).toHaveBeenCalledWith(
        "session:token-1",
        "session:token-2",
        "session:token-3",
        "user-sessions:user-123",
      );
    });

    it("should keep the excepted token's session when exceptToken is provided", async () => {
      mockRedis.smembers.mockResolvedValue([
        "token-1",
        "token-2",
        "current-token",
      ]);

      await invalidateAllUserSessions("user-123", "current-token");

      // Should delete all session keys EXCEPT the excepted one, plus the SET
      expect(mockRedis.del).toHaveBeenCalledWith(
        "session:token-1",
        "session:token-2",
        "user-sessions:user-123",
      );

      // Should re-add the excepted token to a fresh SET
      expect(mockRedis.sadd).toHaveBeenCalledWith(
        "user-sessions:user-123",
        "current-token",
      );

      // Should set TTL on the recreated SET
      expect(mockRedis.expire).toHaveBeenCalledWith(
        "user-sessions:user-123",
        60 * 60 * 24 * 7,
      );
    });

    it("should handle empty user-sessions SET gracefully", async () => {
      mockRedis.smembers.mockResolvedValue([]);

      await invalidateAllUserSessions("user-123");

      // Should still try to clean up the SET key itself
      expect(mockRedis.del).toHaveBeenCalledWith("user-sessions:user-123");
    });

    it("should handle when only the excepted token exists", async () => {
      mockRedis.smembers.mockResolvedValue(["current-token"]);

      await invalidateAllUserSessions("user-123", "current-token");

      // Should only delete the SET (no other sessions to revoke)
      expect(mockRedis.del).toHaveBeenCalledWith("user-sessions:user-123");

      // Should re-add the excepted token
      expect(mockRedis.sadd).toHaveBeenCalledWith(
        "user-sessions:user-123",
        "current-token",
      );
    });
  });
});
