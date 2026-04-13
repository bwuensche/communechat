// Unit tests for the message-nonce dedup helper (F062).
//
// Mocks @commune/db at the drizzle query-builder level. Behavior under a real
// Postgres (unique-constraint race, cross-scope isolation) is covered by the
// Phase 3 integration tests at `apps/gateway/src/__integration__/f062-nonce-dedup.test.ts`.

import { describe, it, expect, vi, beforeEach } from "vitest";

// F062: vi.mock is hoisted above top-level variables. To share mocks between
// the mock factory and the tests we use vi.hoisted(), which runs BEFORE the
// mock factory and exposes a stable object.
const mocks = vi.hoisted(() => {
  const state = {
    selectRows: [] as unknown[],
    insertRejection: null as unknown,
  };
  const limitMock = vi.fn(async () => state.selectRows);
  const whereMock = vi.fn(() => ({ limit: limitMock }));
  const fromMock = vi.fn(() => ({ where: whereMock }));
  const selectMock = vi.fn((_shape?: unknown) => ({ from: fromMock }));
  const valuesMock = vi.fn(async () => {
    if (state.insertRejection !== null) throw state.insertRejection;
  });
  const insertMock = vi.fn((_table?: unknown) => ({ values: valuesMock }));
  return {
    state,
    limitMock,
    whereMock,
    fromMock,
    selectMock,
    valuesMock,
    insertMock,
  };
});

vi.mock("@commune/db", () => ({
  db: {
    select: mocks.selectMock,
    insert: mocks.insertMock,
  },
  // The helper only reads column references — opaque Symbols suffice.
  messageNonces: {
    scopeType: Symbol("scopeType"),
    scopeId: Symbol("scopeId"),
    authorId: Symbol("authorId"),
    nonce: Symbol("nonce"),
    messageId: Symbol("messageId"),
  },
}));

vi.mock("./logger", () => ({
  pubsubLog: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import {
  lookupMessageNonce,
  insertMessageNonce,
  assertNonceInsert,
  NonceRaceError,
} from "./nonceDedup";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.selectRows = [];
  mocks.state.insertRejection = null;
});

describe("lookupMessageNonce", () => {
  it("returns { kind: 'miss' } when no row matches", async () => {
    mocks.state.selectRows = [];
    const result = await lookupMessageNonce({
      scopeType: "channel",
      scopeId: "chan-1",
      authorId: "author-1",
      nonce: "abc",
    });
    expect(result).toEqual({ kind: "miss" });
    expect(mocks.selectMock).toHaveBeenCalledTimes(1);
  });

  it("returns { kind: 'hit', messageId } when a row exists", async () => {
    mocks.state.selectRows = [{ messageId: "msg-42" }];
    const result = await lookupMessageNonce({
      scopeType: "dm",
      scopeId: "conv-1",
      authorId: "author-1",
      nonce: "abc",
    });
    expect(result).toEqual({ kind: "hit", messageId: "msg-42" });
  });

  it("works with the thread scope", async () => {
    mocks.state.selectRows = [{ messageId: "msg-99" }];
    const result = await lookupMessageNonce({
      scopeType: "thread",
      scopeId: "thread-1",
      authorId: "author-1",
      nonce: "abc",
    });
    expect(result).toEqual({ kind: "hit", messageId: "msg-99" });
  });
});

describe("insertMessageNonce", () => {
  it("returns { kind: 'inserted' } on a clean insert", async () => {
    const result = await insertMessageNonce({
      scopeType: "channel",
      scopeId: "chan-1",
      authorId: "author-1",
      nonce: "abc",
      messageId: "msg-1",
    });
    expect(result).toEqual({ kind: "inserted" });
    expect(mocks.insertMock).toHaveBeenCalledTimes(1);
    expect(mocks.valuesMock).toHaveBeenCalledWith({
      scopeType: "channel",
      scopeId: "chan-1",
      authorId: "author-1",
      nonce: "abc",
      messageId: "msg-1",
    });
  });

  it("returns { kind: 'raced' } when the unique constraint fires (error.code=23505)", async () => {
    const pgUniqueViolation = Object.assign(
      new Error(
        'duplicate key value violates unique constraint "message_nonces_unique"',
      ),
      { code: "23505" },
    );
    mocks.state.insertRejection = pgUniqueViolation;

    const result = await insertMessageNonce({
      scopeType: "channel",
      scopeId: "chan-1",
      authorId: "author-1",
      nonce: "abc",
      messageId: "msg-1",
    });
    expect(result).toEqual({ kind: "raced" });
  });

  it("returns { kind: 'raced' } when the unique violation is nested under error.cause", async () => {
    const innerErr = { code: "23505" };
    const wrapped = Object.assign(new Error("insert failed"), {
      cause: innerErr,
    });
    mocks.state.insertRejection = wrapped;

    const result = await insertMessageNonce({
      scopeType: "dm",
      scopeId: "conv-1",
      authorId: "author-1",
      nonce: "abc",
      messageId: "msg-1",
    });
    expect(result).toEqual({ kind: "raced" });
  });

  it("re-throws unrelated errors (e.g. connection failure)", async () => {
    const networkErr = Object.assign(new Error("connection refused"), {
      code: "ECONNREFUSED",
    });
    mocks.state.insertRejection = networkErr;

    await expect(
      insertMessageNonce({
        scopeType: "channel",
        scopeId: "chan-1",
        authorId: "author-1",
        nonce: "abc",
        messageId: "msg-1",
      }),
    ).rejects.toThrow("connection refused");
  });

  it("re-throws a plain Error without a code field", async () => {
    mocks.state.insertRejection = new Error("something else went wrong");

    await expect(
      insertMessageNonce({
        scopeType: "channel",
        scopeId: "chan-1",
        authorId: "author-1",
        nonce: "abc",
        messageId: "msg-1",
      }),
    ).rejects.toThrow("something else went wrong");
  });
});

describe("assertNonceInsert (transactional variant)", () => {
  it("resolves without throwing on a clean insert", async () => {
    await expect(
      assertNonceInsert(
        {
          insert: mocks.insertMock,
        } as unknown as typeof import("@commune/db").db,
        {
          scopeType: "thread",
          scopeId: "thr-1",
          authorId: "author-1",
          nonce: "abc",
          messageId: "msg-1",
        },
      ),
    ).resolves.toBeUndefined();
  });

  it("throws NonceRaceError on a unique violation (error.code=23505)", async () => {
    const pgUniqueViolation = Object.assign(
      new Error(
        'duplicate key value violates unique constraint "message_nonces_unique"',
      ),
      { code: "23505" },
    );
    mocks.state.insertRejection = pgUniqueViolation;

    let caught: unknown;
    try {
      await assertNonceInsert(
        {
          insert: mocks.insertMock,
        } as unknown as typeof import("@commune/db").db,
        {
          scopeType: "channel",
          scopeId: "chan-1",
          authorId: "author-1",
          nonce: "abc",
          messageId: "msg-1",
        },
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NonceRaceError);
    const race = caught as NonceRaceError;
    expect(race.key.scopeType).toBe("channel");
    expect(race.key.nonce).toBe("abc");
  });

  it("throws NonceRaceError when the violation is nested under error.cause", async () => {
    mocks.state.insertRejection = Object.assign(new Error("insert failed"), {
      cause: { code: "23505" },
    });

    await expect(
      assertNonceInsert(
        {
          insert: mocks.insertMock,
        } as unknown as typeof import("@commune/db").db,
        {
          scopeType: "dm",
          scopeId: "conv-1",
          authorId: "author-1",
          nonce: "abc",
          messageId: "msg-1",
        },
      ),
    ).rejects.toBeInstanceOf(NonceRaceError);
  });

  it("re-throws non-constraint errors unchanged", async () => {
    mocks.state.insertRejection = Object.assign(
      new Error("deadlock detected"),
      {
        code: "40P01",
      },
    );

    await expect(
      assertNonceInsert(
        {
          insert: mocks.insertMock,
        } as unknown as typeof import("@commune/db").db,
        {
          scopeType: "channel",
          scopeId: "chan-1",
          authorId: "author-1",
          nonce: "abc",
          messageId: "msg-1",
        },
      ),
    ).rejects.toThrow("deadlock detected");
  });
});
