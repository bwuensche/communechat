/**
 * Threads Store Tests
 * Tests for threads store with focus on RPC client usage
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useThreadsStore } from "./threads";

// Mock RPC client
const mockThreadsSummariesPost = vi.fn();
const mockThreadByIdGet = vi.fn();
const mockThreadByIdMessagesGet = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        threads: {
          summaries: {
            $post: (args: unknown) => mockThreadsSummariesPost(args),
          },
          [":threadId"]: {
            $get: (args: unknown) => mockThreadByIdGet(args),
            messages: {
              $get: (args: unknown) => mockThreadByIdMessagesGet(args),
            },
          },
        },
      },
    },
  },
}));

// Mock websocket store (not exercised in unit tests)
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
      send: vi.fn(),
    }),
  },
}));

// Mock auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: () => ({ user: { id: "user-1", username: "testuser" } }),
  },
}));

// ---------- Helpers ----------

function mockOkResponse(body: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(body),
  };
}

describe("threads store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    useThreadsStore.setState({
      activeThreadId: null,
      activeThread: null,
      threadMessages: new Map(),
      threadHasMore: new Map(),
      threadLoading: new Map(),
      threadSummaries: new Map(),
      fetchedMessageIds: new Set(),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("fetchThreadSummaries", () => {
    it("should call the RPC client with the correct message IDs", async () => {
      mockThreadsSummariesPost.mockResolvedValueOnce(
        mockOkResponse({ summaries: {} }),
      );

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);

      expect(mockThreadsSummariesPost).toHaveBeenCalledTimes(1);
      expect(mockThreadsSummariesPost).toHaveBeenCalledWith(
        expect.objectContaining({
          json: { messageIds: ["msg-1", "msg-2"] },
        }),
      );
    });

    it("should work when RPC call succeeds", async () => {
      mockThreadsSummariesPost.mockResolvedValueOnce(
        mockOkResponse({ summaries: {} }),
      );

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1"]);

      expect(mockThreadsSummariesPost).toHaveBeenCalledTimes(1);
    });

    it("should update thread summaries on successful response", async () => {
      const mockSummaries = {
        "msg-1": {
          id: "thread-1",
          replyCount: 5,
          lastReplyAt: "2024-01-01T00:00:00Z",
          lastReplyAuthor: {
            id: "user-1",
            username: "testuser",
            avatarUrl: null,
          },
        },
        "msg-2": {
          id: "thread-2",
          replyCount: 3,
          lastReplyAt: "2024-01-02T00:00:00Z",
        },
      };

      mockThreadsSummariesPost.mockResolvedValueOnce(
        mockOkResponse({ summaries: mockSummaries }),
      );

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);

      const state = useThreadsStore.getState();
      expect(state.threadSummaries.get("msg-1")).toEqual(
        mockSummaries["msg-1"],
      );
      expect(state.threadSummaries.get("msg-2")).toEqual(
        mockSummaries["msg-2"],
      );
    });

    it("should not make request for empty messageIds array", async () => {
      await useThreadsStore.getState().fetchThreadSummaries([]);

      expect(mockThreadsSummariesPost).not.toHaveBeenCalled();
    });

    it("should handle RPC errors gracefully", async () => {
      mockThreadsSummariesPost.mockRejectedValueOnce(
        new Error("Network error"),
      );

      // Should not throw
      await expect(
        useThreadsStore.getState().fetchThreadSummaries(["msg-1"]),
      ).resolves.not.toThrow();
    });

    it("should handle non-ok response gracefully", async () => {
      mockThreadsSummariesPost.mockResolvedValueOnce({
        ok: false,
        status: 403,
      });

      // Should not throw and should not update summaries
      await useThreadsStore.getState().fetchThreadSummaries(["msg-1"]);

      const state = useThreadsStore.getState();
      expect(state.threadSummaries.size).toBe(0);
    });

    it("should skip already-fetched IDs on second call", async () => {
      mockThreadsSummariesPost.mockResolvedValueOnce(
        mockOkResponse({ summaries: {} }),
      );

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);
      expect(mockThreadsSummariesPost).toHaveBeenCalledTimes(1);

      // Second call with the same IDs should make zero RPC calls
      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);
      expect(mockThreadsSummariesPost).toHaveBeenCalledTimes(1);
    });

    it("should only fetch new IDs on incremental calls", async () => {
      mockThreadsSummariesPost.mockResolvedValue(
        mockOkResponse({ summaries: {} }),
      );

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);
      expect(mockThreadsSummariesPost).toHaveBeenCalledTimes(1);

      // Call with a mix of old + new IDs
      await useThreadsStore
        .getState()
        .fetchThreadSummaries(["msg-1", "msg-2", "msg-3"]);
      expect(mockThreadsSummariesPost).toHaveBeenCalledTimes(2);

      // Only the new ID should be in the second request
      const secondCallArgs = mockThreadsSummariesPost.mock.calls[1]![0];
      expect(secondCallArgs.json).toEqual({
        messageIds: ["msg-3"],
      });
    });

    it("should chunk >100 IDs into parallel batch requests", async () => {
      mockThreadsSummariesPost.mockResolvedValue(
        mockOkResponse({
          summaries: {
            "msg-0": {
              id: "thread-0",
              replyCount: 1,
              lastReplyAt: null,
            },
          },
        }),
      );

      // Generate 150 message IDs
      const ids = Array.from({ length: 150 }, (_, i) => `msg-${i}`);

      await useThreadsStore.getState().fetchThreadSummaries(ids);

      // Should produce 2 requests: batch of 100 + batch of 50
      expect(mockThreadsSummariesPost).toHaveBeenCalledTimes(2);

      const firstBatch =
        mockThreadsSummariesPost.mock.calls[0]![0].json.messageIds;
      const secondBatch =
        mockThreadsSummariesPost.mock.calls[1]![0].json.messageIds;
      expect(firstBatch).toHaveLength(100);
      expect(secondBatch).toHaveLength(50);

      // Verify all 150 IDs are covered
      expect([...firstBatch, ...secondBatch]).toHaveLength(150);
    });
  });

  describe("thread summary helpers", () => {
    it("setThreadSummary should add a summary", () => {
      const summary = {
        id: "thread-1",
        replyCount: 3,
        lastReplyAt: "2024-01-01T00:00:00Z",
      };

      useThreadsStore.getState().setThreadSummary("msg-1", summary);

      expect(useThreadsStore.getState().threadSummaries.get("msg-1")).toEqual(
        summary,
      );
    });

    it("setThreadSummaries should add multiple summaries", () => {
      const summaries = {
        "msg-1": {
          id: "thread-1",
          replyCount: 3,
          lastReplyAt: "2024-01-01T00:00:00Z",
        },
        "msg-2": {
          id: "thread-2",
          replyCount: 5,
          lastReplyAt: "2024-01-02T00:00:00Z",
        },
      };

      useThreadsStore.getState().setThreadSummaries(summaries);

      const state = useThreadsStore.getState();
      expect(state.threadSummaries.get("msg-1")).toEqual(summaries["msg-1"]);
      expect(state.threadSummaries.get("msg-2")).toEqual(summaries["msg-2"]);
    });

    it("getThreadSummary should return the correct summary", () => {
      const summary = {
        id: "thread-1",
        replyCount: 3,
        lastReplyAt: "2024-01-01T00:00:00Z",
      };

      useThreadsStore.getState().setThreadSummary("msg-1", summary);

      expect(useThreadsStore.getState().getThreadSummary("msg-1")).toEqual(
        summary,
      );
      expect(
        useThreadsStore.getState().getThreadSummary("nonexistent"),
      ).toBeUndefined();
    });
  });
});
