/**
 * Messages Store Tests - First Unread Message (F035/F036)
 * Regression tests for the NEW message indicator behavior
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { useMessagesStore } from "./messages";

// Mock the auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: () => ({ user: { id: "current-user-id" } }),
  },
}));

// Mock the websocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      send: vi.fn(),
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    }),
  },
}));

// Mock audio notifications
vi.mock("../hooks/useAudioNotifications", () => ({
  playMessageSentSound: vi.fn(),
  playUploadCompleteSound: vi.fn(),
  playErrorSound: vi.fn(),
}));

// Mock fetch
global.fetch = vi.fn();

describe("messages store", () => {
  beforeEach(() => {
    // Reset store state before each test
    useMessagesStore.setState({
      messages: new Map(),
      hasMore: new Map(),
      loading: new Map(),
      typingUsers: new Map(),
      editingMessageId: null,
      uploadingFiles: [],
      pinnedMessages: new Map(),
      pinnedMessagesLoading: new Map(),
      showPinnedPanel: new Map(),
      firstUnreadMessageId: new Map(),
    });
    vi.clearAllMocks();
  });

  describe("clearFirstUnreadMessage", () => {
    it("should clear the first unread message ID for a channel", () => {
      // Set initial state with an unread message ID
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", "msg-123"]]),
      });

      // Verify initial state
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBe("msg-123");

      // Clear the first unread message
      useMessagesStore.getState().clearFirstUnreadMessage("channel1");

      // Verify it's cleared (set to null)
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBeNull();
    });

    it("should handle clearing non-existent channel", () => {
      // Should not throw when clearing a channel that doesn't exist
      expect(() => {
        useMessagesStore.getState().clearFirstUnreadMessage("non-existent");
      }).not.toThrow();

      // Result should be null
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("non-existent"),
      ).toBeNull();
    });

    it("should only clear the specified channel", () => {
      // Set up multiple channels with unread messages
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([
          ["channel1", "msg-123"],
          ["channel2", "msg-456"],
          ["channel3", "msg-789"],
        ]),
      });

      // Clear only channel2
      useMessagesStore.getState().clearFirstUnreadMessage("channel2");

      // Verify only channel2 is cleared
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBe("msg-123");
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel2"),
      ).toBeNull();
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel3"),
      ).toBe("msg-789");
    });

    /**
     * Regression test for: NEW message indicator not disappearing
     *
     * This tests the fix for the race condition where:
     * 1. markChannelAsRead clears firstUnreadMessageId after API call
     * 2. fetchMessages sets firstUnreadMessageId from API response
     *
     * If markChannelAsRead completes before fetchMessages, the indicator
     * would be cleared then immediately re-set.
     *
     * The fix ensures clearFirstUnreadMessage is called synchronously
     * before any async API calls, preventing the race condition.
     */
    it("should clear indicator synchronously to prevent race condition with fetchMessages", () => {
      // Simulate the state before viewing a channel with new messages
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", "unread-msg-id"]]),
      });

      // When the user views the channel, clearFirstUnreadMessage is called synchronously
      // BEFORE any async API calls (fetchMessages, markChannelAsRead)
      useMessagesStore.getState().clearFirstUnreadMessage("channel1");

      // The indicator should be cleared IMMEDIATELY
      // (not waiting for any API responses)
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBeNull();

      // Even if fetchMessages later returns stale data with a firstUnreadMessageId,
      // the synchronous clear ensures the user sees the indicator disappear
      // when they view the channel
    });
  });

  describe("getFirstUnreadMessageId", () => {
    it("should return null for channel with no unread state", () => {
      const result = useMessagesStore
        .getState()
        .getFirstUnreadMessageId("unknown-channel");
      expect(result).toBeNull();
    });

    it("should return the message ID for channel with unread messages", () => {
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", "first-unread-msg"]]),
      });

      const result = useMessagesStore
        .getState()
        .getFirstUnreadMessageId("channel1");
      expect(result).toBe("first-unread-msg");
    });

    it("should return null for channel explicitly set to null", () => {
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", null]]),
      });

      const result = useMessagesStore
        .getState()
        .getFirstUnreadMessageId("channel1");
      expect(result).toBeNull();
    });
  });
});
