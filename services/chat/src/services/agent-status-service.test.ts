// Agent status service tests (F042)

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock dependencies before imports
const mockRedisSet = vi.fn();
const mockRedisDel = vi.fn();

vi.mock("@commune/db", () => ({
  db: {
    query: {
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  users: {
    id: "id",
    username: "username",
  },
}));

vi.mock("@commune/utils/redis", () => ({
  getRedis: vi.fn(() => ({
    set: mockRedisSet,
    del: mockRedisDel,
  })),
}));

vi.mock("./message-service", () => ({
  getChannelInfo: vi.fn(),
}));

vi.mock("../lib/pubsub", () => ({
  publishAgentStatusUpdate: vi.fn(),
}));

vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
}));

import { db } from "@commune/db";
import * as agentStatusService from "./agent-status-service";
import { getChannelInfo } from "./message-service";
import { publishAgentStatusUpdate } from "../lib/pubsub";
import { checkMembership } from "../lib/permissions";

describe("Agent Status Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("setStatus", () => {
    it("should return INVALID_INPUT for invalid color", async () => {
      const result = await agentStatusService.setStatus(
        "channel1",
        "user1",
        "working...",
        "purple" as any,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toContain("Invalid color");
      }
    });

    it("should return INVALID_INPUT for text exceeding 200 chars", async () => {
      const longText = "x".repeat(201);
      const result = await agentStatusService.setStatus(
        "channel1",
        "user1",
        longText,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toContain("maximum length");
      }
    });

    it("should return INVALID_INPUT for non-existent user", async () => {
      (db.query.users.findFirst as any).mockResolvedValue(null);

      const result = await agentStatusService.setStatus(
        "channel1",
        "nonexistent",
        "working...",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toBe("User not found");
      }
    });

    it("should forward channel error when channel is invalid", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        username: "agent-status",
      });
      (getChannelInfo as any).mockResolvedValue({
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      });

      const result = await agentStatusService.setStatus(
        "bad-channel",
        "user1",
        "working...",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return NOT_MEMBER when user is not a server member", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        username: "agent-status",
      });
      (getChannelInfo as any).mockResolvedValue({
        ok: true,
        value: { channelId: "channel1", serverId: "server1" },
      });
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member of this server" },
      });

      const result = await agentStatusService.setStatus(
        "channel1",
        "user1",
        "working...",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should store status in Redis with TTL and publish event", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        username: "agent-status",
      });
      (getChannelInfo as any).mockResolvedValue({
        ok: true,
        value: { channelId: "channel1", serverId: "server1" },
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      mockRedisSet.mockResolvedValue("OK");
      (publishAgentStatusUpdate as any).mockResolvedValue(undefined);

      const result = await agentStatusService.setStatus(
        "channel1",
        "user1",
        "Thinking...",
        "info",
      );

      expect(result).toEqual({ ok: true });

      // Verify Redis SET with correct key, value, and TTL
      expect(mockRedisSet).toHaveBeenCalledWith(
        "agent:status:channel1:user1",
        expect.stringContaining('"text":"Thinking..."'),
        "EX",
        120,
      );
      const storedValue = JSON.parse(mockRedisSet.mock.calls[0][1]);
      expect(storedValue.text).toBe("Thinking...");
      expect(storedValue.color).toBe("info");
      expect(storedValue.updatedAt).toBeTypeOf("number");

      // Verify publish
      expect(publishAgentStatusUpdate).toHaveBeenCalledWith(
        "server1",
        "channel1",
        "user1",
        "agent-status",
        "Thinking...",
        "info",
      );
    });

    it("should delete from Redis and publish clear event when text is empty", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        username: "agent-status",
      });
      (getChannelInfo as any).mockResolvedValue({
        ok: true,
        value: { channelId: "channel1", serverId: "server1" },
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      mockRedisDel.mockResolvedValue(1);
      (publishAgentStatusUpdate as any).mockResolvedValue(undefined);

      const result = await agentStatusService.setStatus(
        "channel1",
        "user1",
        "",
      );

      expect(result).toEqual({ ok: true });

      // Should DEL, not SET
      expect(mockRedisDel).toHaveBeenCalledWith("agent:status:channel1:user1");
      expect(mockRedisSet).not.toHaveBeenCalled();

      // Should still publish (with empty text for clear)
      expect(publishAgentStatusUpdate).toHaveBeenCalledWith(
        "server1",
        "channel1",
        "user1",
        "agent-status",
        "",
        "primary",
      );
    });
  });

  describe("clearStatus", () => {
    it("should delegate to setStatus with empty text", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        username: "agent-status",
      });
      (getChannelInfo as any).mockResolvedValue({
        ok: true,
        value: { channelId: "channel1", serverId: "server1" },
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      mockRedisDel.mockResolvedValue(1);
      (publishAgentStatusUpdate as any).mockResolvedValue(undefined);

      const result = await agentStatusService.clearStatus("channel1", "user1");

      expect(result).toEqual({ ok: true });
      expect(mockRedisDel).toHaveBeenCalledWith("agent:status:channel1:user1");
      expect(mockRedisSet).not.toHaveBeenCalled();
    });
  });
});
