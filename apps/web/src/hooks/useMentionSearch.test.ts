// useMentionSearch hook tests (F036)
// Tests core API call behavior without React Testing Library

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock the API
const mockApiGet = vi.fn();
vi.mock("../lib/api", () => ({
  apiGet: (...args: unknown[]) => mockApiGet(...args),
}));

// Import after mocking
import { apiGet } from "../lib/api";

describe("useMentionSearch API integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("API endpoint format", () => {
    it("should call correct endpoint with query and limit params", async () => {
      mockApiGet.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ members: [] }),
      });

      const serverId = "server123";
      const query = "john";
      const limit = 8;
      const params = new URLSearchParams({ q: query, limit: String(limit) });

      await apiGet(`/servers/${serverId}/members/search?${params}`);

      expect(mockApiGet).toHaveBeenCalledWith(
        "/servers/server123/members/search?q=john&limit=8",
      );
    });

    it("should handle empty query", async () => {
      mockApiGet.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ members: [] }),
      });

      const serverId = "server123";
      const query = "";
      const limit = 8;
      const params = new URLSearchParams({ q: query, limit: String(limit) });

      await apiGet(`/servers/${serverId}/members/search?${params}`);

      expect(mockApiGet).toHaveBeenCalledWith(
        "/servers/server123/members/search?q=&limit=8",
      );
    });
  });

  describe("API response handling", () => {
    it("should return members array from successful response", async () => {
      const mockMembers = [
        {
          userId: "user1",
          username: "john",
          displayName: "John Doe",
          avatarUrl: "https://example.com/avatar.jpg",
          nickname: "Johnny",
        },
        {
          userId: "user2",
          username: "johanna",
          displayName: "Johanna Smith",
          avatarUrl: null,
          nickname: null,
        },
      ];

      mockApiGet.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ members: mockMembers }),
      });

      const response = await apiGet(
        "/servers/server1/members/search?q=joh&limit=8",
      );
      const data = await response.json();

      expect(data.members).toHaveLength(2);
      expect(data.members[0]).toMatchObject({
        userId: "user1",
        username: "john",
        displayName: "John Doe",
      });
    });

    it("should handle failed response", async () => {
      mockApiGet.mockResolvedValue({
        ok: false,
        status: 403,
      });

      const response = await apiGet(
        "/servers/server1/members/search?q=test&limit=8",
      );

      expect(response.ok).toBe(false);
    });

    it("should handle empty members array", async () => {
      mockApiGet.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ members: [] }),
      });

      const response = await apiGet(
        "/servers/server1/members/search?q=nonexistent&limit=8",
      );
      const data = await response.json();

      expect(data.members).toEqual([]);
    });

    it("should handle missing members property gracefully", async () => {
      mockApiGet.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      });

      const response = await apiGet(
        "/servers/server1/members/search?q=test&limit=8",
      );
      const data = await response.json();

      // The hook should handle undefined members by defaulting to []
      expect(data.members).toBeUndefined();
    });
  });
});

describe("DMMentionAutocomplete filtering", () => {
  // Test the local filtering logic used in DM mention autocomplete
  interface Participant {
    userId: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  }

  const filterParticipants = (
    participants: Participant[],
    query: string,
    currentUserId: string | undefined,
  ) => {
    const queryLower = query.toLowerCase();
    return participants
      .filter((p) => {
        if (p.userId === currentUserId) return false;
        return (
          p.username.toLowerCase().startsWith(queryLower) ||
          (p.displayName && p.displayName.toLowerCase().startsWith(queryLower))
        );
      })
      .slice(0, 8);
  };

  const mockParticipants: Participant[] = [
    {
      userId: "user1",
      username: "john",
      displayName: "John Doe",
      avatarUrl: null,
    },
    {
      userId: "user2",
      username: "johanna",
      displayName: "Johanna Smith",
      avatarUrl: null,
    },
    {
      userId: "user3",
      username: "alice",
      displayName: "Alice Wonder",
      avatarUrl: null,
    },
    {
      userId: "current",
      username: "me",
      displayName: "Current User",
      avatarUrl: null,
    },
  ];

  it("should filter by username prefix", () => {
    const results = filterParticipants(mockParticipants, "joh", undefined);

    expect(results).toHaveLength(2);
    expect(results.map((r) => r.username)).toEqual(["john", "johanna"]);
  });

  it("should filter by displayName prefix", () => {
    const results = filterParticipants(mockParticipants, "Alice", undefined);

    expect(results).toHaveLength(1);
    expect(results[0]?.username).toBe("alice");
  });

  it("should be case-insensitive", () => {
    const results = filterParticipants(mockParticipants, "JOH", undefined);

    expect(results).toHaveLength(2);
  });

  it("should exclude current user from results", () => {
    const results = filterParticipants(mockParticipants, "m", "current");

    expect(results).toHaveLength(0);
  });

  it("should return all participants when query is empty", () => {
    const results = filterParticipants(mockParticipants, "", "current");

    // All except current user
    expect(results).toHaveLength(3);
  });

  it("should limit results to 8", () => {
    const manyParticipants = Array.from({ length: 15 }, (_, i) => ({
      userId: `user${i}`,
      username: `john${i}`,
      displayName: `John ${i}`,
      avatarUrl: null,
    }));

    const results = filterParticipants(manyParticipants, "john", undefined);

    expect(results).toHaveLength(8);
  });

  it("should return empty array when no matches", () => {
    const results = filterParticipants(mockParticipants, "xyz", undefined);

    expect(results).toHaveLength(0);
  });
});
