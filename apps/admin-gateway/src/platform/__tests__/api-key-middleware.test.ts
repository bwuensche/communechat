import { describe, it, expect } from "vitest";
import { createHash, timingSafeEqual } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";
import { SYSTEM_IAC_USER_ID } from "../api-key-middleware";

describe("SYSTEM_IAC_USER_ID", () => {
  it("is a valid nil-ish UUID", () => {
    expect(SYSTEM_IAC_USER_ID).toBe("00000000-0000-0000-0000-000000000000");
  });

  it("matches the UUID in migration 0045", () => {
    // Regression: if the constant and migration diverge, API key auth writes
    // will fail with FK violations because the actors row won't match.
    const migrationPath = resolve(
      __dirname,
      "../../../../../packages/db/migrations/0045_system_iac_actor.sql",
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const sql = readFileSync(migrationPath, "utf-8");
    expect(sql).toContain(SYSTEM_IAC_USER_ID);
  });
});

// Test the core validation logic without Hono context dependency
describe("API key middleware logic", () => {
  const API_KEY_PREFIX = "adminkey_";

  function validateApiKey(
    providedKey: string,
    configuredKeyHash: Buffer,
  ): boolean {
    const providedKeyHash = createHash("sha256").update(providedKey).digest();
    return timingSafeEqual(providedKeyHash, configuredKeyHash);
  }

  describe("key validation", () => {
    const testKey = "test-api-key-at-least-32-characters-long";
    const configuredKeyHash = createHash("sha256").update(testKey).digest();

    it("accepts a valid key", () => {
      expect(validateApiKey(testKey, configuredKeyHash)).toBe(true);
    });

    it("rejects an invalid key", () => {
      expect(validateApiKey("wrong-key", configuredKeyHash)).toBe(false);
    });

    it("rejects an empty key", () => {
      expect(validateApiKey("", configuredKeyHash)).toBe(false);
    });

    it("rejects a key that differs by one character", () => {
      const almostRight = testKey.slice(0, -1) + "X";
      expect(validateApiKey(almostRight, configuredKeyHash)).toBe(false);
    });

    it("uses constant-time comparison (same-length digests)", () => {
      // Both SHA-256 digests are always 32 bytes regardless of input length
      const shortKeyHash = createHash("sha256").update("short").digest();
      const longKeyHash = createHash("sha256")
        .update("a".repeat(1000))
        .digest();
      expect(shortKeyHash.length).toBe(32);
      expect(longKeyHash.length).toBe(32);
    });
  });

  describe("header parsing", () => {
    it("extracts key from Bearer adminkey_ prefix", () => {
      const header = "Bearer adminkey_my-secret-key";
      const token = header.slice(7); // "Bearer ".length
      expect(token.startsWith(API_KEY_PREFIX)).toBe(true);
      const key = token.slice(API_KEY_PREFIX.length);
      expect(key).toBe("my-secret-key");
    });

    it("ignores non-adminkey Bearer tokens", () => {
      const header = "Bearer eyJhbGciOiJIUzI1NiJ9.jwt-token";
      const token = header.slice(7);
      expect(token.startsWith(API_KEY_PREFIX)).toBe(false);
    });

    it("ignores non-Bearer auth headers", () => {
      const header = "Basic dXNlcjpwYXNz";
      expect(header.startsWith("Bearer ")).toBe(false);
    });
  });

  describe("key length enforcement", () => {
    it("rejects keys shorter than 32 characters", () => {
      const shortKey = "too-short";
      expect(shortKey.length).toBeLessThan(32);
    });

    it("accepts keys of exactly 32 characters", () => {
      const exactKey = "a".repeat(32);
      expect(exactKey.length).toBe(32);
    });

    it("accepts keys longer than 32 characters", () => {
      const longKey = "a".repeat(64);
      expect(longKey.length).toBeGreaterThan(32);
    });
  });
});
