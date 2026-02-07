// Agent Context Service tests (F038)
// Tests channel context retrieval and activity polling for agents

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock @commune/db before importing service
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    selectDistinct: vi.fn(),
    query: {
      channels: {
        findFirst: vi.fn(),
      },
    },
  },
  messages: {
    id: "id",
    channelId: "channelId",
    authorId: "authorId",
    content: "content",
    threadId: "threadId",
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
    topic: "topic",
    type: "type",
  },
  users: {
    id: "id",
    username: "username",
  },
  files: {
    id: "id",
    channelId: "channelId",
    uploaderId: "uploaderId",
    filename: "filename",
    contentType: "contentType",
    size: "size",
    createdAt: "createdAt",
  },
  bots: {
    id: "id",
    userId: "userId",
  },
  agentMemory: {
    id: "id",
    userId: "userId",
    key: "key",
    value: "value",
  },
  members: {
    userId: "userId",
    serverId: "serverId",
  },
}));

// Mock permissions
vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
  getViewableChannelIds: vi.fn(),
}));

// Mock pin-service
vi.mock("./pin-service", () => ({
  getPinnedMessages: vi.fn(),
}));

// Mock thread-service
vi.mock("./thread-service", () => ({
  getThreadSummariesForMessages: vi.fn(),
}));

import { db } from "@commune/db";
import { getViewableChannelIds } from "../lib/permissions";
import { getPinnedMessages } from "./pin-service";
import { getThreadSummariesForMessages } from "./thread-service";
import { getChannelContext, getChannelActivity } from "./agent-context-service";

// --- Helpers ---

const mockChannel = {
  id: "ch1",
  serverId: "srv1",
  name: "general",
  topic: "General discussion",
  type: "text",
};

function makeMockMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: "msg1",
    content: "Hello world",
    createdAt: new Date("2025-01-15T10:00:00Z"),
    editedAt: null,
    authorId: "user2",
    authorName: "alice",
    ...overrides,
  };
}

/** Create a chainable select mock ending with .limit() */
function chainableSelect(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue(results),
          }),
        }),
      }),
    }),
  });
}

/** Create a chainable select mock ending with .groupBy() (for participants) */
function chainableSelectGroupBy(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          groupBy: vi.fn().mockResolvedValue(results),
        }),
      }),
    }),
  });
}

/** Create a chainable select mock ending with .where() (for count queries) */
function chainableSelectWhere(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(results),
    }),
  });
}

/** Create a chainable selectDistinct mock ending with .where() */
function chainableSelectDistinctWhere(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(results),
      }),
    }),
  });
}

describe("Agent Context Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // =========================================================================
  // getChannelContext
  // =========================================================================
  describe("getChannelContext", () => {
    it("returns CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await getChannelContext("nonexistent", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("returns NOT_MEMBER for non-members", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await getChannelContext("ch1", "stranger");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
      expect(getViewableChannelIds).toHaveBeenCalledWith("stranger", "srv1");
    });

    it("returns PERMISSION_DENIED for restricted channels", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch2", "ch3"], // ch1 is NOT in the viewable set
      });

      const result = await getChannelContext("ch1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("returns compact messages in oldest-first order", async () => {
      const msg1 = makeMockMessage({
        id: "msg1",
        content: "First",
        createdAt: new Date("2025-01-15T10:00:00Z"),
        authorId: "user2",
        authorName: "alice",
      });
      const msg2 = makeMockMessage({
        id: "msg2",
        content: "Second",
        createdAt: new Date("2025-01-15T11:00:00Z"),
        authorId: "user3",
        authorName: "bob",
      });

      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // Messages are returned desc from DB, so msg2 first
      db.select = chainableSelect([msg2, msg1]);

      const result = await getChannelContext("ch1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        // Should be reversed to oldest-first
        expect(result.value.messages).toHaveLength(2);
        expect(result.value.messages[0].id).toBe("msg1");
        expect(result.value.messages[0].content).toBe("First");
        expect(result.value.messages[0].authorName).toBe("alice");
        expect(result.value.messages[1].id).toBe("msg2");
        expect(result.value.messages[1].content).toBe("Second");

        // Channel info should be present
        expect(result.value.channel.id).toBe("ch1");
        expect(result.value.channel.name).toBe("general");
        expect(result.value.channel.topic).toBe("General discussion");
      }
    });

    it("includes pins when requested via include option", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });
      db.select = chainableSelect([]);

      (getPinnedMessages as any).mockResolvedValue({
        ok: true,
        value: [
          {
            id: "pin1",
            content: "Important announcement",
            author: { id: "user2", username: "alice" },
            pinnedAt: new Date("2025-01-10T08:00:00Z"),
          },
        ],
      });

      const result = await getChannelContext("ch1", "user1", {
        include: ["pins"],
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.pins).toBeDefined();
        expect(result.value.pins).toHaveLength(1);
        expect(result.value.pins![0].id).toBe("pin1");
        expect(result.value.pins![0].content).toBe("Important announcement");
        expect(result.value.pins![0].authorName).toBe("alice");
        expect(result.value.pins![0].pinnedAt).toBe("2025-01-10T08:00:00.000Z");
      }
      expect(getPinnedMessages).toHaveBeenCalledWith("ch1", "user1");
    });

    it("includes participants when requested", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // First db.select call is for messages
      const messageSelectMock = chainableSelect([]);
      // Second db.select call is for participants
      const participantSelectMock = chainableSelectGroupBy([
        {
          authorId: "user2",
          authorName: "alice",
          messageCount: 5,
          lastMessageAt: new Date("2025-01-15T12:00:00Z"),
        },
        {
          authorId: "user3",
          authorName: "bob",
          messageCount: 3,
          lastMessageAt: new Date("2025-01-15T11:30:00Z"),
        },
      ]);

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return messageSelectMock();
        }
        return participantSelectMock();
      });

      const result = await getChannelContext("ch1", "user1", {
        include: ["participants"],
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.participants).toBeDefined();
        expect(result.value.participants).toHaveLength(2);
        expect(result.value.participants![0].name).toBe("alice");
        expect(result.value.participants![0].id).toBe("user2");
        expect(result.value.participants![0].messageCount).toBe(5);
        expect(result.value.participants![1].name).toBe("bob");
      }
    });

    it("includes files when requested", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // First db.select for messages, second for files
      const messageSelectMock = chainableSelect([]);
      const fileSelectMock = chainableSelect([
        {
          id: "file1",
          filename: "report.pdf",
          contentType: "application/pdf",
          size: 1024,
          createdAt: new Date("2025-01-14T09:00:00Z"),
          uploaderName: "alice",
        },
      ]);

      let callCount = 0;
      (db.select as any) = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return messageSelectMock();
        }
        return fileSelectMock();
      });

      const result = await getChannelContext("ch1", "user1", {
        include: ["files"],
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.recentFiles).toBeDefined();
        expect(result.value.recentFiles).toHaveLength(1);
        expect(result.value.recentFiles![0].id).toBe("file1");
        expect(result.value.recentFiles![0].filename).toBe("report.pdf");
        expect(result.value.recentFiles![0].contentType).toBe(
          "application/pdf",
        );
        expect(result.value.recentFiles![0].size).toBe(1024);
        expect(result.value.recentFiles![0].uploaderName).toBe("alice");
      }
    });

    it("respects since time filter", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      const recentMsg = makeMockMessage({
        id: "msg-recent",
        content: "Recent message",
        createdAt: new Date("2025-01-15T12:00:00Z"),
      });

      db.select = chainableSelect([recentMsg]);

      const result = await getChannelContext("ch1", "user1", {
        since: "2025-01-15T10:00:00Z",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages).toHaveLength(1);
        expect(result.value.messages[0].id).toBe("msg-recent");
      }
      // Verify db.select was called (the since filter is applied in the where clause)
      expect(db.select).toHaveBeenCalled();
    });

    it("limits messages to requested limit", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // Create 3 messages but request limit of 2
      const msgs = [
        makeMockMessage({
          id: "msg3",
          createdAt: new Date("2025-01-15T12:00:00Z"),
        }),
        makeMockMessage({
          id: "msg2",
          createdAt: new Date("2025-01-15T11:00:00Z"),
        }),
      ];

      // The service passes Math.min(limit, 100) to the DB query
      const limitFn = vi.fn().mockResolvedValue(msgs);
      db.select = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: limitFn,
              }),
            }),
          }),
        }),
      });

      const result = await getChannelContext("ch1", "user1", { limit: 2 });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages).toHaveLength(2);
      }
      // Verify the limit was passed to the query chain
      expect(limitFn).toHaveBeenCalledWith(2);
    });
  });

  // =========================================================================
  // getChannelActivity
  // =========================================================================
  describe("getChannelActivity", () => {
    it("returns CHANNEL_NOT_FOUND for invalid channel", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await getChannelActivity(
        "nonexistent",
        "user1",
        "2025-01-01T00:00:00Z",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("returns NOT_MEMBER for non-members", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await getChannelActivity(
        "ch1",
        "stranger",
        "2025-01-01T00:00:00Z",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("returns PERMISSION_DENIED for restricted channels", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch2", "ch3"], // ch1 is NOT in the viewable set
      });

      const result = await getChannelActivity(
        "ch1",
        "user1",
        "2025-01-01T00:00:00Z",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("returns message count, participants, and hasMentions", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // Three sequential db.select calls:
      // 1. count query (messageCount)
      // 2. selectDistinct (participants)
      // 3. count query (mentions)
      db.select = vi
        .fn()
        // First call: message count
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 7 }]),
          }),
        })
        // Third call: mention count
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 0 }]),
          }),
        });

      // selectDistinct for participants
      (db as any).selectDistinct = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              { id: "user2", name: "alice" },
              { id: "user3", name: "bob" },
            ]),
          }),
        }),
      });

      const result = await getChannelActivity(
        "ch1",
        "user1",
        "2025-01-15T00:00:00Z",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messageCount).toBe(7);
        expect(result.value.participants).toHaveLength(2);
        expect(result.value.participants[0]).toEqual({
          name: "alice",
          id: "user2",
        });
        expect(result.value.participants[1]).toEqual({
          name: "bob",
          id: "user3",
        });
        expect(result.value.hasMentions).toBe(false);
      }
    });

    it("correctly identifies mentions via mentionsUserIds", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // Message count
      db.select = vi
        .fn()
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 3 }]),
          }),
        })
        // Mention count - user is mentioned in 1 message
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 1 }]),
          }),
        });

      (db as any).selectDistinct = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ id: "user2", name: "alice" }]),
          }),
        }),
      });

      const result = await getChannelActivity(
        "ch1",
        "user1",
        "2025-01-15T00:00:00Z",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.hasMentions).toBe(true);
        expect(result.value.messageCount).toBe(3);
      }
    });

    it("correctly identifies mentions via mentionsEveryone", async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(mockChannel);
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ["ch1"],
      });

      // The SQL query checks both mentionsEveryone = true OR mentionsUserIds contains userId
      // When mentionsEveryone is true, the count will be > 0
      db.select = vi
        .fn()
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 5 }]),
          }),
        })
        // Mention count includes @everyone
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 2 }]),
          }),
        });

      (db as any).selectDistinct = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await getChannelActivity(
        "ch1",
        "user1",
        "2025-01-15T00:00:00Z",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.hasMentions).toBe(true);
      }
    });
  });
});
