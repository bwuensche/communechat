// Agent Thread Service tests (F043)
// Tests thread discovery, context, activity, and batch message fetch for agents

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock @commune/db before importing service
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    query: {
      members: {
        findFirst: vi.fn(),
      },
    },
  },
  threads: {
    id: "id",
    channelId: "channelId",
    parentMessageId: "parentMessageId",
    creatorId: "creatorId",
    replyCount: "replyCount",
    lastReplyAt: "lastReplyAt",
    lastReplyAuthorId: "lastReplyAuthorId",
    archivedAt: "archivedAt",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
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
  },
  channels: {
    id: "id",
    serverId: "serverId",
    name: "name",
  },
  users: {
    id: "id",
    username: "username",
  },
  members: {
    userId: "userId",
    serverId: "serverId",
  },
}));

import { db } from "@commune/db";
import {
  getAgentThreads,
  getAgentThreadContext,
  getAgentThreadActivity,
  batchGetMessages,
} from "./agent-thread-service";

// --- Helpers ---

const NOW = new Date("2026-02-15T10:00:00Z");
const EARLIER = new Date("2026-02-14T10:00:00Z");

function makeThreadRow(overrides: Record<string, unknown> = {}) {
  return {
    threadId: "t1",
    threadChannelId: "ch1",
    threadReplyCount: 3,
    threadLastReplyAt: NOW,
    threadArchivedAt: null,
    threadCreatedAt: EARLIER,
    parentMessageId: "msg1",
    parentContent: "How should we handle auth?",
    parentAuthorName: "agent-author",
    parentCreatedAt: EARLIER,
    channelName: "general",
    lastReplyAuthorName: "alice",
    ...overrides,
  };
}

function makeReplyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    content: "I think JWT is the way to go",
    createdAt: NOW,
    editedAt: null,
    authorId: "user-alice",
    authorName: "alice",
    ...overrides,
  };
}

function makeContextThreadRow(overrides: Record<string, unknown> = {}) {
  return {
    threadId: "t1",
    threadChannelId: "ch1",
    threadReplyCount: 3,
    threadArchivedAt: null,
    threadCreatedAt: EARLIER,
    parentMessageId: "msg1",
    parentContent: "How should we handle auth?",
    parentAuthorName: "agent-author",
    parentAuthorId: "user-agent",
    parentCreatedAt: EARLIER,
    channelName: "general",
    channelServerId: "srv1",
    ...overrides,
  };
}

/** Build a deep chain mock: .from().innerJoin()...leftJoin().where().orderBy().limit() */
function chainableThreadSelect(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue(results),
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  });
}

/** Chain for context: .from().innerJoin()x3.where().limit() */
function chainableContextSelect(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue(results),
            }),
          }),
        }),
      }),
    }),
  });
}

/** Chain for replies: .from().innerJoin().where().orderBy().limit() */
function chainableReplySelect(results: unknown[]) {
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

/** Chain for membership/simple: .from().where() */
function chainableSimpleSelect(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(results),
    }),
  });
}

/** Chain for batch: .from().innerJoin()x2.where() */
function chainableBatchSelect(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(results),
        }),
      }),
    }),
  });
}

/** Chain for activity: .from().innerJoin()x2.leftJoin().where().orderBy().limit() */
function chainableActivitySelect(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      innerJoin: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue(results),
              }),
            }),
          }),
        }),
      }),
    }),
  });
}

/** Chain for count: .from().where().groupBy() */
function chainableCountSelect(results: unknown[]) {
  return vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        groupBy: vi.fn().mockResolvedValue(results),
      }),
    }),
  });
}

/** Chain for participants: .from().innerJoin().where().groupBy() */
function chainableGroupBySelect(results: unknown[]) {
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

describe("Agent Thread Service (F043)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // =========================================================================
  // getAgentThreads
  // =========================================================================
  describe("getAgentThreads", () => {
    it("returns empty list when user has no threads", async () => {
      db.select = chainableThreadSelect([]);

      const result = await getAgentThreads("user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.threads).toHaveLength(0);
        expect(result.value.hasMore).toBe(false);
        expect(result.value.cursor).toBeNull();
      }
    });

    it("returns threads with compact format", async () => {
      const row = makeThreadRow();
      db.select = chainableThreadSelect([row]);

      const result = await getAgentThreads("user-agent");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.threads).toHaveLength(1);
        const thread = result.value.threads[0]!;
        expect(thread.id).toBe("t1");
        expect(thread.channelId).toBe("ch1");
        expect(thread.channelName).toBe("general");
        expect(thread.parentMessage.id).toBe("msg1");
        expect(thread.parentMessage.content).toBe("How should we handle auth?");
        expect(thread.parentMessage.authorName).toBe("agent-author");
        expect(thread.replyCount).toBe(3);
        expect(thread.lastReplyAuthor).toBe("alice");
        expect(thread.archivedAt).toBeNull();
      }
    });

    it("returns hasMore=true and cursor when more results available", async () => {
      // Return limit+1 results (default limit=20, so 21)
      const rows = Array.from({ length: 21 }, (_, i) =>
        makeThreadRow({
          threadId: `t${i}`,
          threadLastReplyAt: new Date(NOW.getTime() - i * 60000),
        }),
      );
      db.select = chainableThreadSelect(rows);

      const result = await getAgentThreads("user-agent");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.threads).toHaveLength(20);
        expect(result.value.hasMore).toBe(true);
        expect(result.value.cursor).toBeTruthy();
        // Cursor should be decodable
        const decoded = JSON.parse(
          Buffer.from(result.value.cursor!, "base64url").toString("utf8"),
        );
        expect(decoded.t).toBeDefined();
        expect(decoded.id).toBe("t19");
      }
    });

    it("returns hasMore=false when fewer results than limit", async () => {
      db.select = chainableThreadSelect([makeThreadRow()]);

      const result = await getAgentThreads("user-agent", { limit: 5 });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.hasMore).toBe(false);
        expect(result.value.cursor).toBeNull();
      }
    });

    it("handles lastReplyAt=null (no cursor for null timestamps)", async () => {
      // More rows than limit, but last item has null lastReplyAt
      const rows = [
        makeThreadRow({ threadId: "t0" }),
        makeThreadRow({ threadId: "t1", threadLastReplyAt: null }),
      ];
      db.select = chainableThreadSelect(rows);

      const result = await getAgentThreads("user-agent", { limit: 1 });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.hasMore).toBe(true);
        // Cursor should still be built from the last item in resultRows (t0)
        expect(result.value.cursor).toBeTruthy();
      }
    });
  });

  // =========================================================================
  // getAgentThreadContext
  // =========================================================================
  describe("getAgentThreadContext", () => {
    it("returns CHANNEL_NOT_FOUND for nonexistent thread", async () => {
      db.select = chainableContextSelect([]);

      const result = await getAgentThreadContext("nonexistent", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
        expect(result.error.message).toBe("Thread not found");
      }
    });

    it("returns NOT_MEMBER for non-members", async () => {
      // Thread exists
      db.select = chainableContextSelect([makeContextThreadRow()]);
      // But user is not a member
      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await getAgentThreadContext("t1", "stranger");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("returns compact thread context with replies in oldest-first order", async () => {
      const reply1 = makeReplyRow({
        id: "r1",
        content: "First reply",
        createdAt: new Date("2026-02-14T11:00:00Z"),
      });
      const reply2 = makeReplyRow({
        id: "r2",
        content: "Second reply",
        createdAt: new Date("2026-02-14T12:00:00Z"),
      });

      // Call 1: thread select, Call 2: replies select
      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            return chainableContextSelect([makeContextThreadRow()])();
          }
          // Replies returned DESC from DB
          return chainableReplySelect([reply2, reply1])();
        });

      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        userId: "user1",
        serverId: "srv1",
      });

      const result = await getAgentThreadContext("t1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.thread.id).toBe("t1");
        expect(result.value.thread.channelName).toBe("general");
        expect(result.value.parentMessage.content).toBe(
          "How should we handle auth?",
        );
        expect(result.value.parentMessage.authorName).toBe("agent-author");
        // Replies should be reversed to oldest-first
        expect(result.value.replies).toHaveLength(2);
        expect(result.value.replies[0]!.id).toBe("r1");
        expect(result.value.replies[0]!.content).toBe("First reply");
        expect(result.value.replies[1]!.id).toBe("r2");
        expect(result.value.replies[1]!.content).toBe("Second reply");
        expect(result.value.hasMoreReplies).toBe(false);
      }
    });

    it("returns hasMoreReplies=true when replies exceed limit", async () => {
      // 3 replies but limit=2 → hasMoreReplies=true, returns 2
      const replies = [
        makeReplyRow({ id: "r3", createdAt: new Date("2026-02-14T13:00:00Z") }),
        makeReplyRow({ id: "r2", createdAt: new Date("2026-02-14T12:00:00Z") }),
        makeReplyRow({ id: "r1", createdAt: new Date("2026-02-14T11:00:00Z") }),
      ];

      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            return chainableContextSelect([makeContextThreadRow()])();
          }
          return chainableReplySelect(replies)();
        });

      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        userId: "user1",
        serverId: "srv1",
      });

      const result = await getAgentThreadContext("t1", "user1", { limit: 2 });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.hasMoreReplies).toBe(true);
        expect(result.value.replies).toHaveLength(2);
      }
    });

    it("includes participants when requested", async () => {
      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            return chainableContextSelect([makeContextThreadRow()])();
          }
          if (callCount === 2) {
            return chainableReplySelect([makeReplyRow()])();
          }
          // Participants query
          return chainableGroupBySelect([
            { authorId: "user-alice", authorName: "alice", replyCount: 2 },
            { authorId: "user-bob", authorName: "bob", replyCount: 1 },
          ])();
        });

      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        userId: "user1",
        serverId: "srv1",
      });

      const result = await getAgentThreadContext("t1", "user1", {
        include: ["participants"],
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.participants).toBeDefined();
        expect(result.value.participants).toHaveLength(2);
        expect(result.value.participants![0]!.name).toBe("alice");
        expect(result.value.participants![0]!.replyCount).toBe(2);
        expect(result.value.participants![1]!.name).toBe("bob");
      }
    });

    it("does not include participants when not requested", async () => {
      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            return chainableContextSelect([makeContextThreadRow()])();
          }
          return chainableReplySelect([])();
        });

      (
        db.query.members.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        userId: "user1",
        serverId: "srv1",
      });

      const result = await getAgentThreadContext("t1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.participants).toBeUndefined();
      }
    });
  });

  // =========================================================================
  // getAgentThreadActivity
  // =========================================================================
  describe("getAgentThreadActivity", () => {
    it("returns empty list when no threads have new activity", async () => {
      // Thread query returns empty
      db.select = chainableActivitySelect([]);

      const result = await getAgentThreadActivity("user-agent", {
        since: "2026-02-15T00:00:00Z",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.threads).toHaveLength(0);
        expect(result.value.hasMore).toBe(false);
        expect(result.value.syncCursor).toBe("2026-02-15T00:00:00Z");
      }
    });

    it("returns threads with activity and new reply counts", async () => {
      const threadRow = {
        threadId: "t1",
        threadReplyCount: 5,
        threadLastReplyAt: NOW,
        parentMessageId: "msg1",
        parentContent: "How should we handle auth?",
        channelName: "general",
        lastReplyAuthorName: "alice",
      };

      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            // Thread query
            return chainableActivitySelect([threadRow])();
          }
          if (callCount === 2) {
            // New reply count query (from.where.groupBy, no innerJoin)
            return chainableCountSelect([{ threadId: "t1", count: 2 }])();
          }
          // Latest reply per thread
          return chainableReplySelect([
            makeReplyRow({ id: "r5", content: "Latest reply" }),
          ])();
        });

      const result = await getAgentThreadActivity("user-agent", {
        since: "2026-02-14T00:00:00Z",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.threads).toHaveLength(1);
        const t = result.value.threads[0]!;
        expect(t.id).toBe("t1");
        expect(t.channelName).toBe("general");
        expect(t.newReplyCount).toBe(2);
        expect(t.totalReplyCount).toBe(5);
        expect(t.lastReplyAuthor).toBe("alice");
        expect(t.latestReply.id).toBe("r5");
        expect(t.latestReply.content).toBe("Latest reply");
      }
    });

    it("filters out threads with null lastReplyAt", async () => {
      const threadWithNoReplies = {
        threadId: "t-new",
        threadReplyCount: 0,
        threadLastReplyAt: null,
        parentMessageId: "msg-new",
        parentContent: "New thread",
        channelName: "general",
        lastReplyAuthorName: null,
      };

      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            return chainableActivitySelect([threadWithNoReplies])();
          }
          if (callCount === 2) {
            return chainableCountSelect([])();
          }
          // Latest reply per thread
          return chainableReplySelect([])();
        });

      const result = await getAgentThreadActivity("user-agent", {
        since: "2026-02-14T00:00:00Z",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.threads).toHaveLength(0);
      }
    });
  });

  // =========================================================================
  // batchGetMessages
  // =========================================================================
  describe("batchGetMessages", () => {
    it("returns empty result for empty input", async () => {
      const result = await batchGetMessages([], "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(Object.keys(result.value.messages)).toHaveLength(0);
        expect(result.value.missing).toHaveLength(0);
      }
    });

    it("returns all missing when user has no server memberships", async () => {
      // getUserServerIds returns empty
      db.select = chainableSimpleSelect([]);

      const result = await batchGetMessages(
        ["msg1", "msg2"],
        "user-no-servers",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(Object.keys(result.value.messages)).toHaveLength(0);
        expect(result.value.missing).toEqual(["msg1", "msg2"]);
      }
    });

    it("returns found messages and missing IDs", async () => {
      const msgRow = {
        id: "msg1",
        content: "Hello world",
        createdAt: NOW,
        editedAt: null,
        channelId: "ch1",
        threadId: null,
        deletedAt: null,
        authorName: "alice",
        authorId: "user-alice",
        channelName: "general",
        serverId: "srv1",
      };

      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            // getUserServerIds
            return chainableSimpleSelect([{ serverId: "srv1" }])();
          }
          // batch query
          return chainableBatchSelect([msgRow])();
        });

      const result = await batchGetMessages(["msg1", "msg-missing"], "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages["msg1"]).toBeDefined();
        expect(result.value.messages["msg1"]!.content).toBe("Hello world");
        expect(result.value.messages["msg1"]!.authorName).toBe("alice");
        expect(result.value.messages["msg1"]!.channelName).toBe("general");
        expect(result.value.missing).toEqual(["msg-missing"]);
      }
    });

    it("shows [deleted] for soft-deleted messages", async () => {
      const deletedRow = {
        id: "msg-del",
        content: "Original content",
        createdAt: NOW,
        editedAt: null,
        channelId: "ch1",
        threadId: null,
        deletedAt: new Date(), // soft-deleted
        authorName: "alice",
        authorId: "user-alice",
        channelName: "general",
        serverId: "srv1",
      };

      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            return chainableSimpleSelect([{ serverId: "srv1" }])();
          }
          return chainableBatchSelect([deletedRow])();
        });

      const result = await batchGetMessages(["msg-del"], "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages["msg-del"]!.content).toBe("[deleted]");
      }
    });

    it("includes editedAt when message was edited", async () => {
      const editedRow = {
        id: "msg-edit",
        content: "Edited content",
        createdAt: EARLIER,
        editedAt: NOW,
        channelId: "ch1",
        threadId: "t1",
        deletedAt: null,
        authorName: "bob",
        authorId: "user-bob",
        channelName: "general",
        serverId: "srv1",
      };

      let callCount = 0;
      (db.select as ReturnType<typeof vi.fn>) = vi
        .fn()
        .mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            return chainableSimpleSelect([{ serverId: "srv1" }])();
          }
          return chainableBatchSelect([editedRow])();
        });

      const result = await batchGetMessages(["msg-edit"], "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages["msg-edit"]!.editedAt).toBe(
          NOW.toISOString(),
        );
        expect(result.value.messages["msg-edit"]!.threadId).toBe("t1");
      }
    });
  });
});
