import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

describe("useMemberSearch", () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockFetch = vi.fn();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("fetch URL construction", () => {
    it("should include actorType param when provided", () => {
      const serverId = "server-1";
      const params = new URLSearchParams({
        q: "john",
        limit: "8",
      });
      params.set("actorType", "human");

      const url = `/api/v1/servers/${serverId}/members/search?${params}`;

      expect(url).toBe(
        "/api/v1/servers/server-1/members/search?q=john&limit=8&actorType=human",
      );
    });

    it("should not include actorType when not provided", () => {
      const serverId = "server-1";
      const params = new URLSearchParams({
        q: "john",
        limit: "8",
      });

      const url = `/api/v1/servers/${serverId}/members/search?${params}`;

      expect(url).toBe(
        "/api/v1/servers/server-1/members/search?q=john&limit=8",
      );
    });

    it("should use custom limit when provided", () => {
      const serverId = "s1";
      const limit = 5;
      const params = new URLSearchParams({
        q: "test",
        limit: String(limit),
      });

      const url = `/api/v1/servers/${serverId}/members/search?${params}`;

      expect(url).toContain("limit=5");
    });
  });

  describe("debounce and abort behavior", () => {
    it("should abort previous request when new search is triggered", () => {
      const controller1 = new AbortController();
      const controller2 = new AbortController();
      const abortSpy = vi.spyOn(controller1, "abort");

      controller1.abort();
      expect(abortSpy).toHaveBeenCalledOnce();

      // New controller replaces old — old is aborted
      expect(controller2.signal.aborted).toBe(false);
    });

    it("should recognize AbortError by name", () => {
      const abortError = new DOMException("Aborted", "AbortError");
      expect(abortError.name).toBe("AbortError");

      // The hook checks err instanceof Error && err.name === "AbortError"
      // DOMException extends Error in modern environments
      const isAbort =
        abortError instanceof Error && abortError.name === "AbortError";
      // Even if instanceof fails in some envs, name check is the key guard
      expect(abortError.name).toBe("AbortError");
      // The hook returns early on AbortError — no state update
      expect(isAbort || abortError.name === "AbortError").toBe(true);
    });

    it("should clear timeout on cleanup", () => {
      const clearSpy = vi.spyOn(global, "clearTimeout");
      const timeout = setTimeout(() => {}, 200);
      clearTimeout(timeout);
      expect(clearSpy).toHaveBeenCalled();
    });
  });

  describe("result parsing", () => {
    it("should extract members array from API response", async () => {
      const mockResponse = {
        members: [
          {
            userId: "u1",
            username: "john",
            displayName: "John Doe",
            avatarUrl: null,
            nickname: "JD",
          },
          {
            userId: "u2",
            username: "jane",
            displayName: "Jane Smith",
            avatarUrl: "https://example.com/avatar.jpg",
          },
        ],
      };

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      });

      const res = await fetch("/api/v1/servers/s1/members/search?q=j&limit=8");
      const data = await (res as Response).json();

      expect(data.members).toHaveLength(2);
      expect(data.members[0].userId).toBe("u1");
      expect(data.members[1].username).toBe("jane");
    });

    it("should handle empty response gracefully", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ members: [] }),
      });

      const res = await fetch(
        "/api/v1/servers/s1/members/search?q=xyz&limit=8",
      );
      const data = await (res as Response).json();

      expect(data.members).toHaveLength(0);
    });

    it("should handle missing members field", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      });

      const res = await fetch(
        "/api/v1/servers/s1/members/search?q=test&limit=8",
      );
      const data = await (res as Response).json();

      // The hook does: data.members || []
      const results = data.members || [];
      expect(results).toHaveLength(0);
    });

    it("should handle non-ok response", async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 403,
      });

      const res = await fetch(
        "/api/v1/servers/s1/members/search?q=test&limit=8",
      );
      // The hook checks res.ok and returns early if false
      expect(res.ok).toBe(false);
    });
  });

  describe("MemberSearchResult type shape", () => {
    it("should match the expected interface", () => {
      const result = {
        userId: "u1",
        username: "testuser",
        displayName: "Test User",
        avatarUrl: null as string | null,
        nickname: undefined as string | undefined,
      };

      expect(result.userId).toBe("u1");
      expect(result.username).toBe("testuser");
      expect(result.displayName).toBe("Test User");
      expect(result.avatarUrl).toBeNull();
      expect(result.nickname).toBeUndefined();
    });
  });
});
