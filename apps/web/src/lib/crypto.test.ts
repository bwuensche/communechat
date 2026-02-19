import { describe, it, expect } from "vitest";
import { hashPassword, isCryptoAvailable } from "./crypto";

describe("crypto utilities", () => {
  describe("hashPassword", () => {
    it("should hash password consistently", async () => {
      const password = "test123456";
      const hash1 = await hashPassword(password);
      const hash2 = await hashPassword(password);

      expect(hash1).toBe(hash2);
    });

    it("should produce 64-character hex string", async () => {
      const password = "test123456";
      const hash = await hashPassword(password);

      expect(hash).toHaveLength(64);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it("should produce different hashes for different passwords", async () => {
      const hash1 = await hashPassword("password1");
      const hash2 = await hashPassword("password2");

      expect(hash1).not.toBe(hash2);
    });

    it("should handle empty string", async () => {
      const hash = await hashPassword("");

      expect(hash).toHaveLength(64);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it("should handle special characters", async () => {
      const password = "!@#$%^&*()_+-=[]{}|;:,.<>?";
      const hash = await hashPassword(password);

      expect(hash).toHaveLength(64);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it("should handle unicode characters", async () => {
      const password = "密码🔒";
      const hash = await hashPassword(password);

      expect(hash).toHaveLength(64);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it("should produce known hash for test vector", async () => {
      // Test vector: SHA-256 of "password"
      const password = "password";
      const expectedHash =
        "5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8";
      const hash = await hashPassword(password);

      expect(hash).toBe(expectedHash);
    });

    it("should handle long passwords", async () => {
      const password = "a".repeat(1000);
      const hash = await hashPassword(password);

      expect(hash).toHaveLength(64);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  describe("isCryptoAvailable", () => {
    it("should detect crypto availability", () => {
      const isAvailable = isCryptoAvailable();

      // In modern browsers/Node environments, Web Crypto API should be available
      expect(isAvailable).toBe(true);
    });

    it("should return boolean", () => {
      const isAvailable = isCryptoAvailable();

      expect(typeof isAvailable).toBe("boolean");
    });
  });
});
