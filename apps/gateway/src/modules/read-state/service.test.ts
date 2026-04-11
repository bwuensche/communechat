// Read State service tests (F035)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    execute: vi.fn(),
    query: {
      channels: {
        findMany: vi.fn(),
      },
      channelReadState: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      members: {
        findFirst: vi.fn(),
      },
    },
  },
  channels: {
    id: "id",
    serverId: "serverId",
    type: "type",
  },
  channelReadState: {
    channelId: "channelId",
    userId: "userId",
  },
  messages: {
    channelId: "channelId",
    authorId: "authorId",
    threadId: "threadId",
    deletedAt: "deletedAt",
    mentionsUserIds: "mentionsUserIds",
    mentionsEveryone: "mentionsEveryone",
    createdAt: "createdAt",
  },
  members: {
    serverId: "serverId",
    userId: "userId",
  },
}));

// Mock the permissions module
vi.mock("../../platform/permissions", () => ({
  getViewableChannelIds: vi.fn(),
  checkChannelPermission: vi.fn(),
}));

// Mock data-helpers
vi.mock("../../platform/data-helpers", () => ({
  checkChannelPerm: vi.fn(),
  checkMemberAccess: vi.fn(),
}));

import { getViewableChannelIds } from "../../platform/permissions";
import { checkMemberAccess } from "../../platform/data-helpers";
import * as readStateService from "./service";

describe("Read State Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getUnreadCountsForServer", () => {
    it("should return NOT_MEMBER for non-members", async () => {
      (checkMemberAccess as any).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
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

    it("should only return unread counts for viewable channels", async () => {
      // Mock membership success
      (checkMemberAccess as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // User can only view channel1 and channel3, not channel2
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel3"],
      });

      // Server has 3 text channels
      (db.query.channels.findMany as any).mockResolvedValue([
        { id: "channel1", serverId: "server1", type: "text" },
        { id: "channel2", serverId: "server1", type: "text" },
        { id: "channel3", serverId: "server1", type: "text" },
      ]);

      // No read states exist yet
      (db.query.channelReadState.findMany as any).mockResolvedValue([]);

      // Mock batch unread counts query
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            groupBy: vi.fn().mockResolvedValue([
              { channelId: "channel1", count: "5" },
              { channelId: "channel3", count: "2" },
            ]),
          }),
        }),
      });
      (db.select as any).mockImplementation(mockSelect);

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        // Should only include channel1 and channel3
        const channelIds = result.value.map((c) => c.channelId);
        expect(channelIds).toContain("channel1");
        expect(channelIds).toContain("channel3");
        expect(channelIds).not.toContain("channel2");
        expect(result.value).toHaveLength(2);
      }
    });

    it("should return empty array when no channels are viewable", async () => {
      // Mock membership success
      (checkMemberAccess as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // User cannot view any channels
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: [],
      });

      // Server has channels
      (db.query.channels.findMany as any).mockResolvedValue([
        { id: "channel1", serverId: "server1", type: "text" },
        { id: "channel2", serverId: "server1", type: "text" },
      ]);

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it("should propagate error when getViewableChannelIds fails", async () => {
      // Mock membership success
      (checkMemberAccess as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Permission check fails
      (getViewableChannelIds as any).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await readStateService.getUnreadCountsForServer(
        "server1",
        "user1",
      );

      expect(result.ok).toBe(false);
    });
  });
});
