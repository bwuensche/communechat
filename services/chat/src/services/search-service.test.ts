// Search service tests for Chat Service
// Tests full-text search functionality

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as searchService from "./search-service";
import { normalizeDateParam } from "./search-service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    selectDistinct: vi.fn(),
    query: {
      messages: {
        findFirst: vi.fn(),
      },
      channels: {
        findMany: vi.fn(),
      },
    },
  },
  messages: {
    id: "id",
    channelId: "channelId",
    authorId: "authorId",
    content: "content",
    editedAt: "editedAt",
    deletedAt: "deletedAt",
    createdAt: "createdAt",
    mentionsUserIds: "mentionsUserIds",
    mentionsEveryone: "mentionsEveryone",
  },
  channels: {
    id: "id",
    serverId: "serverId",
    name: "name",
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  files: {
    id: "id",
    messageId: "messageId",
  },
  members: {
    userId: "userId",
    serverId: "serverId",
  },
}));

// Mock the permissions module
vi.mock("../lib/permissions", () => ({
  getViewableChannelIds: vi.fn(),
  checkChannelViewPermission: vi.fn(),
}));

import { getViewableChannelIds } from "../lib/permissions";
import { checkChannelViewPermission } from "../lib/permissions";

describe("Chat Service - Search Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("searchMessages", () => {
    it("should return NOT_MEMBER for non-members", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "hello",
        limit: 20,
        offset: 0,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return PERMISSION_DENIED when searching restricted channel", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2"], // User can only see these
      });
      (checkChannelViewPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Cannot view this channel",
        },
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "hello",
        channelId: "restricted-channel", // Not in allowed list
        limit: 20,
        offset: 0,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should allow search via fallback when channel not in getViewableChannelIds but direct check passes", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2"], // Missing channel3
      });
      (checkChannelViewPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    orderBy: vi.fn().mockReturnValue({
                      limit: vi.fn().mockReturnValue({
                        offset: vi.fn().mockResolvedValue([]),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 0 }]),
          }),
        };
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "hello",
        channelId: "channel3", // Not in allowed list but direct check passes
        limit: 20,
        offset: 0,
      });

      expect(checkChannelViewPermission).toHaveBeenCalledWith(
        "user1",
        "server1",
        "channel3",
      );
      expect(result.ok).toBe(true);
    });

    it("should return empty results when user has no viewable channels", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: [], // No accessible channels
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "hello",
        limit: 20,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(0);
        expect(result.value.results).toHaveLength(0);
      }
    });

    it("should search messages in allowed channels", async () => {
      const mockResults = [
        {
          message: {
            id: "msg1",
            content: "Hello world test message",
            editedAt: null,
            createdAt: new Date(),
          },
          channel: {
            id: "channel1",
            name: "general",
          },
          author: {
            id: "user2",
            username: "testuser",
            displayName: "Test User",
            avatarUrl: null,
          },
        },
      ];

      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2"],
      });

      // Mock the count query
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 1 }]),
            }),
          }),
        }),
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "hello",
        limit: 20,
        offset: 0,
      });

      expect(getViewableChannelIds).toHaveBeenCalledWith(
        "user1",
        "server1",
        "text",
      );
    });

    it("should filter by author when authorId provided", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages("user1", "server1", {
        q: "hello",
        authorId: "specific-author",
        limit: 20,
        offset: 0,
      });

      // The query should be called with author filter
      expect(db.select).toHaveBeenCalled();
    });

    it("should filter by date range when before/after provided", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages("user1", "server1", {
        q: "hello",
        before: "2025-01-01T00:00:00Z",
        after: "2024-01-01T00:00:00Z",
        limit: 20,
        offset: 0,
      });

      expect(db.select).toHaveBeenCalled();
    });

    it("should filter by hasLink when enabled", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages("user1", "server1", {
        q: "hello",
        hasLink: true,
        limit: 20,
        offset: 0,
      });

      expect(db.select).toHaveBeenCalled();
    });

    it("should search in specific channel when channelId provided", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2", "channel3"],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages("user1", "server1", {
        q: "hello",
        channelId: "channel2", // Specific channel
        limit: 20,
        offset: 0,
      });

      // Should only search in channel2, not all channels
      expect(db.select).toHaveBeenCalled();
    });

    it("should respect pagination with limit and offset", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 100 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages("user1", "server1", {
        q: "hello",
        limit: 10,
        offset: 20,
      });

      expect(db.select).toHaveBeenCalled();
    });
  });

  // =========================================================================
  // searchMessagesForAgent (F038)
  // =========================================================================
  describe("searchMessagesForAgent", () => {
    /** Helper to create a chainable select → from → innerJoin → innerJoin → where → orderBy → limit → offset */
    function chainableAgentSearch(results: unknown[]) {
      return {
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockResolvedValue(results),
                  }),
                }),
              }),
            }),
          }),
        }),
      };
    }

    function chainableCount(count: number) {
      return {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count }]),
        }),
      };
    }

    function chainableChannelResolve(ids: Array<{ id: string }>) {
      return {
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(ids),
        }),
      };
    }

    function chainableUserResolve(results: Array<{ id: string }>) {
      return {
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue(results),
            }),
          }),
        }),
      };
    }

    function chainableFacets(results: unknown[]) {
      return {
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              groupBy: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue(results),
                }),
              }),
            }),
          }),
        }),
      };
    }

    it("returns NOT_MEMBER for non-members", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "hello",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("returns empty results when user has no viewable channels", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: [],
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(0);
        expect(result.value.results).toHaveLength(0);
      }
    });

    it("intersects requested channel IDs with allowed channels", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1", "ch2", "ch3"],
      });
      // ch-restricted is not in allowed set and fails direct check too
      (checkChannelViewPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Cannot view this channel",
        },
      });

      // Request channels ch2 and ch-restricted (not in allowed set)
      // Should only search ch2
      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          // Main search query
          return chainableAgentSearch([]);
        }
        // Count query
        return chainableCount(0);
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
          channelIds: ["ch2", "ch-restricted"],
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(0);
      }
      expect(getViewableChannelIds).toHaveBeenCalledWith(
        "user1",
        "server1",
        "text",
      );
    });

    it("returns empty results when all requested channels are restricted", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1", "ch2"],
      });
      (checkChannelViewPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Cannot view this channel",
        },
      });

      // Request only channels that are not in the allowed set
      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
          channelIds: ["ch-secret1", "ch-secret2"],
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(0);
        expect(result.value.results).toHaveLength(0);
      }
    });

    it("resolves channel names to IDs and intersects with allowed", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1", "ch2"],
      });

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          // Channel name resolution query
          return chainableChannelResolve([{ id: "ch1" }]);
        }
        if (callCount === 2) {
          // Main search query
          return chainableAgentSearch([]);
        }
        // Count query
        return chainableCount(0);
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
          channelNames: ["general"],
        },
      );

      expect(result.ok).toBe(true);
      // The channel name resolution query should have been called
      expect(db.select).toHaveBeenCalled();
    });

    it("returns empty results when from username is not found", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // Username resolution returns no results
      (db.select as any) = vi.fn().mockReturnValue(chainableUserResolve([]));

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
          from: "nonexistent-user",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(0);
        expect(result.value.results).toHaveLength(0);
      }
    });

    it("returns compact message format with plain-text highlights", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      const mockSearchResults = [
        {
          message: {
            id: "msg1",
            content:
              "Hello world. This is a test message. The weather is nice.",
            createdAt: new Date("2025-01-15T10:00:00Z"),
            editedAt: null,
          },
          author: {
            id: "user2",
            username: "alice",
          },
          channel: {
            id: "ch1",
            name: "general",
          },
        },
      ];

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return chainableAgentSearch(mockSearchResults);
        }
        return chainableCount(1);
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(1);
        expect(result.value.results).toHaveLength(1);

        const [r] = result.value.results;
        expect(r).toBeDefined();
        if (!r) {
          return;
        }
        expect(r.message.id).toBe("msg1");
        expect(r.message.authorName).toBe("alice");
        expect(r.message.authorId).toBe("user2");
        expect(r.message.createdAt).toBe("2025-01-15T10:00:00.000Z");
        expect(r.channelName).toBe("general");

        // Highlights should be plain text (no HTML <mark> tags)
        expect(r.highlights.length).toBeGreaterThan(0);
        for (const h of r.highlights) {
          expect(h).not.toContain("<mark>");
          expect(h).not.toContain("</mark>");
        }
        // Should contain the sentence with "test"
        expect(r.highlights[0]).toContain("test");
      }
    });

    it("caps limit to 100 even if higher value is passed", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      const limitFn = vi.fn().mockReturnValue({
        offset: vi.fn().mockResolvedValue([]),
      });

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    orderBy: vi.fn().mockReturnValue({
                      limit: limitFn,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return chainableCount(0);
      });

      await searchService.searchMessagesForAgent("user1", "server1", {
        q: "test",
        limit: 500,
      });

      // The limit function should have been called with 100, not 500
      expect(limitFn).toHaveBeenCalledWith(100);
    });

    it("includes facets when requested", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1", "ch2"],
      });

      const mockSearchResults = [
        {
          message: {
            id: "msg1",
            content: "Hello test",
            createdAt: new Date("2025-01-15T10:00:00Z"),
            editedAt: null,
          },
          author: { id: "user2", username: "alice" },
          channel: { id: "ch1", name: "general" },
        },
      ];

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          // Main search results
          return chainableAgentSearch(mockSearchResults);
        }
        if (callCount === 2) {
          // Count query
          return chainableCount(1);
        }
        if (callCount === 3) {
          // Channel facets
          return chainableFacets([{ name: "general", count: 1 }]);
        }
        // Author facets
        return chainableFacets([{ name: "alice", count: 1 }]);
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
          includeFacets: true,
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.facets).toBeDefined();
        expect(result.value.facets!.byChannel).toHaveLength(1);
        expect(result.value.facets!.byChannel[0]?.name).toBe("general");
        expect(result.value.facets!.byAuthor).toHaveLength(1);
        expect(result.value.facets!.byAuthor[0]?.name).toBe("alice");
      }
    });

    it("does not include facets when not requested", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      const mockSearchResults = [
        {
          message: {
            id: "msg1",
            content: "Hello test",
            createdAt: new Date("2025-01-15T10:00:00Z"),
            editedAt: null,
          },
          author: { id: "user2", username: "alice" },
          channel: { id: "ch1", name: "general" },
        },
      ];

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return chainableAgentSearch(mockSearchResults);
        }
        return chainableCount(1);
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "test",
          includeFacets: false,
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.facets).toBeUndefined();
      }
    });

    it("truncates long message content in results", async () => {
      const longContent = "A".repeat(400);

      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      const mockSearchResults = [
        {
          message: {
            id: "msg1",
            content: longContent,
            createdAt: new Date("2025-01-15T10:00:00Z"),
            editedAt: null,
          },
          author: { id: "user2", username: "alice" },
          channel: { id: "ch1", name: "general" },
        },
      ];

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return chainableAgentSearch(mockSearchResults);
        }
        return chainableCount(1);
      });

      const result = await searchService.searchMessagesForAgent(
        "user1",
        "server1",
        {
          q: "A",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        const [firstResult] = result.value.results;
        // Content should be truncated to 300 chars + "..."
        expect(firstResult?.message.content.length ?? 0).toBeLessThanOrEqual(
          303,
        );
      }
    });

    it("uses default limit of 25 when not specified", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      const limitFn = vi.fn().mockReturnValue({
        offset: vi.fn().mockResolvedValue([]),
      });

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    orderBy: vi.fn().mockReturnValue({
                      limit: limitFn,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return chainableCount(0);
      });

      await searchService.searchMessagesForAgent("user1", "server1", {
        q: "test",
        // no limit specified
      });

      expect(limitFn).toHaveBeenCalledWith(25);
    });
  });

  // =========================================================================
  // normalizeDateParam
  // =========================================================================
  describe("normalizeDateParam", () => {
    it("converts date-only 'before' to end of day UTC", () => {
      const result = normalizeDateParam("2025-02-10", "before");
      expect(result).toEqual(new Date("2025-02-10T23:59:59.999Z"));
    });

    it("converts date-only 'after' to start of day UTC", () => {
      const result = normalizeDateParam("2025-02-10", "after");
      expect(result).toEqual(new Date("2025-02-10T00:00:00.000Z"));
    });

    it("passes through full ISO datetime for 'before'", () => {
      const result = normalizeDateParam("2025-02-10T14:30:00Z", "before");
      expect(result).toEqual(new Date("2025-02-10T14:30:00Z"));
    });

    it("passes through full ISO datetime for 'after'", () => {
      const result = normalizeDateParam("2025-02-10T14:30:00Z", "after");
      expect(result).toEqual(new Date("2025-02-10T14:30:00Z"));
    });

    it("passes through ISO datetime with milliseconds", () => {
      const result = normalizeDateParam("2025-02-10T14:30:00.500Z", "before");
      expect(result).toEqual(new Date("2025-02-10T14:30:00.500Z"));
    });

    it("passes through ISO datetime with timezone offset", () => {
      const result = normalizeDateParam("2025-02-10T14:30:00+05:00", "after");
      expect(result).toEqual(new Date("2025-02-10T14:30:00+05:00"));
    });
  });
});
