/**
 * Rate Limit Tests
 *
 * Verifies:
 * 1. Atomic Lua script usage (eval, not separate INCR/EXPIRE) for race-condition safety
 * 2. rate_limit_hits_total counter incremented when limit exceeded, not when allowed
 * 3. Simple rateLimit() function also uses eval
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mockRedis = vi.hoisted(() => ({
  eval: vi.fn().mockResolvedValue(1),
  ttl: vi.fn().mockResolvedValue(300),
  del: vi.fn().mockResolvedValue(1),
}));

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => mockRedis,
}));

import {
  checkRateLimitGeneric,
  rateLimit,
  setRateLimitMetricsCounter,
} from "../redis";

describe("rate limit", () => {
  const mockCounter = { inc: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    setRateLimitMetricsCounter(mockCounter);
  });

  afterEach(() => {
    setRateLimitMetricsCounter(null as any);
  });

  describe("checkRateLimitGeneric", () => {
    it("uses atomic Lua script via eval, not separate INCR/EXPIRE", async () => {
      mockRedis.eval.mockResolvedValue(1);
      mockRedis.ttl.mockResolvedValue(300);

      await checkRateLimitGeneric("192.168.1.1", "login", {
        maxAttempts: 10,
        windowSeconds: 300,
      });

      // Should call eval with the Lua script, 1 key, the rate limit key, and window
      expect(mockRedis.eval).toHaveBeenCalledTimes(1);
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('INCR'"),
        1,
        "ratelimit:192.168.1.1:login",
        300,
      );

      // Should also call ttl to get remaining time
      expect(mockRedis.ttl).toHaveBeenCalledWith("ratelimit:192.168.1.1:login");
    });

    it("increments counter when rate limit exceeded", async () => {
      mockRedis.eval.mockResolvedValue(11);
      mockRedis.ttl.mockResolvedValue(60);

      const result = await checkRateLimitGeneric("192.168.1.1", "login", {
        maxAttempts: 10,
        windowSeconds: 300,
      });

      expect(result.allowed).toBe(false);
      expect(result.remaining).toBe(0);
      expect(mockCounter.inc).toHaveBeenCalledTimes(1);
      expect(mockCounter.inc).toHaveBeenCalledWith({ type: "login" });
    });

    it("does not increment counter when request is allowed", async () => {
      mockRedis.eval.mockResolvedValue(3);
      mockRedis.ttl.mockResolvedValue(250);

      const result = await checkRateLimitGeneric("192.168.1.1", "login", {
        maxAttempts: 10,
        windowSeconds: 300,
      });

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(7);
      expect(mockCounter.inc).not.toHaveBeenCalled();
    });

    it("passes action name as type label", async () => {
      mockRedis.eval.mockResolvedValue(6);
      mockRedis.ttl.mockResolvedValue(120);

      await checkRateLimitGeneric("user-42", "message_send", {
        maxAttempts: 5,
        windowSeconds: 60,
      });

      expect(mockCounter.inc).toHaveBeenCalledWith({ type: "message_send" });
    });

    it("does not throw when no counter is set", async () => {
      setRateLimitMetricsCounter(null as any);
      mockRedis.eval.mockResolvedValue(100);
      mockRedis.ttl.mockResolvedValue(30);

      const result = await checkRateLimitGeneric("ip", "login", {
        maxAttempts: 5,
        windowSeconds: 60,
      });

      expect(result.allowed).toBe(false);
      // Should not throw even without a counter
    });

    it("returns resetIn from ttl when positive", async () => {
      mockRedis.eval.mockResolvedValue(1);
      mockRedis.ttl.mockResolvedValue(250);

      const result = await checkRateLimitGeneric("ip", "login", {
        maxAttempts: 5,
        windowSeconds: 300,
      });

      expect(result.resetIn).toBe(250);
    });

    it("falls back to windowSeconds when ttl is non-positive", async () => {
      mockRedis.eval.mockResolvedValue(1);
      mockRedis.ttl.mockResolvedValue(-1);

      const result = await checkRateLimitGeneric("ip", "login", {
        maxAttempts: 5,
        windowSeconds: 300,
      });

      expect(result.resetIn).toBe(300);
    });
  });

  describe("rateLimit (simple function)", () => {
    it("uses atomic Lua script via eval", async () => {
      mockRedis.eval.mockResolvedValue(3);

      const exceeded = await rateLimit("my-key", 5, 60);

      expect(mockRedis.eval).toHaveBeenCalledTimes(1);
      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('INCR'"),
        1,
        "my-key",
        60,
      );
      expect(exceeded).toBe(false);
    });

    it("returns true when limit is exceeded", async () => {
      mockRedis.eval.mockResolvedValue(6);

      const exceeded = await rateLimit("my-key", 5, 60);

      expect(exceeded).toBe(true);
    });

    it("returns false when at the limit boundary", async () => {
      mockRedis.eval.mockResolvedValue(5);

      const exceeded = await rateLimit("my-key", 5, 60);

      expect(exceeded).toBe(false);
    });
  });
});
