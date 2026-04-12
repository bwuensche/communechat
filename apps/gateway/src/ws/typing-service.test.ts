// Typing service tests — structured log emission verification

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock logger before other mocks
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@commune/utils/logger", () => ({
  getLogger: () => mockLogger,
  createLogger: () => mockLogger,
}));

// Mock Redis
const mockRedis = vi.hoisted(() => ({
  zadd: vi.fn(),
  zrange: vi.fn(),
  zrem: vi.fn(),
  zremrangebyscore: vi.fn(),
  expire: vi.fn(),
  del: vi.fn(),
  keys: vi.fn(),
}));
vi.mock("@commune/utils/redis", () => ({
  getRedis: () => mockRedis,
}));

import {
  stopTyping,
  getTypingUsers,
  removeUserFromAllTyping,
} from "./typing-service";

describe("typing-service — structured log emission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("stopTyping", () => {
    it("should emit 'Failed to parse typing entry in stopTyping' warn log for invalid JSON in Redis", async () => {
      mockRedis.zrange.mockResolvedValue(["not valid json{{{"]);

      await stopTyping("channel-1", "user-1");

      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining("Failed to parse typing entry in stopTyping"),
        expect.objectContaining({ channelId: "channel-1" }),
      );
    });

    it("should NOT emit warn log when entries are valid JSON", async () => {
      mockRedis.zrange.mockResolvedValue([
        JSON.stringify({ id: "user-1", username: "test" }),
      ]);
      mockRedis.zrem.mockResolvedValue(1);

      await stopTyping("channel-1", "user-1");

      expect(mockLogger.warn).not.toHaveBeenCalled();
    });
  });

  describe("getTypingUsers", () => {
    it("should emit 'Failed to parse typing entry in getTypingUsers' warn log for invalid JSON in Redis", async () => {
      mockRedis.zremrangebyscore.mockResolvedValue(0);
      mockRedis.zrange.mockResolvedValue(["{{broken json"]);

      await getTypingUsers("channel-2");

      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "Failed to parse typing entry in getTypingUsers",
        ),
        expect.objectContaining({ channelId: "channel-2" }),
      );
    });

    it("should return valid users and skip invalid entries", async () => {
      mockRedis.zremrangebyscore.mockResolvedValue(0);
      mockRedis.zrange.mockResolvedValue([
        JSON.stringify({ id: "user-1", username: "alice" }),
        "invalid json",
        JSON.stringify({ id: "user-2", username: "bob" }),
      ]);

      const users = await getTypingUsers("channel-2");

      expect(users).toHaveLength(2);
      expect(users[0]).toEqual({ id: "user-1", username: "alice" });
      expect(users[1]).toEqual({ id: "user-2", username: "bob" });
      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    });
  });

  describe("removeUserFromAllTyping", () => {
    it("should emit 'Failed to parse typing entry in removeUserFromAllTyping' warn log for invalid JSON", async () => {
      mockRedis.keys.mockResolvedValue(["typing:channel-3"]);
      mockRedis.zrange.mockResolvedValue(["not json at all"]);

      await removeUserFromAllTyping("user-1");

      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "Failed to parse typing entry in removeUserFromAllTyping",
        ),
        expect.objectContaining({ userId: "user-1" }),
      );
    });
  });
});
