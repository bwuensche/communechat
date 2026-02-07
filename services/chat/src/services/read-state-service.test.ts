// Read state service tests for Chat Service (F035)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as readStateService from "./read-state-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    execute: vi.fn(),
    query: {
      channels: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      channelReadState: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      messages: {
        findFirst: vi.fn(),
      },
    },
  },
  channelReadState: {
    channelId: "channelId",
    userId: "userId",
    lastReadAt: "lastReadAt",
    lastReadMessageId: "lastReadMessageId",
  },
  channels: {
    id: "id",
    serverId: "serverId",
    type: "type",
  },
  messages: {
    id: "id",
    channelId: "channelId",
    threadId: "threadId",
    createdAt: "createdAt",
    deletedAt: "deletedAt",
  },
  members: {
    id: "id",
    serverId: "serverId",
    userId: "userId",
  },
}));

// Mock the permissions module
vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
}));

import { checkMembership } from "../lib/permissions";

describe("Chat Service - Read State Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getChannelReadState", () => {
    it("should return CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await readStateService.getChannelReadState(
        "invalid-channel",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return NOT_MEMBER for non-members", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await readStateService.getChannelReadState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return null for first-time visitor (no read state)", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channelReadState.findFirst as any).mockResolvedValue(null);

      const result = await readStateService.getChannelReadState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBeNull();
      }
    });

    it("should return existing read state", async () => {
      const mockReadState = {
        channelId: "channel1",
        userId: "user1",
        lastReadAt: new Date("2026-01-19T10:00:00Z"),
        lastReadMessageId: "msg1",
      };

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channelReadState.findFirst as any).mockResolvedValue(
        mockReadState,
      );

      const result = await readStateService.getChannelReadState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok && result.value) {
        expect(result.value.channelId).toBe("channel1");
        expect(result.value.userId).toBe("user1");
        expect(result.value.lastReadMessageId).toBe("msg1");
      }
    });
  });

  describe("markChannelAsRead", () => {
    it("should return CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await readStateService.markChannelAsRead(
        "invalid-channel",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return NOT_MEMBER for non-members", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await readStateService.markChannelAsRead(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should mark channel as read with latest message when no messageId provided", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      // INSERT...SELECT returns the upserted row with DB column names
      (db.execute as any).mockResolvedValue([
        {
          channel_id: "channel1",
          user_id: "user1",
          last_read_at: new Date("2026-01-19T12:00:00Z"),
          last_read_message_id: "msg5",
        },
      ]);

      const result = await readStateService.markChannelAsRead(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.lastReadMessageId).toBe("msg5");
      }
    });

    it("should mark channel as read up to specific message when messageId provided", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      // INSERT...SELECT returns the upserted row with DB column names
      (db.execute as any).mockResolvedValue([
        {
          channel_id: "channel1",
          user_id: "user1",
          last_read_at: new Date("2026-01-19T10:00:00Z"),
          last_read_message_id: "msg3",
        },
      ]);

      const result = await readStateService.markChannelAsRead(
        "channel1",
        "user1",
        "msg3",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.lastReadMessageId).toBe("msg3");
      }
    });

    it("should fallback to current time when channel has no messages", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      // INSERT...SELECT returns empty (no messages in channel)
      (db.execute as any).mockResolvedValue([]);

      const mockReadState = {
        channelId: "channel1",
        userId: "user1",
        lastReadAt: new Date(),
        lastReadMessageId: null,
      };
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([mockReadState]),
          }),
        }),
      });

      const result = await readStateService.markChannelAsRead(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.lastReadMessageId).toBeNull();
      }
    });
  });

  describe("getFirstUnreadMessageId", () => {
    it("should return CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await readStateService.getFirstUnreadMessageId(
        "invalid-channel",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should return null for first-time visitor (no read state)", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channelReadState.findFirst as any).mockResolvedValue(null);

      const result = await readStateService.getFirstUnreadMessageId(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBeNull();
      }
    });

    it("should return null when all messages are read", async () => {
      const readState = {
        channelId: "channel1",
        userId: "user1",
        lastReadAt: new Date("2026-01-19T12:00:00Z"),
        lastReadMessageId: "msg5",
      };

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channelReadState.findFirst as any).mockResolvedValue(readState);
      // Raw SQL JOIN returns no rows when all messages are read
      (db.execute as any).mockResolvedValue([]);

      const result = await readStateService.getFirstUnreadMessageId(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBeNull();
      }
    });

    it("should return first unread message ID when unread messages exist", async () => {
      const readState = {
        channelId: "channel1",
        userId: "user1",
        lastReadAt: new Date("2026-01-19T10:00:00Z"),
        lastReadMessageId: "msg3",
      };

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channelReadState.findFirst as any).mockResolvedValue(readState);
      // Raw SQL JOIN returns the first unread message ID
      (db.execute as any).mockResolvedValue([{ id: "msg4" }]);

      const result = await readStateService.getFirstUnreadMessageId(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe("msg4");
      }
    });
  });

  describe("getUnreadCountsForServer", () => {
    it("should return NOT_MEMBER for non-members", async () => {
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return empty array when server has no text channels", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channels.findMany as any).mockResolvedValue([]);

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it("should not throw when querying mention counts with JSONB (regression test)", async () => {
      // Setup: mock membership check to pass
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      // Setup: mock channels exist
      (db.query.channels.findMany as any).mockResolvedValue([
        { id: "channel-1", serverId: "server-1", type: "text" },
      ]);

      // Setup: mock no read state (triggers first code path with mention query)
      (db.query.channelReadState.findMany as any).mockResolvedValue([]);

      // Setup: mock batch queries for the optimized implementation
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            groupBy: vi
              .fn()
              .mockResolvedValue([{ channelId: "channel-1", count: 0 }]),
          }),
        }),
      });

      // Execute: should not throw
      const result = await readStateService.getUnreadCountsForServer(
        "server-1",
        "user-123",
      );

      // Verify: successful response, not an error
      expect(result.ok).toBe(true);
    });
  });

  describe("initializeReadState", () => {
    it("should create read state for new channel visit", async () => {
      const mockReadState = {
        channelId: "channel1",
        userId: "user1",
        lastReadAt: new Date(),
        lastReadMessageId: null,
      };

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([mockReadState]),
          }),
        }),
      });

      const result = await readStateService.initializeReadState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.channelId).toBe("channel1");
        expect(result.value.userId).toBe("user1");
      }
    });

    it("should return existing read state if already exists", async () => {
      const existingReadState = {
        channelId: "channel1",
        userId: "user1",
        lastReadAt: new Date("2026-01-19T10:00:00Z"),
        lastReadMessageId: "msg3",
      };

      // Insert returns null (conflict, no insert)
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      (db.query.channelReadState.findFirst as any).mockResolvedValue(
        existingReadState,
      );

      const result = await readStateService.initializeReadState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.lastReadMessageId).toBe("msg3");
      }
    });
  });

  // F036: Mention count tests (optimized batch query implementation)
  describe("getUnreadCountsForServer with mentions", () => {
    it("should return mention counts in unread response", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channels.findMany as any).mockResolvedValue([
        { id: "channel1", serverId: "server1", type: "text" },
      ]);
      (db.query.channelReadState.findMany as any).mockResolvedValue([
        {
          channelId: "channel1",
          userId: "user1",
          lastReadAt: new Date("2026-01-19T10:00:00Z"),
          lastReadMessageId: "msg1",
        },
      ]);

      // Mock batch queries (total counts + after-read counts via db.execute)
      let selectCallCount = 0;
      (db.select as any).mockImplementation(() => ({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            groupBy: vi.fn().mockImplementation(() => {
              selectCallCount++;
              // First call: total unread counts, second call: total mention counts
              return Promise.resolve([
                {
                  channelId: "channel1",
                  count: selectCallCount === 1 ? 10 : 2,
                },
              ]);
            }),
          }),
        }),
      }));

      // Mock db.execute for after-read queries
      (db.execute as any).mockResolvedValue([
        { channelId: "channel1", count: 5 },
      ]);

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok && result.value.length > 0) {
        // Verify the response includes mention fields
        expect(result.value[0]).toHaveProperty("mentionCount");
        expect(result.value[0]).toHaveProperty("hasMention");
      }
    });

    it("should return hasMention true when mentionCount > 0", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channels.findMany as any).mockResolvedValue([
        { id: "channel1", serverId: "server1", type: "text" },
      ]);
      // No read state = first visit, uses total counts
      (db.query.channelReadState.findMany as any).mockResolvedValue([]);

      // Mock batch queries for total counts
      let selectCallCount = 0;
      (db.select as any).mockImplementation(() => ({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            groupBy: vi.fn().mockImplementation(() => {
              selectCallCount++;
              // First call: total message counts (10), second call: total mention counts (3)
              return Promise.resolve([
                {
                  channelId: "channel1",
                  count: selectCallCount === 1 ? 10 : 3,
                },
              ]);
            }),
          }),
        }),
      }));

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok && result.value.length > 0) {
        expect(result.value[0]!.hasMention).toBe(true);
        expect(result.value[0]!.mentionCount).toBe(3);
      }
    });

    it("should return hasMention false when no mentions", async () => {
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.query.channels.findMany as any).mockResolvedValue([
        { id: "channel1", serverId: "server1", type: "text" },
      ]);
      // No read state = first visit, uses total counts
      (db.query.channelReadState.findMany as any).mockResolvedValue([]);

      // Mock batch queries for total counts
      let selectCallCount = 0;
      (db.select as any).mockImplementation(() => ({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            groupBy: vi.fn().mockImplementation(() => {
              selectCallCount++;
              // First call: total message counts (5), second call: total mention counts (0)
              return Promise.resolve([
                { channelId: "channel1", count: selectCallCount === 1 ? 5 : 0 },
              ]);
            }),
          }),
        }),
      }));

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok && result.value.length > 0) {
        expect(result.value[0]!.hasMention).toBe(false);
        expect(result.value[0]!.mentionCount).toBe(0);
        expect(result.value[0]!.hasUnread).toBe(true);
        expect(result.value[0]!.unreadCount).toBe(5);
      }
    });
  });

  describe("edge cases", () => {
    it("should handle database errors gracefully in getChannelReadState", async () => {
      (db.query.channels.findFirst as any).mockRejectedValue(
        new Error("Database error"),
      );

      const result = await readStateService.getChannelReadState(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });

    it("should handle database errors gracefully in markChannelAsRead", async () => {
      (db.query.channels.findFirst as any).mockRejectedValue(
        new Error("Database error"),
      );

      const result = await readStateService.markChannelAsRead(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });

    it("should handle database errors gracefully in getFirstUnreadMessageId", async () => {
      (db.query.channels.findFirst as any).mockRejectedValue(
        new Error("Database error"),
      );

      const result = await readStateService.getFirstUnreadMessageId(
        "channel1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });

    it("should handle database errors gracefully in getUnreadCountsForServer", async () => {
      (checkMembership as any).mockRejectedValue(new Error("Database error"));

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
      }
    });
  });
});
