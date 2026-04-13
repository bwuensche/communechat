// Regression tests — replyToThread nonce dedup path (F062)
//
// The nonceDedup *helper* (lookupMessageNonce / assertNonceInsert) is tested
// exhaustively in src/platform/nonceDedup.test.ts. These tests verify the
// integration contract at the service level:
//
//   1. When a nonce is provided, replyToThread calls lookupMessageNonce with
//      scopeType="thread" (not "channel" or "dm") and returns the stored row
//      immediately on a cache hit — skipping the db.insert, permission check,
//      and pub/sub publish.
//
//   2. When no nonce is provided, replyToThread does NOT call lookupMessageNonce
//      (the dual-path design keeps the no-nonce hot-path free of dedup overhead).

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── hoisted mocks ────────────────────────────────────────────────────────────
// vi.mock calls are hoisted above imports, so shared state must be declared
// via vi.hoisted().

const dbMocks = vi.hoisted(() => {
  // getThreadWithChannel uses db.select().from(threads).innerJoin(channels)
  //   .where(...).limit(1)
  const limitFn = vi.fn();
  const whereFn = vi.fn(() => ({ limit: limitFn }));
  const innerJoinFn = vi.fn(() => ({ where: whereFn }));
  const fromFn = vi.fn(() => ({ innerJoin: innerJoinFn }));
  const selectFn = vi.fn(() => ({ from: fromFn }));

  // nonce-hit path: db.query.messages.findFirst, db.query.users.findFirst,
  //                 db.query.threads.findFirst
  const messagesFindFirst = vi.fn();
  const usersFindFirst = vi.fn();
  const threadsFindFirst = vi.fn();

  return {
    selectFn,
    fromFn,
    innerJoinFn,
    whereFn,
    limitFn,
    messagesFindFirst,
    usersFindFirst,
    threadsFindFirst,
  };
});

const nonceMocks = vi.hoisted(() => ({
  lookupMessageNonce: vi.fn(),
  assertNonceInsert: vi.fn(),
  logNonceContentMismatch: vi.fn(),
}));

// ─── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("@commune/db", () => ({
  db: {
    select: dbMocks.selectFn,
    insert: vi.fn(),
    update: vi.fn(),
    transaction: vi.fn(),
    query: {
      threads: { findFirst: dbMocks.threadsFindFirst },
      messages: { findFirst: dbMocks.messagesFindFirst },
      users: { findFirst: dbMocks.usersFindFirst },
      members: { findFirst: vi.fn() },
      channels: { findFirst: vi.fn() },
    },
  },
  threads: {
    id: Symbol("threads.id"),
    replyCount: Symbol("threads.replyCount"),
  },
  channels: {
    id: Symbol("channels.id"),
    serverId: Symbol("channels.serverId"),
  },
  messages: { id: Symbol("messages.id") },
  actors: { id: Symbol("actors.id") },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_col, _val) => Symbol("eq")),
  and: vi.fn(),
  lt: vi.fn(),
  gt: vi.fn(),
  desc: vi.fn(),
  isNull: vi.fn(),
  sql: vi.fn(),
}));

vi.mock("../../platform/nonceDedup", () => ({
  lookupMessageNonce: nonceMocks.lookupMessageNonce,
  assertNonceInsert: nonceMocks.assertNonceInsert,
  logNonceContentMismatch: nonceMocks.logNonceContentMismatch,
  NonceRaceError: class NonceRaceError extends Error {
    constructor(public readonly key: unknown) {
      super("nonce race");
      this.name = "NonceRaceError";
    }
  },
}));

vi.mock("../../platform/data-helpers", () => ({
  checkChannelPerm: vi.fn(),
  getMessageWithChannel: vi.fn(),
}));

vi.mock("../files/service", () => ({
  linkFilesToMessage: vi.fn().mockResolvedValue({ ok: true, value: [] }),
  getAttachmentsForMessages: vi.fn().mockResolvedValue(new Map()),
}));

vi.mock("../reactions/service", () => ({
  getReactionsForMessages: vi.fn().mockResolvedValue(new Map()),
}));

vi.mock("../../platform/pubsub", () => ({
  publishMessageEvent: vi.fn().mockResolvedValue(undefined),
  publishWithRetry: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      return await fn();
    } catch {
      return null;
    }
  }),
}));

import { replyToThread } from "./service";
import { lookupMessageNonce } from "../../platform/nonceDedup";
import { db } from "@commune/db";

// ─── Shared test data ─────────────────────────────────────────────────────────

const THREAD_ID = "thread-0001";
const CHANNEL_ID = "chan-0001";
const SERVER_ID = "server-0001";
const AUTHOR_ID = "user-0001";
const MSG_ID = "msg-0001";

const mockThread = {
  id: THREAD_ID,
  channelId: CHANNEL_ID,
  parentMessageId: "parent-msg-1",
  replyCount: 4,
  archivedAt: null as Date | null,
  lastReplyAt: null,
  lastReplyAuthorId: null,
  updatedAt: new Date(),
};

const mockChannel = {
  id: CHANNEL_ID,
  serverId: SERVER_ID,
};

const mockStoredReply = {
  id: MSG_ID,
  channelId: CHANNEL_ID,
  authorId: AUTHOR_ID,
  content: "original content",
  threadId: THREAD_ID,
  editedAt: null,
  deletedAt: null,
  createdAt: new Date("2026-01-01"),
  linkPreviews: null,
  mentionsUserIds: [],
  mentionsEveryone: false,
  pinnedAt: null,
  pinnedBy: null,
  components: null,
};

const mockAuthor = {
  id: AUTHOR_ID,
  username: "testuser",
  displayName: "Test User",
  avatarUrl: null,
  actorType: "user" as const,
};

// Sets up db.select() to return a thread + channel record, simulating a
// successful getThreadWithChannel() lookup.
function setupThreadLookup(thread = mockThread, channel = mockChannel) {
  dbMocks.limitFn.mockResolvedValue([{ thread, channel }]);
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("replyToThread — nonce dedup path (F062 regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: thread + channel exist and are active
    setupThreadLookup();
    // Default: current thread row has replyCount = 5 (post-insert)
    dbMocks.threadsFindFirst.mockResolvedValue({
      ...mockThread,
      replyCount: 5,
    });
  });

  describe("nonce pre-check (lookup hit path)", () => {
    it("calls lookupMessageNonce with scopeType='thread' when nonce is provided", async () => {
      nonceMocks.lookupMessageNonce.mockResolvedValue({ kind: "miss" });

      // Complete the normal insert path after the miss
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockStoredReply]),
        }),
      });
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{ replyCount: 5 }]),
          }),
        }),
      });
      (db.transaction as any).mockImplementation(
        async (fn: (tx: unknown) => Promise<unknown>) => {
          const txInsert = vi.fn().mockReturnValue({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([mockStoredReply]),
            }),
          });
          const txUpdate = vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([{ replyCount: 5 }]),
              }),
            }),
          });
          nonceMocks.assertNonceInsert.mockResolvedValue(undefined);
          return fn({ insert: txInsert, update: txUpdate });
        },
      );
      (db as any).query.users.findFirst = dbMocks.usersFindFirst;
      dbMocks.usersFindFirst.mockResolvedValue(mockAuthor);
      // checkChannelPerm returns ok
      const { checkChannelPerm } = await vi.importMock<
        typeof import("../../platform/data-helpers")
      >("../../platform/data-helpers");
      vi.mocked(checkChannelPerm).mockResolvedValue({
        ok: true,
        value: true as const,
      });

      await replyToThread(
        THREAD_ID,
        AUTHOR_ID,
        "hello",
        undefined,
        "nonce-abc",
      );

      expect(lookupMessageNonce).toHaveBeenCalledWith({
        scopeType: "thread",
        scopeId: THREAD_ID,
        authorId: AUTHOR_ID,
        nonce: "nonce-abc",
      });
    });

    it("returns the stored message without a db.insert on a nonce hit", async () => {
      nonceMocks.lookupMessageNonce.mockResolvedValue({
        kind: "hit",
        messageId: MSG_ID,
      });
      dbMocks.messagesFindFirst.mockResolvedValue(mockStoredReply);
      dbMocks.usersFindFirst.mockResolvedValue(mockAuthor);
      // threadsFindFirst already set in beforeEach

      const result = await replyToThread(
        THREAD_ID,
        AUTHOR_ID,
        "original content",
        undefined,
        "nonce-abc",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.message.id).toBe(MSG_ID);
        expect(result.value.message.content).toBe("original content");
        // replyCount comes from the current thread row (5), not thread.replyCount+1
        expect(result.value.replyCount).toBe(5);
      }

      // The dedup path short-circuits before any insert
      expect(db.insert).not.toHaveBeenCalled();
    });

    it("does NOT call lookupMessageNonce when no nonce is provided", async () => {
      // Set up a full no-nonce insert path
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockStoredReply]),
        }),
      });
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{ replyCount: 5 }]),
          }),
        }),
      });
      dbMocks.usersFindFirst.mockResolvedValue(mockAuthor);
      const { checkChannelPerm } = await vi.importMock<
        typeof import("../../platform/data-helpers")
      >("../../platform/data-helpers");
      vi.mocked(checkChannelPerm).mockResolvedValue({
        ok: true,
        value: true as const,
      });

      await replyToThread(
        THREAD_ID,
        AUTHOR_ID,
        "hello without nonce",
        undefined,
        undefined, // no nonce
      );

      expect(lookupMessageNonce).not.toHaveBeenCalled();
    });

    it("skips permission check and pub/sub on a nonce hit", async () => {
      nonceMocks.lookupMessageNonce.mockResolvedValue({
        kind: "hit",
        messageId: MSG_ID,
      });
      dbMocks.messagesFindFirst.mockResolvedValue(mockStoredReply);
      dbMocks.usersFindFirst.mockResolvedValue(mockAuthor);

      const { checkChannelPerm } = await vi.importMock<
        typeof import("../../platform/data-helpers")
      >("../../platform/data-helpers");
      const { publishMessageEvent } = await vi.importMock<
        typeof import("../../platform/pubsub")
      >("../../platform/pubsub");

      await replyToThread(
        THREAD_ID,
        AUTHOR_ID,
        "original content",
        undefined,
        "nonce-abc",
      );

      // Nonce hit returns before the permission gate
      expect(checkChannelPerm).not.toHaveBeenCalled();
      // No new message → no pub/sub event
      expect(publishMessageEvent).not.toHaveBeenCalled();
      // No insert or update
      expect(db.insert).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  describe("archived thread guard runs before nonce check", () => {
    it("returns THREAD_ARCHIVED before calling lookupMessageNonce", async () => {
      setupThreadLookup({ ...mockThread, archivedAt: new Date() });

      const result = await replyToThread(
        THREAD_ID,
        AUTHOR_ID,
        "hi",
        undefined,
        "nonce-abc",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("THREAD_ARCHIVED");
      }
      expect(lookupMessageNonce).not.toHaveBeenCalled();
    });
  });
});
