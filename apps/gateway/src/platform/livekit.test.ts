// LiveKit token generation tests

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { generateLiveKitToken, getLiveKitUrl } from "./livekit";

describe("LiveKit Token Generation", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.LIVEKIT_API_SECRET = "test-secret-key-for-testing";
    process.env.LIVEKIT_URL = "ws://localhost:7880";
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("generateLiveKitToken", () => {
    it("should generate a valid JWT (3 dot-separated parts)", async () => {
      const token = await generateLiveKitToken(
        "user123",
        "TestUser",
        "channel456",
        true,
        true,
      );

      expect(token.split(".")).toHaveLength(3);
    });

    it("should generate different tokens for different users", async () => {
      const token1 = await generateLiveKitToken(
        "user1",
        "User One",
        "room1",
        true,
        true,
      );
      const token2 = await generateLiveKitToken(
        "user2",
        "User Two",
        "room1",
        true,
        true,
      );

      expect(token1).not.toBe(token2);
    });

    it("should use default API key when LIVEKIT_API_KEY is not set", async () => {
      delete process.env.LIVEKIT_API_KEY;

      const token = await generateLiveKitToken(
        "user1",
        "User",
        "room1",
        true,
        true,
      );

      // Decode JWT payload (base64url) and check iss claim
      const payload = JSON.parse(atob(token.split(".")[1]!));
      expect(payload.iss).toBe("commune-api");
    });

    it("should throw when LIVEKIT_API_SECRET is not set", async () => {
      delete process.env.LIVEKIT_API_SECRET;

      await expect(
        generateLiveKitToken("user1", "User", "room1", true, true),
      ).rejects.toThrow("LIVEKIT_API_SECRET environment variable is required");
    });
  });

  describe("getLiveKitUrl", () => {
    it("should return the LIVEKIT_URL from environment", () => {
      expect(getLiveKitUrl()).toBe("ws://localhost:7880");
    });

    it("should throw when LIVEKIT_URL is not set", () => {
      delete process.env.LIVEKIT_URL;

      expect(() => getLiveKitUrl()).toThrow(
        "LIVEKIT_URL environment variable is required",
      );
    });
  });
});
