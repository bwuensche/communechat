/**
 * Messages Store Tests - First Unread Message (F035/F036) + Agent Status (F042)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { useMessagesStore } from "./messages";
import { useAgentStatusStore } from "./agentStatus";
import type { Message } from "./messages";

// Mock the auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: () => ({ user: { id: "current-user-id" } }),
  },
}));

// Mock the websocket store (F061: added updateLastSeen and registerReconnectBackfill)
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      send: vi.fn(),
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
      // F061: cursor tracking — no-op in unit tests
      updateLastSeen: vi.fn(),
    }),
  },
  registerReconnectBackfill: vi.fn(() => () => {}),
}));

// Mock audio notifications
vi.mock("../hooks/useAudioNotifications", () => ({
  playMessageSentSound: vi.fn(),
  playUploadCompleteSound: vi.fn(),
  playErrorSound: vi.fn(),
}));

// Mock RPC client
const mockChannelMessagesGet = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        channels: {
          [":channelId"]: {
            messages: {
              $get: (args: unknown) => mockChannelMessagesGet(args),
              $post: vi.fn(),
            },
            "read-state": {
              $put: vi.fn(),
            },
          },
        },
        pins: {
          channel: {
            [":channelId"]: {
              $get: vi.fn(),
            },
          },
        },
      },
    },
  },
}));

// Mock the legacy api lib (used for CSRF and rate limiting)
vi.mock("../lib/api", () => ({
  getCsrfToken: vi.fn(() => null),
  CSRF_HEADER_NAME: "X-CSRF-Token",
  handleIfRateLimited: vi.fn(),
  RateLimitError: class RateLimitError extends Error {},
}));

describe("messages store", () => {
  beforeEach(() => {
    // Reset messages store state before each test
    useMessagesStore.setState({
      messages: new Map(),
      hasMore: new Map(),
      loading: new Map(),
      typingUsers: new Map(),
      editingMessageId: null,
      showPinnedPanel: new Map(),
      firstUnreadMessageId: new Map(),
    });
    // Reset agent status store
    useAgentStatusStore.setState({
      agentStatuses: new Map(),
    });
    vi.clearAllMocks();
    vi.useRealTimers();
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

  describe("resetFirstUnreadMessage", () => {
    it("should delete the entry for a channel", () => {
      // Set initial state with an unread message ID
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", "msg-123"]]),
      });

      // Verify initial state - has() should return true
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(true);

      // Reset (delete) the entry
      useMessagesStore.getState().resetFirstUnreadMessage("channel1");

      // Verify it's deleted (has() should return false)
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(false);
    });

    it("should delete a cleared (null) entry", () => {
      // Set state where channel was explicitly cleared
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", null]]),
      });

      // Verify it exists with null value
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(true);
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBeNull();

      // Reset should delete the entry entirely
      useMessagesStore.getState().resetFirstUnreadMessage("channel1");

      // Entry should no longer exist
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(false);
    });

    it("should only delete the specified channel", () => {
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([
          ["channel1", "msg-123"],
          ["channel2", null],
          ["channel3", "msg-789"],
        ]),
      });

      // Reset only channel2
      useMessagesStore.getState().resetFirstUnreadMessage("channel2");

      // Verify only channel2 is deleted
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(true);
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel2"),
      ).toBe(false);
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel3"),
      ).toBe(true);
    });
  });

  describe("fetchMessages - firstUnreadMessageId handling", () => {
    /**
     * Regression test for: NEW message indicator not disappearing
     *
     * The bug was:
     * 1. User enters channel → clearFirstUnreadMessage sets value to null
     * 2. fetchMessages completes → OVERWRITES null with API response
     * 3. Indicator reappears!
     *
     * The fix: fetchMessages should NOT set firstUnreadMessageId if
     * the channel already has an entry (null = explicitly cleared).
     */
    it("should NOT overwrite a cleared (null) value with API response", async () => {
      // Setup: channel was already cleared (user viewed it)
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", null]]),
      });

      // Mock RPC response that includes firstUnreadMessageId
      mockChannelMessagesGet.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          messages: [],
          hasMore: false,
          firstUnreadMessageId: "stale-unread-msg", // API returns stale data
        }),
      });

      // Fetch messages
      await useMessagesStore.getState().fetchMessages("channel1");

      // The cleared value should NOT be overwritten
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBeNull();
      // Entry should still exist (as null, not deleted)
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(true);
    });

    it("should set firstUnreadMessageId on initial fetch (undefined → value)", async () => {
      // Setup: channel has never been fetched (no entry exists)
      useMessagesStore.setState({
        firstUnreadMessageId: new Map(), // empty - channel1 is undefined
      });

      // Verify channel doesn't have an entry
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(false);

      // Mock RPC response with firstUnreadMessageId
      mockChannelMessagesGet.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          messages: [],
          hasMore: false,
          firstUnreadMessageId: "new-unread-msg",
        }),
      });

      // Fetch messages
      await useMessagesStore.getState().fetchMessages("channel1");

      // Should set the value from API
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBe("new-unread-msg");
    });

    it("should NOT update on pagination (before parameter set)", async () => {
      // Setup: channel already has unread state
      useMessagesStore.setState({
        firstUnreadMessageId: new Map([["channel1", "existing-unread"]]),
        messages: new Map([["channel1", [{ id: "msg-1" }] as Message[]]]),
      });

      // Mock pagination RPC response
      mockChannelMessagesGet.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          messages: [{ id: "older-msg" }],
          hasMore: true,
          firstUnreadMessageId: "different-unread", // Should be ignored
        }),
      });

      // Fetch older messages (pagination)
      await useMessagesStore.getState().fetchMessages("channel1", "msg-1");

      // Original value should be preserved (pagination doesn't update unread state)
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBe("existing-unread");
    });

    /**
     * Test the complete flow:
     * 1. Enter channel (first time) → fetchMessages sets unread ID
     * 2. clearFirstUnreadMessage → sets to null (indicator cleared)
     * 3. fetchMessages again → should NOT overwrite null
     * 4. resetFirstUnreadMessage (leave channel) → deletes entry
     * 5. fetchMessages again → should set fresh value
     */
    it("should handle the complete enter/clear/leave/return flow", async () => {
      // Step 1: First visit - no entry exists
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(false);

      mockChannelMessagesGet.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          messages: [],
          hasMore: false,
          firstUnreadMessageId: "first-unread",
        }),
      });

      await useMessagesStore.getState().fetchMessages("channel1");
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBe("first-unread");

      // Step 2: Clear (user viewed the channel)
      useMessagesStore.getState().clearFirstUnreadMessage("channel1");
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBeNull();

      // Step 3: Another fetch should NOT overwrite the cleared state
      mockChannelMessagesGet.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          messages: [],
          hasMore: false,
          firstUnreadMessageId: "stale-value",
        }),
      });

      await useMessagesStore.getState().fetchMessages("channel1");
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBeNull(); // Still null!

      // Step 4: Leave channel - reset for next visit
      useMessagesStore.getState().resetFirstUnreadMessage("channel1");
      expect(
        useMessagesStore.getState().firstUnreadMessageId.has("channel1"),
      ).toBe(false);

      // Step 5: Return to channel - should get fresh state
      mockChannelMessagesGet.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          messages: [],
          hasMore: false,
          firstUnreadMessageId: "new-unread-after-return",
        }),
      });

      await useMessagesStore.getState().fetchMessages("channel1");
      expect(
        useMessagesStore.getState().getFirstUnreadMessageId("channel1"),
      ).toBe("new-unread-after-return");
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

  // F10: Streaming should not overwrite deleted messages
  describe("streaming deletion guard (F10)", () => {
    const makeMessage = (overrides: Partial<Message> = {}): Message => ({
      id: "msg-1",
      channelId: "channel1",
      content: "Hello",
      author: {
        id: "user-1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      },
      editedAt: null,
      createdAt: new Date().toISOString(),
      ...overrides,
    });

    it("handleStreamingUpdate should not update a deleted message", () => {
      // Set up a deleted message
      useMessagesStore.setState({
        messages: new Map([
          ["channel1", [makeMessage({ id: "msg-1", content: "[deleted]" })]],
        ]),
      });

      // Streaming update arrives for the deleted message
      useMessagesStore.getState().handleStreamingUpdate({
        messageId: "msg-1",
        channelId: "channel1",
        content: "Streaming content that should be ignored",
      });

      // Message should still show [deleted]
      const msgs = useMessagesStore.getState().messages.get("channel1") ?? [];
      expect(msgs[0]?.content).toBe("[deleted]");
      expect(msgs[0]?.streaming).toBeUndefined();
    });

    it("handleStreamingEnd should not update a deleted message", () => {
      // Set up a deleted message
      useMessagesStore.setState({
        messages: new Map([
          ["channel1", [makeMessage({ id: "msg-1", content: "[deleted]" })]],
        ]),
      });

      // Streaming end arrives for the deleted message
      useMessagesStore.getState().handleStreamingEnd({
        messageId: "msg-1",
        channelId: "channel1",
        finalContent: "Final content that should be ignored",
      });

      // Message should still show [deleted]
      const msgs = useMessagesStore.getState().messages.get("channel1") ?? [];
      expect(msgs[0]?.content).toBe("[deleted]");
    });

    it("handleStreamingUpdate should still update a non-deleted message", () => {
      // Set up a normal streaming message
      useMessagesStore.setState({
        messages: new Map([
          [
            "channel1",
            [makeMessage({ id: "msg-1", content: "", streaming: true })],
          ],
        ]),
      });

      // Streaming update arrives
      useMessagesStore.getState().handleStreamingUpdate({
        messageId: "msg-1",
        channelId: "channel1",
        content: "Updated streaming content",
      });

      // Message should be updated
      const msgs = useMessagesStore.getState().messages.get("channel1") ?? [];
      expect(msgs[0]?.content).toBe("Updated streaming content");
      expect(msgs[0]?.streaming).toBe(true);
    });
  });

  // F042: Agent Status Update tests
  describe("handleAgentStatusUpdate", () => {
    it("should set a status for a channel/user", () => {
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Thinking...",
        color: "primary",
      });

      const statuses = useAgentStatusStore.getState().agentStatuses;
      const entry = statuses.get("ch1")?.get("agent1");
      expect(entry).toBeDefined();
      expect(entry!.text).toBe("Thinking...");
      expect(entry!.color).toBe("primary");
      expect(entry!.username).toBe("Bot");
      expect(entry!.displayUntil).toBeGreaterThan(Date.now() - 100);
    });

    it("should clear a status when text is empty", () => {
      // Set a status first
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Working...",
        color: "primary",
      });

      // Advance past the minimum display time
      vi.useFakeTimers();
      vi.advanceTimersByTime(600);

      // Clear it
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "",
        color: "primary",
      });

      const statuses = useAgentStatusStore.getState().agentStatuses;
      expect(statuses.get("ch1")?.get("agent1")).toBeUndefined();
    });

    it("should update an existing status", () => {
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Thinking...",
        color: "primary",
      });

      // Advance past minimum display time
      vi.useFakeTimers();
      vi.advanceTimersByTime(600);

      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Searching...",
        color: "info",
      });

      const entry = useAgentStatusStore
        .getState()
        .agentStatuses.get("ch1")
        ?.get("agent1");
      expect(entry!.text).toBe("Searching...");
      expect(entry!.color).toBe("info");
    });

    it("should remove channel from map when last status is cleared", () => {
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Working...",
        color: "primary",
      });

      vi.useFakeTimers();
      vi.advanceTimersByTime(600);

      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "",
        color: "primary",
      });

      expect(useAgentStatusStore.getState().agentStatuses.has("ch1")).toBe(
        false,
      );
    });

    it("should track multiple users in the same channel independently", () => {
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot1",
        text: "Thinking...",
        color: "primary",
      });

      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent2",
        username: "Bot2",
        text: "Searching...",
        color: "info",
      });

      const channelStatuses = useAgentStatusStore
        .getState()
        .agentStatuses.get("ch1");
      expect(channelStatuses?.size).toBe(2);
      expect(channelStatuses?.get("agent1")?.text).toBe("Thinking...");
      expect(channelStatuses?.get("agent2")?.text).toBe("Searching...");
    });

    it("should delay status clear when within minimum display time", () => {
      vi.useFakeTimers();

      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Thinking...",
        color: "primary",
      });

      // Immediately try to clear (within 500ms min display)
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "",
        color: "primary",
      });

      // Status should still be visible (delayed clear)
      expect(
        useAgentStatusStore.getState().agentStatuses.get("ch1")?.get("agent1")
          ?.text,
      ).toBe("Thinking...");

      // Advance past the delay
      vi.advanceTimersByTime(600);

      // Now the status should be cleared
      expect(
        useAgentStatusStore.getState().agentStatuses.get("ch1")?.get("agent1"),
      ).toBeUndefined();
    });

    it("should cancel pending clear when new status arrives", () => {
      vi.useFakeTimers();

      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Thinking...",
        color: "primary",
      });

      // Immediately try to clear (queues a delayed clear)
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "",
        color: "primary",
      });

      // Before the clear fires, send a new status
      vi.advanceTimersByTime(100);
      useMessagesStore.getState().handleAgentStatusUpdate({
        channelId: "ch1",
        userId: "agent1",
        username: "Bot",
        text: "Searching...",
        color: "info",
      });

      // Advance past original clear time
      vi.advanceTimersByTime(600);

      // The new status should be present (clear was cancelled)
      const entry = useAgentStatusStore
        .getState()
        .agentStatuses.get("ch1")
        ?.get("agent1");
      expect(entry?.text).toBe("Searching...");
    });
  });

  /**
   * Regression tests for message reactivity bugs introduced by React Compiler.
   *
   * The React Compiler (babel-plugin-react-compiler) memoizes render-time
   * computations. When getChannelMessages(channelId) was called during render,
   * the compiler saw a stable function + stable channelId and cached the result,
   * not knowing the function reads from mutable external state (Zustand store).
   *
   * Fix: read `messages` Map directly from the store state instead of using the
   * getter, so the compiler can see the actual dependency on the Map reference.
   *
   * These tests verify the store handlers correctly produce new state that
   * would trigger React re-renders (new Map references on mutation).
   */
  describe("message reactivity - state reference changes", () => {
    const makeMessage = (overrides: Partial<Message> = {}): Message => ({
      id: "msg-1",
      channelId: "channel1",
      content: "Hello",
      author: {
        id: "user-1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null,
      },
      editedAt: null,
      createdAt: new Date().toISOString(),
      ...overrides,
    });

    // Helper to get messages for a channel with type safety
    function getMessages(channelId: string): Message[] {
      return useMessagesStore.getState().messages.get(channelId) ?? [];
    }

    describe("fetchMessages produces new Map reference", () => {
      it("should update messages Map after successful fetch", async () => {
        const mapBefore = useMessagesStore.getState().messages;

        mockChannelMessagesGet.mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            messages: [makeMessage()],
            hasMore: false,
          }),
        });

        await useMessagesStore.getState().fetchMessages("channel1");

        const mapAfter = useMessagesStore.getState().messages;

        // Map reference must change so Zustand notifies subscribers
        expect(mapAfter).not.toBe(mapBefore);
        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(1);
        expect(msgs[0]?.content).toBe("Hello");
      });

      it("should make messages accessible via Map.get after fetch", async () => {
        mockChannelMessagesGet.mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            messages: [
              makeMessage({ id: "m1", content: "First" }),
              makeMessage({ id: "m2", content: "Second" }),
            ],
            hasMore: true,
          }),
        });

        await useMessagesStore.getState().fetchMessages("channel1");

        // This is the pattern used in the fixed MessageList component
        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(2);
        expect(msgs[0]?.content).toBe("First");
        expect(msgs[1]?.content).toBe("Second");
      });
    });

    describe("handleMessageNew produces new Map reference", () => {
      it("should add a new message and produce a new Map reference", () => {
        // Pre-populate channel with one message
        useMessagesStore.setState({
          messages: new Map([["channel1", [makeMessage({ id: "existing" })]]]),
        });

        const mapBefore = useMessagesStore.getState().messages;

        useMessagesStore.getState().handleMessageNew({
          message: makeMessage({ id: "new-msg", content: "New message" }),
        });

        const mapAfter = useMessagesStore.getState().messages;

        // Map reference must change
        expect(mapAfter).not.toBe(mapBefore);
        // Array for the channel must also be a new reference
        expect(mapAfter.get("channel1")).not.toBe(mapBefore.get("channel1"));
        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(2);
        expect(msgs[1]?.content).toBe("New message");
      });

      it("should replace optimistic message when nonce matches", () => {
        const nonce = "test-nonce-123";
        const optimistic = makeMessage({
          id: nonce,
          content: "Sending...",
          nonce,
          pending: true,
        });

        useMessagesStore.setState({
          messages: new Map([["channel1", [optimistic]]]),
        });

        const mapBefore = useMessagesStore.getState().messages;

        // Server confirms the message
        useMessagesStore.getState().handleMessageNew({
          message: makeMessage({
            id: "real-server-id",
            content: "Sending...",
            nonce,
          }),
          nonce,
        });

        const mapAfter = useMessagesStore.getState().messages;

        expect(mapAfter).not.toBe(mapBefore);
        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(1);
        expect(msgs[0]?.id).toBe("real-server-id");
        expect(msgs[0]?.pending).toBe(false);
      });

      it("should not duplicate message if it already exists", () => {
        const msg = makeMessage({ id: "msg-1" });
        useMessagesStore.setState({
          messages: new Map([["channel1", [msg]]]),
        });

        useMessagesStore.getState().handleMessageNew({
          message: makeMessage({ id: "msg-1" }),
        });

        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(1);
      });

      it("should add message to empty channel", () => {
        // Channel has no messages yet (not in Map)
        useMessagesStore.setState({
          messages: new Map(),
        });

        useMessagesStore.getState().handleMessageNew({
          message: makeMessage({ id: "first-msg", channelId: "channel1" }),
        });

        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(1);
        expect(msgs[0]?.id).toBe("first-msg");
      });
    });

    describe("handleMessageDeleted produces new Map reference", () => {
      it("should mark message as deleted and produce a new Map reference", () => {
        useMessagesStore.setState({
          messages: new Map([
            [
              "channel1",
              [
                makeMessage({ id: "msg-1", content: "Keep me" }),
                makeMessage({ id: "msg-2", content: "Delete me" }),
              ],
            ],
          ]),
        });

        const mapBefore = useMessagesStore.getState().messages;

        useMessagesStore.getState().handleMessageDeleted({
          messageId: "msg-2",
          channelId: "channel1",
        });

        const mapAfter = useMessagesStore.getState().messages;

        // Map reference must change
        expect(mapAfter).not.toBe(mapBefore);
        // Array reference must change
        expect(mapAfter.get("channel1")).not.toBe(mapBefore.get("channel1"));

        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(2);
        expect(msgs[0]?.content).toBe("Keep me");
        expect(msgs[1]?.content).toBe("[deleted]");
      });

      it("should handle deletion of nonexistent message gracefully", () => {
        useMessagesStore.setState({
          messages: new Map([
            ["channel1", [makeMessage({ id: "msg-1", content: "Hello" })]],
          ]),
        });

        // Should not throw
        useMessagesStore.getState().handleMessageDeleted({
          messageId: "nonexistent",
          channelId: "channel1",
        });

        const msgs = getMessages("channel1");
        expect(msgs).toHaveLength(1);
        expect(msgs[0]?.content).toBe("Hello");
      });
    });

    describe("handleMessageUpdated produces new Map reference", () => {
      it("should update message content and produce a new Map reference", () => {
        useMessagesStore.setState({
          messages: new Map([
            ["channel1", [makeMessage({ id: "msg-1", content: "Original" })]],
          ]),
        });

        const mapBefore = useMessagesStore.getState().messages;

        useMessagesStore.getState().handleMessageUpdated({
          message: makeMessage({
            id: "msg-1",
            content: "Edited",
            editedAt: new Date().toISOString(),
          }),
        });

        const mapAfter = useMessagesStore.getState().messages;

        expect(mapAfter).not.toBe(mapBefore);
        expect(getMessages("channel1")[0]?.content).toBe("Edited");
      });
    });

    /**
     * End-to-end flow: fetch → send (optimistic) → confirm → delete
     * Verifies the full lifecycle produces correct state at each step,
     * accessible via the direct Map.get pattern used in MessageList.
     */
    describe("full message lifecycle via Map.get pattern", () => {
      it("should reflect all changes when reading via messages.get(channelId)", async () => {
        // Step 1: Fetch initial messages
        mockChannelMessagesGet.mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            messages: [makeMessage({ id: "msg-1", content: "Existing" })],
            hasMore: false,
          }),
        });

        await useMessagesStore.getState().fetchMessages("channel1");

        let msgs = getMessages("channel1");
        expect(msgs).toHaveLength(1);
        expect(msgs[0]?.content).toBe("Existing");

        // Step 2: New message arrives via WebSocket
        useMessagesStore.getState().handleMessageNew({
          message: makeMessage({ id: "msg-2", content: "From WS" }),
        });

        msgs = getMessages("channel1");
        expect(msgs).toHaveLength(2);
        expect(msgs[1]?.content).toBe("From WS");

        // Step 3: Message is edited via WebSocket
        useMessagesStore.getState().handleMessageUpdated({
          message: makeMessage({ id: "msg-2", content: "Edited via WS" }),
        });

        msgs = getMessages("channel1");
        expect(msgs[1]?.content).toBe("Edited via WS");

        // Step 4: Message is deleted via WebSocket
        useMessagesStore.getState().handleMessageDeleted({
          messageId: "msg-2",
          channelId: "channel1",
        });

        msgs = getMessages("channel1");
        expect(msgs).toHaveLength(2);
        expect(msgs[1]?.content).toBe("[deleted]");
      });
    });
  });
});
