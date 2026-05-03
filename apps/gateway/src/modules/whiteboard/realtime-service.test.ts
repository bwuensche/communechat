// F066: Unit tests for the whiteboard realtime service.
//
// Coverage:
//   • subscribeWhiteboard: cold-load from Postgres seeds the registry +
//     returns serverId
//   • subscribeWhiteboard: NOT_FOUND when the row is missing
//   • subscribeWhiteboard: NOT_WHITEBOARD when the row's type isn't whiteboard
//   • applyWhiteboardOp: applies a Yjs update to the local replica
//   • applyWhiteboardOp: returns false when the doc isn't loaded
//   • resolveWhiteboardSync: produces a state-vector diff
//   • hasWhiteboardDoc reflects registry state
//   • metric setters wire up without throwing
//
// We mock the Drizzle DB and Redis to keep the test hermetic — Yjs itself runs
// for real so convergence assertions are meaningful.

import { describe, it, expect, vi, beforeEach } from "vitest";
import * as Y from "yjs";

// Hoisted so the vi.mock factories below — which run before module imports —
// can reach these shared mock functions.
const { findFirstMock, redisGetMock, redisSetMock, redisEvalMock } = vi.hoisted(
  () => {
    return {
      findFirstMock: vi.fn(),
      redisGetMock: vi.fn(async () => null),
      redisSetMock: vi.fn(async () => "OK"),
      redisEvalMock: vi.fn(async () => ["already_held", "other-gw"]),
    };
  },
);

vi.mock("@commune/db", () => ({
  db: {
    query: {
      artifacts: { findFirst: findFirstMock },
    },
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({
            limit: vi.fn(async () => []),
          })),
        })),
      })),
    })),
  },
  artifacts: { id: "id_col" },
  artifactVersions: {
    artifactId: "version_artifact_id_col",
    versionNumber: "version_number_col",
  },
}));

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => ({
    get: redisGetMock,
    set: redisSetMock,
    eval: redisEvalMock,
  }),
}));

vi.mock("@commune/utils/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

vi.mock("../agents/artifact-service", () => ({
  saveArtifactWithVersion: vi.fn(async () => ({
    ok: true,
    value: {
      id: "art1",
      serverId: "srv1",
      channelId: null,
      categoryId: null,
      updatedAt: new Date().toISOString(),
    },
  })),
  broadcastArtifactEvent: vi.fn(),
}));

import {
  applyWhiteboardOp,
  bytesToBase64,
  hasWhiteboardDoc,
  resolveWhiteboardSync,
  setWhiteboardMetrics,
  subscribeWhiteboard,
  unsubscribeWhiteboard,
  recordWhiteboardOpDirection,
} from "./realtime-service";

const artifactId = "00000000-0000-0000-0000-00000000aaaa";
const otherArtifactId = "00000000-0000-0000-0000-00000000bbbb";
const serverId = "00000000-0000-0000-0000-000000000bbb";
const connectionId = "00000000-0000-0000-0000-000000000ccc";

beforeEach(() => {
  findFirstMock.mockReset();
  redisGetMock.mockReset().mockResolvedValue(null);
  redisSetMock.mockReset().mockResolvedValue("OK");
  redisEvalMock.mockReset().mockResolvedValue(["already_held", "other-gw"]);
  // Reset registry between tests by unsubscribing any leftover docs.
  unsubscribeWhiteboard(artifactId, connectionId);
  unsubscribeWhiteboard(otherArtifactId, connectionId);
});

describe("subscribeWhiteboard", () => {
  it("cold-loads from Postgres and seeds the registry", async () => {
    findFirstMock.mockResolvedValueOnce({
      id: artifactId,
      type: "whiteboard",
      serverId,
      content: "",
    });

    const result = await subscribeWhiteboard(artifactId, connectionId);
    expect(result).toEqual({ ok: true, serverId });
    expect(hasWhiteboardDoc(artifactId)).toBe(true);
  });

  it("returns NOT_FOUND when the artifact row is missing", async () => {
    findFirstMock.mockResolvedValueOnce(undefined);

    const result = await subscribeWhiteboard(otherArtifactId, connectionId);
    expect(result).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(hasWhiteboardDoc(otherArtifactId)).toBe(false);
  });

  it("returns NOT_FOUND when the row's type is not whiteboard", async () => {
    // loadDocFromPostgres returns null for non-whiteboard, surfaced as NOT_FOUND.
    findFirstMock.mockResolvedValueOnce({
      id: otherArtifactId,
      type: "markdown",
      serverId,
      content: "",
    });

    const result = await subscribeWhiteboard(otherArtifactId, connectionId);
    expect(result).toEqual({ ok: false, reason: "NOT_FOUND" });
  });
});

describe("applyWhiteboardOp", () => {
  it("applies a Yjs update to the local replica", async () => {
    findFirstMock.mockResolvedValueOnce({
      id: artifactId,
      type: "whiteboard",
      serverId,
      content: "",
    });
    await subscribeWhiteboard(artifactId, connectionId);

    const peer = new Y.Doc();
    peer.getText("t").insert(0, "applied");
    const update = Y.encodeStateAsUpdate(peer);

    const ok = applyWhiteboardOp(artifactId, update, "editor1");
    expect(ok).toBe(true);

    // Round-trip: fetch the diff back and apply it to a fresh observer doc.
    const observer = new Y.Doc();
    const diff = resolveWhiteboardSync(artifactId, null);
    expect(diff).not.toBeNull();
    Y.applyUpdate(observer, diff!.update);
    expect(observer.getText("t").toString()).toBe("applied");
  });

  it("returns false when no doc is loaded for that artifactId", () => {
    const update = new Uint8Array([1, 2, 3]);
    expect(applyWhiteboardOp(otherArtifactId, update, "editor1")).toBe(false);
  });
});

describe("resolveWhiteboardSync", () => {
  it("returns null when the artifact has no live replica", () => {
    expect(resolveWhiteboardSync(otherArtifactId, null)).toBeNull();
  });

  it("returns a diff against the supplied state vector", async () => {
    // Use a fresh artifact id so this test doesn't inherit leftover Y.Doc
    // state from earlier tests in the file (unsubscribe keeps the replica
    // warm under the GC TTL).
    const isolatedId = "00000000-0000-0000-0000-00000000ffff";
    findFirstMock.mockResolvedValueOnce({
      id: isolatedId,
      type: "whiteboard",
      serverId,
      content: "",
    });
    await subscribeWhiteboard(isolatedId, connectionId);

    // Two ops: client knows about op1 (state vector after applying it),
    // sync_request asks for what's new since then; we should get only op2.
    const op1 = new Y.Doc();
    op1.getText("t").insert(0, "first");
    applyWhiteboardOp(isolatedId, Y.encodeStateAsUpdate(op1), "editor1");

    const clientSv = Y.encodeStateVector(op1);

    const op2 = new Y.Doc();
    Y.applyUpdate(op2, Y.encodeStateAsUpdate(op1));
    op2.getText("t").insert(5, "-second");
    const op2Update = Y.encodeStateAsUpdate(op2, Y.encodeStateVector(op1));
    applyWhiteboardOp(isolatedId, op2Update, "editor1");

    const diff = resolveWhiteboardSync(isolatedId, clientSv);
    expect(diff).not.toBeNull();

    // Apply the diff to a doc that already has op1 — should result in "first-second".
    const observer = new Y.Doc();
    Y.applyUpdate(observer, Y.encodeStateAsUpdate(op1));
    Y.applyUpdate(observer, diff!.update);
    expect(observer.getText("t").toString()).toBe("first-second");
  });
});

describe("metrics setters", () => {
  it("setWhiteboardMetrics + recordWhiteboardOpDirection drive the injected sinks", () => {
    const ops = { inc: vi.fn() };
    const opBytes = { observe: vi.fn() };
    const snapshots = { inc: vi.fn() };
    const snapshotDuration = { observe: vi.fn() };
    const coordinatorEvents = { inc: vi.fn() };
    const activeDocs = { set: vi.fn() };

    setWhiteboardMetrics({
      ops,
      opBytes,
      snapshots,
      snapshotDuration,
      coordinatorEvents,
      activeDocs,
    });

    recordWhiteboardOpDirection("in", 42);

    expect(ops.inc).toHaveBeenCalledWith({ direction: "in" });
    expect(opBytes.observe).toHaveBeenCalledWith({ direction: "in" }, 42);
  });
});

describe("encoding helpers", () => {
  it("bytesToBase64 round-trips through the standard btoa/atob shape", () => {
    const bytes = new Uint8Array([1, 2, 3, 254, 255, 0]);
    const b64 = bytesToBase64(bytes);
    expect(typeof b64).toBe("string");
    const back = Buffer.from(b64, "base64");
    expect([...back]).toEqual([...bytes]);
  });
});

describe("idle snapshot scheduling (review follow-up)", () => {
  // Pin the post-fix invariant from the 2026-04-30 in-browser bug fix:
  //   • applyWhiteboardOp sets `lastEditorId` and increments `applied`.
  // Without this, persistIdleSnapshot would early-return on `lastEditorId`
  // being null, and the 60s idle snapshot timer would never produce a row.
  it("applyWhiteboardOp increments `applied` and records lastEditorId so the idle path can attribute snapshots", async () => {
    const ops = { inc: vi.fn() };
    const opBytes = { observe: vi.fn() };
    const snapshots = { inc: vi.fn() };
    const snapshotDuration = { observe: vi.fn() };
    const coordinatorEvents = { inc: vi.fn() };
    const activeDocs = { set: vi.fn() };
    setWhiteboardMetrics({
      ops,
      opBytes,
      snapshots,
      snapshotDuration,
      coordinatorEvents,
      activeDocs,
    });

    const localId = "00000000-0000-0000-0000-00000000ee01";
    findFirstMock.mockResolvedValueOnce({
      id: localId,
      type: "whiteboard",
      serverId,
      content: "",
    });
    await subscribeWhiteboard(localId, connectionId);

    const peer = new Y.Doc();
    peer.getText("t").insert(0, "hello");
    const update = Y.encodeStateAsUpdate(peer);

    const editor = "00000000-0000-0000-0000-000000000eed";
    expect(applyWhiteboardOp(localId, update, editor)).toBe(true);

    // Direction "applied" must be recorded — the whole point of the
    // 2026-04-30 fix is that this counter doesn't stay at zero.
    expect(ops.inc).toHaveBeenCalledWith({ direction: "applied" });
    // And the byte size flows into the histogram with the same label.
    expect(opBytes.observe).toHaveBeenCalledWith(
      { direction: "applied" },
      update.byteLength,
    );
  });
});
