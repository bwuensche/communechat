import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, passwordNeedsRehash } from "../password";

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
});
