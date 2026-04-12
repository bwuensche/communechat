import { describe, it, expect } from "vitest";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  API_KEY_PREFIX,
  MIN_API_KEY_LENGTH,
  SYSTEM_IAC_USER_ID,
  validateApiKey,
} from "../api-key-middleware";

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

describe("validateApiKey", () => {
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

  it("produces fixed-length digests regardless of input length", () => {
    // Both SHA-256 digests are always 32 bytes — this is what makes
    // timingSafeEqual safe against length-leaking inside validateApiKey.
    const shortHash = createHash("sha256").update("x").digest();
    const longHash = createHash("sha256").update("x".repeat(1000)).digest();
    expect(shortHash.length).toBe(32);
    expect(longHash.length).toBe(32);
  });
});

describe("API_KEY_PREFIX", () => {
  it("extracts key from Bearer adminkey_ prefix", () => {
    const header = `Bearer ${API_KEY_PREFIX}my-secret-key`;
    const token = header.slice("Bearer ".length);
    expect(token.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(token.slice(API_KEY_PREFIX.length)).toBe("my-secret-key");
  });

  it("does not match JWT Bearer tokens", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.jwt-token";
    expect(jwt.startsWith(API_KEY_PREFIX)).toBe(false);
  });
});

describe("MIN_API_KEY_LENGTH", () => {
  it("is at least 32 characters to resist brute force", () => {
    expect(MIN_API_KEY_LENGTH).toBeGreaterThanOrEqual(32);
  });
});
