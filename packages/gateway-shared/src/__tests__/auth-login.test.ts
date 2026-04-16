/**
 * Tests for shared login helpers (auth-login.ts).
 *
 * These are the primitives extracted from the duplicated login flow during
 * the 2026-04-16 auth review. They encode three security-critical behaviors:
 *
 *   - verifyPasswordConstantTime: timing equalization when user is missing
 *     (SEC-005 / PERF-013) — unknown emails must not return faster than
 *     real verifies.
 *   - maybeRehashInBackground: opportunistic progressive rehash that SKIPS
 *     when the Argon2 semaphore is saturated (PERF-005) so background work
 *     never evicts a foreground login.
 *   - checkPerAccountLoginRateLimit: per-email credential-stuffing guard
 *     (PERF-008 / SEC-010).
 *
 * Regressions in any of these behaviors would reintroduce findings the
 * review explicitly flagged, so we lock them down with unit tests.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// Hoisted mocks for password module — we stub out the actual Argon2 calls
// so tests are fast and deterministic.
const mocks = vi.hoisted(() => ({
  hashPassword: vi.fn(),
  verifyPassword: vi.fn(),
  passwordNeedsRehash: vi.fn(),
  isPasswordHashSaturated: vi.fn(),
  checkRateLimitGeneric: vi.fn(),
}));

vi.mock("../password", () => ({
  hashPassword: mocks.hashPassword,
  verifyPassword: mocks.verifyPassword,
  passwordNeedsRehash: mocks.passwordNeedsRehash,
  isPasswordHashSaturated: mocks.isPasswordHashSaturated,
}));

vi.mock("../redis", () => ({
  checkRateLimitGeneric: mocks.checkRateLimitGeneric,
}));

vi.mock("@commune/utils/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

import {
  verifyPasswordConstantTime,
  checkPerAccountLoginRateLimit,
  maybeRehashInBackground,
} from "../auth-login";

describe("verifyPasswordConstantTime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hashPassword.mockResolvedValue("$argon2id$dummy-sentinel-hash");
    mocks.verifyPassword.mockResolvedValue(false);
  });

  it("returns false and runs a dummy verify when hash is null (SEC-005)", async () => {
    const result = await verifyPasswordConstantTime(null, "some-password");

    expect(result).toBe(false);
    // Must call verifyPassword even without a stored hash — this is the
    // whole point of timing equalization.
    expect(mocks.verifyPassword).toHaveBeenCalledTimes(1);
    expect(mocks.verifyPassword).toHaveBeenCalledWith(
      "$argon2id$dummy-sentinel-hash",
      "some-password",
    );
  });

  it("reuses the dummy hash across calls — at most one hashPassword call per process lifetime", async () => {
    // The module-level dummy hash is cached across tests, so by the time
    // this test runs the hash may already exist. The invariant we care
    // about is "dummy hash is NOT recomputed for every verify", which is
    // the same as "hashPassword is never called more than once within a
    // batch of 3 verifies".
    mocks.hashPassword.mockClear();

    await verifyPasswordConstantTime(null, "pw1");
    await verifyPasswordConstantTime(null, "pw2");
    await verifyPasswordConstantTime(null, "pw3");

    // Dummy is either already cached (0) or built once here (1) — either
    // way, never 3.
    expect(mocks.hashPassword.mock.calls.length).toBeLessThanOrEqual(1);
    expect(mocks.verifyPassword).toHaveBeenCalledTimes(3);
  });

  it("delegates to verifyPassword with the stored hash when present", async () => {
    mocks.verifyPassword.mockResolvedValue(true);

    const result = await verifyPasswordConstantTime(
      "$argon2id$real-stored-hash",
      "correct-password",
    );

    expect(result).toBe(true);
    expect(mocks.verifyPassword).toHaveBeenCalledWith(
      "$argon2id$real-stored-hash",
      "correct-password",
    );
    // Dummy hash path must NOT be entered.
    expect(mocks.hashPassword).not.toHaveBeenCalled();
  });

  it("returns false when stored-hash verify returns false", async () => {
    mocks.verifyPassword.mockResolvedValue(false);
    const result = await verifyPasswordConstantTime(
      "$argon2id$real-stored-hash",
      "wrong-password",
    );
    expect(result).toBe(false);
  });
});

describe("checkPerAccountLoginRateLimit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses the 'login_per_user' action key and a 10/15min window", async () => {
    mocks.checkRateLimitGeneric.mockResolvedValue({
      allowed: true,
      remaining: 9,
      resetIn: 900,
    });

    await checkPerAccountLoginRateLimit("alice@example.com");

    expect(mocks.checkRateLimitGeneric).toHaveBeenCalledWith(
      "alice@example.com",
      "login_per_user",
      { maxAttempts: 10, windowSeconds: 15 * 60 },
    );
  });

  it("propagates the rate-limiter result", async () => {
    mocks.checkRateLimitGeneric.mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetIn: 600,
    });

    const result = await checkPerAccountLoginRateLimit("bob@example.com");

    expect(result.allowed).toBe(false);
    expect(result.resetIn).toBe(600);
  });
});

describe("maybeRehashInBackground", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips when needsRehash returns false", () => {
    mocks.passwordNeedsRehash.mockReturnValue(false);
    mocks.isPasswordHashSaturated.mockReturnValue(false);
    const onRehash = vi.fn();

    maybeRehashInBackground({
      storedHash: "$argon2id$old-hash",
      password: "pw",
      userId: "u1",
      onRehash,
    });

    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(onRehash).not.toHaveBeenCalled();
  });

  it("skips when the semaphore is saturated (PERF-005)", () => {
    mocks.passwordNeedsRehash.mockReturnValue(true);
    mocks.isPasswordHashSaturated.mockReturnValue(true);
    const onRehash = vi.fn();

    maybeRehashInBackground({
      storedHash: "$argon2id$old-hash",
      password: "pw",
      userId: "u1",
      onRehash,
    });

    // Opportunistic work must not evict foreground login waiters.
    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(onRehash).not.toHaveBeenCalled();
  });

  it("rehashes in the background and invokes onRehash with the new hash", async () => {
    mocks.passwordNeedsRehash.mockReturnValue(true);
    mocks.isPasswordHashSaturated.mockReturnValue(false);
    mocks.hashPassword.mockResolvedValue("$argon2id$new-hash");
    const onRehash = vi.fn().mockResolvedValue(undefined);

    maybeRehashInBackground({
      storedHash: "$argon2id$old-hash",
      password: "pw",
      userId: "u1",
      onRehash,
    });

    // Give the microtask queue a chance to flush.
    await new Promise((r) => setImmediate(r));

    expect(mocks.hashPassword).toHaveBeenCalledWith("pw");
    expect(onRehash).toHaveBeenCalledWith("$argon2id$new-hash");
  });

  it("swallows onRehash failures (does not throw from caller's perspective)", async () => {
    mocks.passwordNeedsRehash.mockReturnValue(true);
    mocks.isPasswordHashSaturated.mockReturnValue(false);
    mocks.hashPassword.mockResolvedValue("$argon2id$new-hash");
    const onRehash = vi.fn().mockRejectedValue(new Error("db down"));

    // The synchronous call must not throw; the background promise
    // internally catches and logs.
    expect(() =>
      maybeRehashInBackground({
        storedHash: "$argon2id$old-hash",
        password: "pw",
        userId: "u1",
        onRehash,
      }),
    ).not.toThrow();

    await new Promise((r) => setImmediate(r));
    expect(onRehash).toHaveBeenCalled();
  });
});
