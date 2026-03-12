/**
 * Unread Store Tests (F036)
 * Tests for unread counts and mention tracking
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { useUnreadStore } from "./unread";

// Mock the auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: () => ({ user: { id: "current-user-id" } }),
  },
}));

// Mock the channel store
let mockCurrentChannel: { id: string } | null = null;
vi.mock("./channels", () => ({
  useChannelStore: {
    getState: () => ({ currentChannel: mockCurrentChannel }),
  },
}));

// Mock the websocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    }),
  },
}));

// Mock RPC client
const mockUnreadCountsGet = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        servers: {
          [":serverId"]: {
            "unread-counts": {
              $get: (args: unknown) => mockUnreadCountsGet(args),
            },
          },
        },
      },
    },
  },
}));

describe("unread store", () => {
  beforeEach(() => {
    // Reset store state before each test
    useUnreadStore.setState({
      unreadCounts: new Map(),
      loading: new Map(),
      currentServerId: null,
    });
    mockCurrentChannel = null;
    vi.clearAllMocks();
  });

  describe("updateChannelUnread", () => {
    it("should update unread info for a channel", () => {
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 5,
        hasUnread: true,
        mentionCount: 2,
        hasMention: true,
      });

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info).toBeDefined();
      expect(info?.unreadCount).toBe(5);
      expect(info?.hasUnread).toBe(true);
      expect(info?.mentionCount).toBe(2);
      expect(info?.hasMention).toBe(true);
    });

    it("should update existing channel unread info", () => {
      // Initial state
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 3,
        hasUnread: true,
        mentionCount: 1,
        hasMention: true,
      });

      // Update
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 10,
        hasUnread: true,
        mentionCount: 5,
        hasMention: true,
      });

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info?.unreadCount).toBe(10);
      expect(info?.mentionCount).toBe(5);
    });
  });

  describe("clearChannelUnread", () => {
    it("should clear unread counts for a channel", () => {
      // Set initial unread
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 5,
        hasUnread: true,
        mentionCount: 2,
        hasMention: true,
      });

      // Clear
      useUnreadStore.getState().clearChannelUnread("channel1");

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info?.unreadCount).toBe(0);
      expect(info?.hasUnread).toBe(false);
      expect(info?.mentionCount).toBe(0);
      expect(info?.hasMention).toBe(false);
    });

    it("should handle clearing non-existent channel", () => {
      // Should not throw
      expect(() => {
        useUnreadStore.getState().clearChannelUnread("non-existent");
      }).not.toThrow();
    });
  });

  describe("incrementUnread", () => {
    it("should increment unread count without mention", () => {
      useUnreadStore.getState().incrementUnread("channel1", false);

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info?.unreadCount).toBe(1);
      expect(info?.hasUnread).toBe(true);
      expect(info?.mentionCount).toBe(0);
      expect(info?.hasMention).toBe(false);
    });

    it("should increment unread count with mention", () => {
      useUnreadStore.getState().incrementUnread("channel1", true);

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info?.unreadCount).toBe(1);
      expect(info?.hasUnread).toBe(true);
      expect(info?.mentionCount).toBe(1);
      expect(info?.hasMention).toBe(true);
    });

    it("should accumulate increments", () => {
      useUnreadStore.getState().incrementUnread("channel1", false);
      useUnreadStore.getState().incrementUnread("channel1", true);
      useUnreadStore.getState().incrementUnread("channel1", true);

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info?.unreadCount).toBe(3);
      expect(info?.mentionCount).toBe(2);
      expect(info?.hasMention).toBe(true);
    });

    it("should not increment for own messages", () => {
      // Author is current user
      useUnreadStore
        .getState()
        .incrementUnread("channel1", true, "current-user-id");

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info).toBeUndefined();
    });

    it("should increment for other users messages", () => {
      useUnreadStore
        .getState()
        .incrementUnread("channel1", false, "other-user-id");

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info?.unreadCount).toBe(1);
    });

    it("should not increment for the currently active channel", () => {
      mockCurrentChannel = { id: "channel1" };

      useUnreadStore
        .getState()
        .incrementUnread("channel1", false, "other-user-id");

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info).toBeUndefined();
    });

    it("should increment for a non-active channel", () => {
      mockCurrentChannel = { id: "channel2" };

      useUnreadStore
        .getState()
        .incrementUnread("channel1", false, "other-user-id");

      const info = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(info?.unreadCount).toBe(1);
    });
  });

  describe("getUnreadInfo", () => {
    it("should return undefined for unknown channel", () => {
      const info = useUnreadStore.getState().getUnreadInfo("unknown");
      expect(info).toBeUndefined();
    });

    it("should return unread info for known channel", () => {
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 3,
        hasUnread: true,
        mentionCount: 1,
        hasMention: true,
      });

      const info = useUnreadStore.getState().getUnreadInfo("channel1");
      expect(info?.unreadCount).toBe(3);
      expect(info?.mentionCount).toBe(1);
    });
  });

  describe("hasAnyUnread", () => {
    it("should return false when no unreads", () => {
      expect(useUnreadStore.getState().hasAnyUnread()).toBe(false);
    });

    it("should return true when any channel has unreads", () => {
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 0,
        hasUnread: false,
        mentionCount: 0,
        hasMention: false,
      });
      useUnreadStore.getState().updateChannelUnread("channel2", {
        unreadCount: 1,
        hasUnread: true,
        mentionCount: 0,
        hasMention: false,
      });

      expect(useUnreadStore.getState().hasAnyUnread()).toBe(true);
    });
  });

  describe("getTotalMentionCount", () => {
    it("should return 0 when no mentions", () => {
      expect(useUnreadStore.getState().getTotalMentionCount()).toBe(0);
    });

    it("should sum mentions across all channels", () => {
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 5,
        hasUnread: true,
        mentionCount: 2,
        hasMention: true,
      });
      useUnreadStore.getState().updateChannelUnread("channel2", {
        unreadCount: 3,
        hasUnread: true,
        mentionCount: 5,
        hasMention: true,
      });
      useUnreadStore.getState().updateChannelUnread("channel3", {
        unreadCount: 1,
        hasUnread: true,
        mentionCount: 0,
        hasMention: false,
      });

      expect(useUnreadStore.getState().getTotalMentionCount()).toBe(7);
    });
  });

  describe("reset", () => {
    it("should reset all state", () => {
      // Set some state
      useUnreadStore.getState().updateChannelUnread("channel1", {
        unreadCount: 5,
        hasUnread: true,
        mentionCount: 2,
        hasMention: true,
      });
      useUnreadStore.getState().setCurrentServer("server1");

      // Reset
      useUnreadStore.getState().reset();

      expect(useUnreadStore.getState().unreadCounts.size).toBe(0);
      expect(useUnreadStore.getState().currentServerId).toBeNull();
    });
  });

  describe("fetchUnreadCounts", () => {
    it("should fetch and populate unread counts", async () => {
      const mockCounts = [
        {
          channelId: "channel1",
          unreadCount: 5,
          hasUnread: true,
          mentionCount: 2,
          hasMention: true,
        },
        {
          channelId: "channel2",
          unreadCount: 0,
          hasUnread: false,
          mentionCount: 0,
          hasMention: false,
        },
      ];

      mockUnreadCountsGet.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ value: mockCounts }),
      });

      await useUnreadStore.getState().fetchUnreadCounts("server1");

      expect(mockUnreadCountsGet).toHaveBeenCalledWith(
        expect.objectContaining({ param: { serverId: "server1" } }),
      );

      const channel1 = useUnreadStore.getState().unreadCounts.get("channel1");
      expect(channel1?.unreadCount).toBe(5);
      expect(channel1?.mentionCount).toBe(2);

      const channel2 = useUnreadStore.getState().unreadCounts.get("channel2");
      expect(channel2?.hasUnread).toBe(false);
    });

    it("should handle fetch errors gracefully", async () => {
      mockUnreadCountsGet.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ message: "Server error" }),
      });

      // Should not throw
      await expect(
        useUnreadStore.getState().fetchUnreadCounts("server1"),
      ).resolves.not.toThrow();
    });

    it("should set loading state during fetch", async () => {
      let resolvePromise: () => void;
      const delayedPromise = new Promise<void>((resolve) => {
        resolvePromise = resolve;
      });

      mockUnreadCountsGet.mockImplementation(() =>
        delayedPromise.then(() => ({
          ok: true,
          json: () => Promise.resolve({ value: [] }),
        })),
      );

      const fetchPromise = useUnreadStore
        .getState()
        .fetchUnreadCounts("server1");

      expect(useUnreadStore.getState().loading.get("server1")).toBe(true);

      resolvePromise!();
      await fetchPromise;

      expect(useUnreadStore.getState().loading.get("server1")).toBe(false);
    });
  });
});
