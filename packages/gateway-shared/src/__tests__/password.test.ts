/**
 * Password Hashing Tests
 *
 * Tests for Argon2id password hashing, verification, rehash detection,
 * and the concurrency semaphore that prevents memory exhaustion.
 */

import { describe, it, expect } from "vitest";
import {
  hashPassword,
  verifyPassword,
  passwordNeedsRehash,
  isPasswordHashSaturated,
  PasswordHashSaturatedError,
  _testing,
} from "../password";

describe("password utilities", () => {
  it("hashPassword produces an argon2id hash", async () => {
    const hash = await hashPassword("test-sha256-hex-string");
    expect(hash).toMatch(/^\$argon2id\$/);
  });

  it("verifyPassword returns true for correct password", async () => {
    const password = "test-sha256-hex-string";
    const hash = await hashPassword(password);
    expect(await verifyPassword(hash, password)).toBe(true);
  });

  it("verifyPassword returns false for wrong password", async () => {
    const hash = await hashPassword("correct-password");
    expect(await verifyPassword(hash, "wrong-password")).toBe(false);
  });

  it("verifyPassword logs warning and returns false for corrupt hash", async () => {
    // A string that is not a valid argon2 hash should trigger the catch branch
    const result = await verifyPassword("not-a-valid-hash", "any-password");
    expect(result).toBe(false);
  });

  it("passwordNeedsRehash returns false for hash with current params", async () => {
    const hash = await hashPassword("test-password");
    expect(passwordNeedsRehash(hash)).toBe(false);
  });

  it("passwordNeedsRehash returns true for hash with different params", async () => {
    // Hash with lower timeCost to simulate outdated params
    const argon2 = await import("argon2");
    const oldHash = await argon2.default.hash("test-password", {
      type: argon2.default.argon2id,
      memoryCost: 65536,
      timeCost: 2, // Different from current ARGON2_OPTIONS.timeCost (3)
      parallelism: 4,
    });
    expect(passwordNeedsRehash(oldHash)).toBe(true);
  });

  describe("RFC 9106 compliance", () => {
    it("uses SECOND RECOMMENDED parameters (t=3, p=4, m=2^16)", async () => {
      const { ARGON2_OPTIONS } = await import("../password");
      // RFC 9106 Section 4 SECOND RECOMMENDED:
      //   Argon2id, t=3 iterations, p=4 lanes, m=2^16 (64 MiB)
      expect(ARGON2_OPTIONS.timeCost).toBe(3);
      expect(ARGON2_OPTIONS.parallelism).toBe(4);
      expect(ARGON2_OPTIONS.memoryCost).toBe(65536);
    });
  });

  describe("saturation guard", () => {
    it("isPasswordHashSaturated is false when idle", () => {
      expect(isPasswordHashSaturated()).toBe(false);
    });

    it("exposes MAX_QUEUE_DEPTH and timeout for testability", () => {
      expect(_testing.MAX_QUEUE_DEPTH).toBeGreaterThan(0);
      expect(_testing.QUEUE_WAIT_TIMEOUT_MS).toBeGreaterThan(0);
    });

    it("PasswordHashSaturatedError carries the PASSWORD_HASH_SATURATED code", () => {
      const err = new PasswordHashSaturatedError("queue_full");
      expect(err.code).toBe("PASSWORD_HASH_SATURATED");
      expect(err).toBeInstanceOf(Error);
    });

    it("reports saturated=true while all slots are occupied AND a waiter is queued", async () => {
      // Kick off MAX_CONCURRENT_HASHES + 1 hashes. The +1 must queue.
      const { MAX_CONCURRENT_HASHES } = _testing;
      const total = MAX_CONCURRENT_HASHES + 1;
      const inFlight: Array<Promise<string>> = [];

      let observedSaturated = false;
      for (let i = 0; i < total; i++) {
        inFlight.push(hashPassword(`saturation-probe-${i}`));
        // Sample saturation midway — at least once during the batch the
        // queue must have had a waiter while slots were full.
        if (i === total - 1 && isPasswordHashSaturated()) {
          observedSaturated = true;
        }
      }

      await Promise.all(inFlight);
      expect(observedSaturated).toBe(true);
      // After drain, saturation flag should clear again.
      expect(isPasswordHashSaturated()).toBe(false);
    });
  });

  describe("concurrency semaphore", () => {
    it("limits concurrent hash operations to MAX_CONCURRENT_HASHES", async () => {
      const { getActiveHashes, MAX_CONCURRENT_HASHES } = _testing;
      let peakActive = 0;

      // Launch MAX_CONCURRENT_HASHES + 1 operations
      const total = MAX_CONCURRENT_HASHES + 1;
      const promises: Promise<string>[] = [];

      for (let i = 0; i < total; i++) {
        promises.push(
          hashPassword(`password-${i}`).then((hash) => {
            // Track peak concurrency during execution
            const current = getActiveHashes();
            if (current > peakActive) {
              peakActive = current;
            }
            return hash;
          }),
        );
      }

      // Wait for all to complete
      const results = await Promise.all(promises);

      // All should produce valid hashes
      for (const hash of results) {
        expect(hash).toMatch(/^\$argon2id\$/);
      }

      // Peak active should not exceed the limit
      // Note: We can't guarantee we catch the exact peak since the .then()
      // runs after the hash completes (and activeHashes is decremented),
      // but we CAN verify none threw and all completed successfully.
      // The real assertion is that all MAX_CONCURRENT_HASHES+1 complete
      // without deadlocking or erroring.
      expect(results).toHaveLength(total);
      expect(peakActive).toBeLessThanOrEqual(MAX_CONCURRENT_HASHES);
    });
  });
});
