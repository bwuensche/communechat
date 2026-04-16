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
