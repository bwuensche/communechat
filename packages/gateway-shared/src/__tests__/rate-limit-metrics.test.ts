/**
 * Rate Limit Metrics Tests
 *
 * Verifies that the rate_limit_hits_total counter is incremented
 * when a rate limit is exceeded and NOT incremented for allowed requests.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mockRedis = vi.hoisted(() => ({
  incr: vi.fn(),
  ttl: vi.fn(),
  expire: vi.fn(),
}));

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => mockRedis,
}));

import { checkRateLimitGeneric, setRateLimitMetricsCounter } from "../redis";

describe("rate limit metrics", () => {
  const mockCounter = { inc: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    setRateLimitMetricsCounter(mockCounter);
  });

  afterEach(() => {
    setRateLimitMetricsCounter(null as any);
  });

  it("increments counter when rate limit exceeded", async () => {
    mockRedis.incr.mockResolvedValue(11);
    mockRedis.ttl.mockResolvedValue(60);

    const result = await checkRateLimitGeneric("192.168.1.1", "login", {
      maxAttempts: 10,
      windowSeconds: 300,
    });

    expect(result.allowed).toBe(false);
    expect(mockCounter.inc).toHaveBeenCalledTimes(1);
    expect(mockCounter.inc).toHaveBeenCalledWith({ type: "login" });
  });

  it("does not increment counter when request is allowed", async () => {
    mockRedis.incr.mockResolvedValue(3);
    mockRedis.ttl.mockResolvedValue(250);

    const result = await checkRateLimitGeneric("192.168.1.1", "login", {
      maxAttempts: 10,
      windowSeconds: 300,
    });

    expect(result.allowed).toBe(true);
    expect(mockCounter.inc).not.toHaveBeenCalled();
  });

  it("passes action name as type label", async () => {
    mockRedis.incr.mockResolvedValue(6);
    mockRedis.ttl.mockResolvedValue(120);

    await checkRateLimitGeneric("user-42", "message_send", {
      maxAttempts: 5,
      windowSeconds: 60,
    });

    expect(mockCounter.inc).toHaveBeenCalledWith({ type: "message_send" });
  });

  it("does not throw when no counter is set", async () => {
    setRateLimitMetricsCounter(null as any);
    mockRedis.incr.mockResolvedValue(100);
    mockRedis.ttl.mockResolvedValue(30);

    const result = await checkRateLimitGeneric("ip", "login", {
      maxAttempts: 5,
      windowSeconds: 60,
    });

    expect(result.allowed).toBe(false);
    // Should not throw even without a counter
  });

  it("sets expire on first request", async () => {
    mockRedis.incr.mockResolvedValue(1);
    mockRedis.ttl.mockResolvedValue(300);

    await checkRateLimitGeneric("ip", "login", {
      maxAttempts: 5,
      windowSeconds: 300,
    });

    expect(mockRedis.expire).toHaveBeenCalledWith("ratelimit:ip:login", 300);
  });

  it("does not set expire after first request", async () => {
    mockRedis.incr.mockResolvedValue(2);
    mockRedis.ttl.mockResolvedValue(250);

    await checkRateLimitGeneric("ip", "login", {
      maxAttempts: 5,
      windowSeconds: 300,
    });

    expect(mockRedis.expire).not.toHaveBeenCalled();
  });
});
