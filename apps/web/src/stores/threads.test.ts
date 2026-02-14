/**
 * Threads Store Tests
 * Tests for threads store with focus on CSRF token handling
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useThreadsStore } from "./threads";

// Mock fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

// Mock document.cookie for CSRF token
let mockCookie = "";
Object.defineProperty(document, "cookie", {
  get: () => mockCookie,
  set: (value: string) => {
    mockCookie = value;
  },
  configurable: true,
});

// Helper to set CSRF token cookie
function setCsrfToken(token: string) {
  mockCookie = `csrf_token=${encodeURIComponent(token)}`;
}

// Helper to clear CSRF token cookie
function clearCsrfToken() {
  mockCookie = "";
}

describe("threads store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearCsrfToken();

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
    it("should include CSRF token in POST request header", async () => {
      const csrfToken = "test-csrf-token-12345";
      setCsrfToken(csrfToken);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ summaries: {} }),
      });

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        "/api/v1/threads/summaries",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          }),
          credentials: "include",
          body: JSON.stringify({ messageIds: ["msg-1", "msg-2"] }),
        }),
      );
    });

    it("should work without CSRF token (graceful degradation)", async () => {
      // No CSRF token set
      clearCsrfToken();

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ summaries: {} }),
      });

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1"]);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      // Should still make the request, just without CSRF header
      const callArgs = mockFetch.mock.calls[0];
      expect(callArgs[0]).toBe("/api/v1/threads/summaries");
      expect(callArgs[1].method).toBe("POST");
      expect(callArgs[1].headers["Content-Type"]).toBe("application/json");
      // X-CSRF-Token should not be present when no token available
      expect(callArgs[1].headers["X-CSRF-Token"]).toBeUndefined();
    });

    it("should update thread summaries on successful response", async () => {
      setCsrfToken("test-token");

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

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ summaries: mockSummaries }),
      });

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
      setCsrfToken("test-token");

      await useThreadsStore.getState().fetchThreadSummaries([]);

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("should handle fetch errors gracefully", async () => {
      setCsrfToken("test-token");

      mockFetch.mockRejectedValueOnce(new Error("Network error"));

      // Should not throw
      await expect(
        useThreadsStore.getState().fetchThreadSummaries(["msg-1"]),
      ).resolves.not.toThrow();
    });

    it("should handle non-ok response gracefully", async () => {
      setCsrfToken("test-token");

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: "Forbidden",
      });

      // Should not throw and should not update summaries
      await useThreadsStore.getState().fetchThreadSummaries(["msg-1"]);

      const state = useThreadsStore.getState();
      expect(state.threadSummaries.size).toBe(0);
    });

    it("should use credentials include for cookie auth", async () => {
      setCsrfToken("test-token");

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ summaries: {} }),
      });

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1"]);

      expect(mockFetch.mock.calls[0][1]).toMatchObject({
        credentials: "include",
      });
    });

    it("should skip already-fetched IDs on second call", async () => {
      setCsrfToken("test-token");

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ summaries: {} }),
      });

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Second call with the same IDs should make zero fetch calls
      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("should only fetch new IDs on incremental calls", async () => {
      setCsrfToken("test-token");

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ summaries: {} }),
      });

      await useThreadsStore.getState().fetchThreadSummaries(["msg-1", "msg-2"]);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Call with a mix of old + new IDs
      await useThreadsStore
        .getState()
        .fetchThreadSummaries(["msg-1", "msg-2", "msg-3"]);
      expect(mockFetch).toHaveBeenCalledTimes(2);

      // Only the new ID should be in the second request
      const secondCall = mockFetch.mock.calls[1];
      expect(JSON.parse(secondCall[1].body)).toEqual({
        messageIds: ["msg-3"],
      });
    });

    it("should chunk >100 IDs into parallel batch requests", async () => {
      setCsrfToken("test-token");

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            summaries: {
              "msg-0": {
                id: "thread-0",
                replyCount: 1,
                lastReplyAt: null,
              },
            },
          }),
      });

      // Generate 150 message IDs
      const ids = Array.from({ length: 150 }, (_, i) => `msg-${i}`);

      await useThreadsStore.getState().fetchThreadSummaries(ids);

      // Should produce 2 requests: batch of 100 + batch of 50
      expect(mockFetch).toHaveBeenCalledTimes(2);

      const firstBatch = JSON.parse(mockFetch.mock.calls[0][1].body).messageIds;
      const secondBatch = JSON.parse(
        mockFetch.mock.calls[1][1].body,
      ).messageIds;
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
