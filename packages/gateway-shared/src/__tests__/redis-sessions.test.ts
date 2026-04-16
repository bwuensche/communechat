/**
 * Redis Session Management Tests
 *
 * Tests for session storage, deletion, and bulk invalidation.
 * Covers F15 (session revocation bypass) fix.
 *
 * IMPORTANT: The implementation now hashes refresh tokens with SHA-256
 * before using them as Redis keys (defense-in-depth). All assertions
 * must use the hashed form of token strings.
 */

import { createHash } from "crypto";
import { describe, it, expect, beforeEach, vi } from "vitest";

/** Mirror the hashToken function from redis.ts for test assertions */
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// Pipeline mock with chainable methods + exec()
const mockPipeline = vi.hoisted(() => {
  const pipeline = {
    set: vi.fn().mockReturnThis(),
    sadd: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    del: vi.fn().mockReturnThis(),
    srem: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };
  return pipeline;
});

// Use vi.hoisted so the mock object is available when vi.mock factory runs
const mockRedis = vi.hoisted(() => ({
  set: vi.fn().mockResolvedValue("OK"),
  get: vi.fn().mockResolvedValue(null),
  del: vi.fn().mockResolvedValue(1),
  sadd: vi.fn().mockResolvedValue(1),
  srem: vi.fn().mockResolvedValue(1),
  smembers: vi.fn().mockResolvedValue([]),
  expire: vi.fn().mockResolvedValue(1),
  pipeline: vi.fn(() => mockPipeline),
  eval: vi.fn().mockResolvedValue(1),
  ttl: vi.fn().mockResolvedValue(900),
  incr: vi.fn().mockResolvedValue(1),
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
    it("should store session key and add hashed token to user-sessions SET via pipeline", async () => {
      const hashed = hashToken("refresh-token-1");

      await storeSession("refresh-token-1", testSessionData);

      // Should create a pipeline
      expect(mockRedis.pipeline).toHaveBeenCalledTimes(1);

      // Should store session:<sha256(token)> with session data
      expect(mockPipeline.set).toHaveBeenCalledWith(
        `session:${hashed}`,
        JSON.stringify(testSessionData),
        "EX",
        60 * 60 * 24 * 7, // 7 days
      );

      // Should add hashed token to user-sessions SET
      expect(mockPipeline.sadd).toHaveBeenCalledWith(
        "user-sessions:user-123",
        hashed,
      );

      // Should set TTL on the user-sessions SET
      expect(mockPipeline.expire).toHaveBeenCalledWith(
        "user-sessions:user-123",
        60 * 60 * 24 * 7,
      );

      // Pipeline should be executed
      expect(mockPipeline.exec).toHaveBeenCalledTimes(1);
    });
  });

  describe("getSession", () => {
    it("should return session data when session exists", async () => {
      const hashed = hashToken("refresh-token-1");
      mockRedis.get.mockResolvedValue(JSON.stringify(testSessionData));

      const session = await getSession("refresh-token-1");

      expect(mockRedis.get).toHaveBeenCalledWith(`session:${hashed}`);
      expect(session).toEqual(testSessionData);
    });

    it("should return null when session does not exist", async () => {
      mockRedis.get.mockResolvedValue(null);

      const session = await getSession("nonexistent-token");

      expect(session).toBeNull();
    });
  });

  describe("deleteSession", () => {
    it("should delete session key and remove hashed token from user-sessions SET via pipeline", async () => {
      const hashed = hashToken("refresh-token-1");
      // Session exists so we can look up the userId
      mockRedis.get.mockResolvedValue(JSON.stringify(testSessionData));

      await deleteSession("refresh-token-1");

      // Should read session data to get userId (uses hashed key)
      expect(mockRedis.get).toHaveBeenCalledWith(`session:${hashed}`);

      // Should create a pipeline for del + srem
      expect(mockRedis.pipeline).toHaveBeenCalledTimes(1);

      // Should delete session key via pipeline
      expect(mockPipeline.del).toHaveBeenCalledWith(`session:${hashed}`);

      // Should remove hashed token from user-sessions SET via pipeline
      expect(mockPipeline.srem).toHaveBeenCalledWith(
        "user-sessions:user-123",
        hashed,
      );

      // Pipeline should be executed
      expect(mockPipeline.exec).toHaveBeenCalledTimes(1);
    });

    it("should accept optional userId to avoid extra Redis read", async () => {
      const hashed = hashToken("refresh-token-1");

      await deleteSession("refresh-token-1", "user-456");

      // Should delete session key via pipeline
      expect(mockPipeline.del).toHaveBeenCalledWith(`session:${hashed}`);

      // Should remove hashed token from user-sessions SET using provided userId
      expect(mockPipeline.srem).toHaveBeenCalledWith(
        "user-sessions:user-456",
        hashed,
      );

      // Should NOT read session data when userId is provided
      expect(mockRedis.get).not.toHaveBeenCalled();
    });

    it("should still delete session key even if session data is not found", async () => {
      const hashed = hashToken("orphan-token");
      mockRedis.get.mockResolvedValue(null);

      await deleteSession("orphan-token");

      // Should still delete the session key via pipeline
      expect(mockPipeline.del).toHaveBeenCalledWith(`session:${hashed}`);

      // Should not call srem since we couldn't determine the userId
      expect(mockPipeline.srem).not.toHaveBeenCalled();
    });
  });

  describe("invalidateAllUserSessions", () => {
    it("should delete all session keys and the user-sessions SET", async () => {
      // smembers now returns hashed tokens (since that's what's stored)
      const hashed1 = hashToken("token-1");
      const hashed2 = hashToken("token-2");
      const hashed3 = hashToken("token-3");
      mockRedis.smembers.mockResolvedValue([hashed1, hashed2, hashed3]);

      await invalidateAllUserSessions("user-123");

      // Should fetch all hashed tokens from the SET
      expect(mockRedis.smembers).toHaveBeenCalledWith("user-sessions:user-123");

      // Should delete all session keys + the SET itself
      expect(mockRedis.del).toHaveBeenCalledWith(
        `session:${hashed1}`,
        `session:${hashed2}`,
        `session:${hashed3}`,
        "user-sessions:user-123",
      );
    });

    it("should keep the excepted token's session when exceptToken is provided", async () => {
      const hashed1 = hashToken("token-1");
      const hashed2 = hashToken("token-2");
      const hashedCurrent = hashToken("current-token");
      mockRedis.smembers.mockResolvedValue([hashed1, hashed2, hashedCurrent]);

      await invalidateAllUserSessions("user-123", "current-token");

      // Should delete all session keys EXCEPT the excepted one, plus the SET
      expect(mockRedis.del).toHaveBeenCalledWith(
        `session:${hashed1}`,
        `session:${hashed2}`,
        "user-sessions:user-123",
      );

      // Should re-add the hashed excepted token to a fresh SET
      expect(mockRedis.sadd).toHaveBeenCalledWith(
        "user-sessions:user-123",
        hashedCurrent,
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
      const hashedCurrent = hashToken("current-token");
      mockRedis.smembers.mockResolvedValue([hashedCurrent]);

      await invalidateAllUserSessions("user-123", "current-token");

      // Should only delete the SET (no other sessions to revoke)
      expect(mockRedis.del).toHaveBeenCalledWith("user-sessions:user-123");

      // Should re-add the hashed excepted token
      expect(mockRedis.sadd).toHaveBeenCalledWith(
        "user-sessions:user-123",
        hashedCurrent,
      );
    });
  });
});
