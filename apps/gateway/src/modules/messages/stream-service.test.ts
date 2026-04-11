// Stream service tests (F10 - deletion check during streaming)

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock Redis before importing stream-service
const mockRedis = {
  hgetall: vi.fn(),
  hset: vi.fn(),
  expire: vi.fn(),
  set: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
  eval: vi.fn(),
};

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => mockRedis,
}));

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    query: {
      messages: {
        findFirst: vi.fn(),
      },
      channels: {
        findFirst: vi.fn(),
      },
      members: {
        findFirst: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
      globalAdmins: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      memberServerPermissions: {
        findFirst: vi.fn(),
      },
      memberChannelPermissions: {
        findFirst: vi.fn(),
      },
      channelPermissionOverrides: {
        findFirst: vi.fn(),
      },
    },
  },
  messages: {
    id: "id",
    channelId: "channelId",
    authorId: "authorId",
    content: "content",
    deletedAt: "deletedAt",
  },
  channels: {
    id: "id",
    serverId: "serverId",
  },
  members: {
    serverId: "serverId",
    userId: "userId",
  },
  actors: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  globalAdmins: {
    userId: "userId",
    revokedAt: "revokedAt",
  },
  memberServerPermissions: {
    userId: "userId",
    serverId: "serverId",
    permissions: "permissions",
  },
  memberChannelPermissions: {
    userId: "userId",
    channelId: "channelId",
    serverId: "serverId",
    permissions: "permissions",
  },
  channelPermissionOverrides: {
    channelId: "channelId",
    roleId: "roleId",
  },
  eq: vi.fn(),
}));

// Mock message service (used by startStream)
vi.mock("./service", () => ({
  createMessage: vi.fn(),
  getChannelInfo: vi.fn(),
}));

// Mock pubsub
vi.mock("../../platform/pubsub", () => ({
  publishMessageEvent: vi.fn().mockResolvedValue(undefined),
}));

// Mock component validation
vi.mock("./component-validation", () => ({
  validateComponents: vi.fn().mockReturnValue({ ok: true }),
}));

import { db } from "@commune/db";
import { appendToStream, endStream } from "./stream-service";

describe("Stream Service - deletion checks (F10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("appendToStream", () => {
    it("should return MESSAGE_DELETED when message was deleted during streaming", async () => {
      // Mock Redis stream state
      mockRedis.hgetall.mockResolvedValue({
        userId: "user1",
        channelId: "channel1",
        messageId: "msg1",
        serverId: "server1",
        accumulatedContent: "hello",
        createdAt: String(Date.now()),
        lastAppendAt: String(Date.now()),
      });

      // Mock message as deleted
      (db.query.messages.findFirst as any).mockResolvedValue({
        deletedAt: new Date(),
      });

      const result = await appendToStream("stream1", "user1", " world");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_DELETED");
        expect(result.error.message).toBe(
          "Message was deleted during streaming",
        );
      }

      // Should clean up Redis state
      expect(mockRedis.del).toHaveBeenCalledWith(
        "stream:stream1",
        "stream:active:user1:channel1",
      );
    });

    it("should proceed normally when message is not deleted", async () => {
      // Mock Redis stream state
      mockRedis.hgetall.mockResolvedValue({
        userId: "user1",
        channelId: "channel1",
        messageId: "msg1",
        serverId: "server1",
        accumulatedContent: "hello",
        createdAt: String(Date.now()),
        lastAppendAt: String(Date.now()),
      });

      // Mock message as NOT deleted
      (db.query.messages.findFirst as any).mockResolvedValue({
        deletedAt: null,
      });

      // Mock successful Lua script execution
      mockRedis.eval.mockResolvedValue([11, "hello world"]);
      mockRedis.expire.mockResolvedValue(1);

      const result = await appendToStream("stream1", "user1", " world");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.totalLength).toBe(11);
      }
    });

    it("should return STREAM_NOT_FOUND when stream does not exist", async () => {
      mockRedis.hgetall.mockResolvedValue(null);

      const result = await appendToStream("stream1", "user1", " world");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("STREAM_NOT_FOUND");
      }
    });

    it("should return STREAM_FORBIDDEN for wrong user", async () => {
      mockRedis.hgetall.mockResolvedValue({
        userId: "other-user",
        channelId: "channel1",
        messageId: "msg1",
        serverId: "server1",
        accumulatedContent: "",
        createdAt: String(Date.now()),
        lastAppendAt: String(Date.now()),
      });

      const result = await appendToStream("stream1", "user1", "hello");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("STREAM_FORBIDDEN");
      }
    });
  });

  describe("endStream", () => {
    it("should return MESSAGE_DELETED when message was deleted during streaming", async () => {
      // Mock Redis stream state
      mockRedis.hgetall.mockResolvedValue({
        userId: "user1",
        channelId: "channel1",
        messageId: "msg1",
        serverId: "server1",
        accumulatedContent: "final content",
        createdAt: String(Date.now()),
        lastAppendAt: String(Date.now()),
      });

      // Mock message as deleted
      (db.query.messages.findFirst as any).mockResolvedValue({
        deletedAt: new Date(),
      });

      const result = await endStream("stream1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("MESSAGE_DELETED");
        expect(result.error.message).toBe(
          "Message was deleted during streaming",
        );
      }

      // Should clean up Redis state
      expect(mockRedis.del).toHaveBeenCalledWith(
        "stream:stream1",
        "stream:active:user1:channel1",
      );
    });

    it("should return STREAM_NOT_FOUND when stream does not exist", async () => {
      mockRedis.hgetall.mockResolvedValue(null);

      const result = await endStream("stream1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("STREAM_NOT_FOUND");
      }
    });

    it("should return STREAM_FORBIDDEN for wrong user", async () => {
      mockRedis.hgetall.mockResolvedValue({
        userId: "other-user",
        channelId: "channel1",
        messageId: "msg1",
        serverId: "server1",
        accumulatedContent: "",
        createdAt: String(Date.now()),
        lastAppendAt: String(Date.now()),
      });

      const result = await endStream("stream1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("STREAM_FORBIDDEN");
      }
    });
  });
});
