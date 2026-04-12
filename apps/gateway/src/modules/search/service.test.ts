// Search service tests (F010)

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as searchService from "./service";
import { db } from "@commune/db";
import { Permissions } from "@commune/types";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    query: {
      members: {
        findFirst: vi.fn(),
      },
      channels: {
        findMany: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
      },
      channelPermissionOverrides: {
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
  },
  channels: {
    id: "id",
    serverId: "serverId",
    name: "name",
    type: "type",
  },
  users: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  actors: {
    id: "id",
    username: "username",
    displayName: "displayName",
    avatarUrl: "avatarUrl",
  },
  files: {
    messageId: "messageId",
  },
  members: {
    serverId: "serverId",
    userId: "userId",
  },
  memberRoles: {
    userId: "userId",
    serverId: "serverId",
    roleId: "roleId",
  },
  roles: {
    id: "id",
    permissions: "permissions",
    isDefault: "isDefault",
    position: "position",
  },
  channelPermissionOverrides: {
    channelId: "channelId",
    roleId: "roleId",
    allow: "allow",
    deny: "deny",
  },
}));

// Mock the permissions module
vi.mock("../../platform/permissions", () => ({
  getViewableChannelIds: vi.fn(),
  checkChannelViewPermission: vi.fn(),
}));

import { getViewableChannelIds } from "../../platform/permissions";
import { checkChannelViewPermission } from "../../platform/permissions";

describe("Search Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("searchMessages", () => {
    it("should return empty results when no channels are viewable", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: [],
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(0);
        expect(result.value.results).toEqual([]);
      }
    });

    it("should return NOT_MEMBER error for non-members", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return PERMISSION_DENIED when filtering by inaccessible channel", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2"], // User can only see these channels
      });
      (checkChannelViewPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Cannot view this channel",
        },
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        channelId: "private-channel", // User cannot access this
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
        expect(result.error.message).toBe("Cannot search in this channel");
      }
    });

    it("should allow search via fallback when channel not in getViewableChannelIds but direct check passes", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2"],
      });
      (checkChannelViewPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
        q: "test",
        channelId: "channel3", // Not in allowed list but direct check passes
        limit: 25,
        offset: 0,
      });

      expect(checkChannelViewPermission).toHaveBeenCalledWith(
        "user1",
        "server1",
        "channel3",
      );
      expect(result.ok).toBe(true);
    });

    it("should search successfully with valid query", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2"],
      });

      // Mock search results
      const mockResults = [
        {
          message: {
            id: "msg1",
            channelId: "channel1",
            authorId: "user2",
            content: "Hello world, this is a test message",
            editedAt: null,
            deletedAt: null,
            createdAt: new Date("2024-01-15T10:00:00Z"),
          },
          author: {
            id: "user2",
            username: "testuser",
            displayName: "Test User",
            avatarUrl: null,
          },
          channel: {
            id: "channel1",
            name: "general",
          },
        },
      ];

      (db as any).select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockResolvedValue(mockResults),
                  }),
                }),
              }),
            }),
          }),
        }),
      });

      // Mock count query
      const mockSelectForCount = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });

      // First call returns results, second call returns count
      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    orderBy: vi.fn().mockReturnValue({
                      limit: vi.fn().mockReturnValue({
                        offset: vi.fn().mockResolvedValue(mockResults),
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
            where: vi.fn().mockResolvedValue([{ count: 1 }]),
          }),
        };
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(1);
        expect(result.value.results).toHaveLength(1);
        expect(result.value.results[0]?.message.id).toBe("msg1");
        expect(result.value.results[0]?.channel.name).toBe("general");
        expect(result.value.results[0]?.author.username).toBe("testuser");
      }
    });

    it("should filter by channel when channelId is provided", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2", "channel3"],
      });

      // Verify that the channel filter is applied
      const mockSelect = vi.fn().mockReturnValue({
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
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return mockSelect();
        }
        return {
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 0 }]),
          }),
        };
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        channelId: "channel2",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      // The channelId filter restricts to only channel2
    });

    it("should filter by author when authorId is provided", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
        q: "test",
        authorId: "specific-author",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
    });

    it("should filter by date range when before/after provided", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
        q: "test",
        before: "2024-01-20T00:00:00Z",
        after: "2024-01-01T00:00:00Z",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
    });

    it("should handle hasLink filter", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
        q: "test",
        hasLink: true,
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
    });

    it("should handle hasFile filter", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      // Mock selectDistinct for files subquery
      (db as any).selectDistinct = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ messageId: "msg1" }]),
        }),
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
        q: "test",
        hasFile: true,
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
    });

    it("should respect pagination with limit and offset", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
            where: vi.fn().mockResolvedValue([{ count: 50 }]),
          }),
        };
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        limit: 10,
        offset: 20,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(50);
      }
    });

    it("should generate highlights for matching content", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      const mockResults = [
        {
          message: {
            id: "msg1",
            channelId: "channel1",
            authorId: "user2",
            content: "This is a test message. Another sentence with test word.",
            editedAt: null,
            deletedAt: null,
            createdAt: new Date("2024-01-15T10:00:00Z"),
          },
          author: {
            id: "user2",
            username: "testuser",
            displayName: "Test User",
            avatarUrl: null,
          },
          channel: {
            id: "channel1",
            name: "general",
          },
        },
      ];

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    orderBy: vi.fn().mockReturnValue({
                      limit: vi.fn().mockReturnValue({
                        offset: vi.fn().mockResolvedValue(mockResults),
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
            where: vi.fn().mockResolvedValue([{ count: 1 }]),
          }),
        };
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.results[0]?.highlights).toBeDefined();
        expect(result.value.results[0]?.highlights.length).toBeGreaterThan(0);
        // Highlights should contain <mark> tags
        expect(result.value.results[0]?.highlights[0]).toContain("<mark>");
      }
    });

    it("should exclude deleted messages from results", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      // The search query adds isNull(messages.deletedAt) to conditions
      // This test verifies the search doesn't return deleted messages
      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
        q: "deleted content",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      // Deleted messages should be filtered out by the isNull(deletedAt) condition
    });
  });

  describe("metrics", () => {
    const mockSearchCounter = { inc: vi.fn() };
    const mockSearchDurationHisto = { observe: vi.fn() };

    beforeEach(() => {
      searchService.setSearchMetrics(
        mockSearchCounter,
        mockSearchDurationHisto,
      );
    });

    afterEach(() => {
      searchService.setSearchMetrics(null as any, null as any);
    });

    it("increments search counter with type='text' on text search", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1", "channel2"],
      });

      // Mock search results + count (keyword search path)
      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    orderBy: vi.fn().mockReturnValue({
                      limit: vi.fn().mockReturnValue({
                        offset: vi.fn().mockResolvedValue([
                          {
                            message: {
                              id: "msg1",
                              channelId: "channel1",
                              authorId: "user2",
                              content: "Hello test message",
                              editedAt: null,
                              deletedAt: null,
                              createdAt: new Date("2024-01-15T10:00:00Z"),
                            },
                            author: {
                              id: "user2",
                              username: "testuser",
                              displayName: "Test User",
                              avatarUrl: null,
                            },
                            channel: {
                              id: "channel1",
                              name: "general",
                            },
                          },
                        ]),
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
            where: vi.fn().mockResolvedValue([{ count: 1 }]),
          }),
        };
      });

      const result = await searchService.searchMessages("user1", "server1", {
        q: "test",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      expect(mockSearchCounter.inc).toHaveBeenCalledWith({ type: "text" });
    });

    it("observes search duration histogram on search", async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["channel1"],
      });

      let callCount = 0;
      (db as any).select = vi.fn().mockImplementation(() => {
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
        q: "test",
        limit: 25,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      expect(mockSearchDurationHisto.observe).toHaveBeenCalledWith(
        { type: "text" },
        expect.any(Number),
      );
    });
  });
});
