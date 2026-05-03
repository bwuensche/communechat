// F066: Unit tests for whiteboard-sync.ts.
//
// Coverage:
//   • openWhiteboardSync subscribes + sends a sync_request seeded with the
//     local state vector
//   • inbound wb_op for the same artifact applies to the local Y.Doc
//   • inbound wb_op with the same originClientId is ignored (echo suppression)
//   • inbound wb_op for a different artifactId is ignored
//   • inbound wb_op tagged REMOTE_ORIGIN does NOT re-emit a wb_op (no echo)
//   • destroy() unsubscribes, removes handlers, and stops fan-out
//   • snapshot_saved invokes onSnapshotSaved
//
// We mock the WebSocket store with a tiny in-memory dispatcher.

import { describe, it, expect, vi, beforeEach } from "vitest";
import * as Y from "yjs";

interface FakeWs {
  send: ReturnType<typeof vi.fn>;
  handlers: Map<string, Set<(data: unknown) => void>>;
  addHandler(type: string, h: (data: unknown) => void): void;
  removeHandler(type: string, h: (data: unknown) => void): void;
  emit(type: string, data: unknown): void;
}

const fakeWs: FakeWs = {
  send: vi.fn(),
  handlers: new Map(),
  addHandler(type, h) {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(h);
  },
  removeHandler(type, h) {
    this.handlers.get(type)?.delete(h);
  },
  emit(type, data) {
    this.handlers.get(type)?.forEach((h) => h(data));
  },
};

vi.mock("../stores/websocket", () => ({
  useWebSocketStore: {
    getState: () => fakeWs,
  },
}));

import { openWhiteboardSync } from "./whiteboard-sync";

const artifactId = "00000000-0000-0000-0000-00000000aaaa";
const otherArtifactId = "00000000-0000-0000-0000-00000000bbbb";
const originClientId = "wb-self";

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

beforeEach(() => {
  fakeWs.send.mockReset();
  fakeWs.handlers.clear();
});

describe("openWhiteboardSync", () => {
  it("subscribes and sends a sync_request with the local state vector on open", () => {
    const doc = new Y.Doc();
    const session = openWhiteboardSync({ artifactId, doc, originClientId });

    const sentTypes = fakeWs.send.mock.calls.map(
      (c) => (c[0] as { type: string }).type,
    );
    expect(sentTypes).toContain("artifact:wb_subscribe");
    expect(sentTypes).toContain("artifact:wb_sync_request");

    session.destroy();
  });

  it("applies inbound wb_op to the local Y.Doc", () => {
    const doc = new Y.Doc();
    const session = openWhiteboardSync({ artifactId, doc, originClientId });

    // Build a peer doc + emit its update over the wire.
    const peer = new Y.Doc();
    peer.getText("t").insert(0, "hello");
    const peerUpdate = Y.encodeStateAsUpdate(peer);

    fakeWs.emit("artifact:wb_op", {
      artifactId,
      update: bytesToBase64(peerUpdate),
      originClientId: "wb-peer",
    });

    expect(doc.getText("t").toString()).toBe("hello");
    session.destroy();
  });

  it("suppresses self-echoes by originClientId match", () => {
    const doc = new Y.Doc();
    const session = openWhiteboardSync({ artifactId, doc, originClientId });

    const peer = new Y.Doc();
    peer.getText("t").insert(0, "echo");
    const update = Y.encodeStateAsUpdate(peer);

    fakeWs.emit("artifact:wb_op", {
      artifactId,
      update: bytesToBase64(update),
      originClientId, // same as ours — echo
    });

    expect(doc.getText("t").toString()).toBe("");
    session.destroy();
  });

  it("ignores wb_op for a different artifactId", () => {
    const doc = new Y.Doc();
    const session = openWhiteboardSync({ artifactId, doc, originClientId });

    const peer = new Y.Doc();
    peer.getText("t").insert(0, "wrong-artifact");
    const update = Y.encodeStateAsUpdate(peer);

    fakeWs.emit("artifact:wb_op", {
      artifactId: otherArtifactId,
      update: bytesToBase64(update),
      originClientId: "wb-peer",
    });

    expect(doc.getText("t").toString()).toBe("");
    session.destroy();
  });

  it("does not re-broadcast updates that came in over the wire (no echo)", () => {
    const doc = new Y.Doc();
    const session = openWhiteboardSync({ artifactId, doc, originClientId });
    fakeWs.send.mockReset(); // ignore initial subscribe + sync_request frames

    const peer = new Y.Doc();
    peer.getText("t").insert(0, "x");
    const update = Y.encodeStateAsUpdate(peer);

    fakeWs.emit("artifact:wb_op", {
      artifactId,
      update: bytesToBase64(update),
      originClientId: "wb-peer",
    });

    const opSends = fakeWs.send.mock.calls.filter(
      (c) => (c[0] as { type: string }).type === "artifact:wb_op",
    );
    expect(opSends).toHaveLength(0);

    session.destroy();
  });

  it("invokes onSnapshotSaved when wb_snapshot_saved arrives for our artifact", () => {
    const doc = new Y.Doc();
    const onSnapshotSaved = vi.fn();
    const session = openWhiteboardSync({
      artifactId,
      doc,
      originClientId,
      onSnapshotSaved,
    });

    fakeWs.emit("artifact:wb_snapshot_saved", {
      artifactId,
      versionNumber: 7,
      snapshotAt: "2026-04-29T00:00:00Z",
      editorId: "u1",
    });

    expect(onSnapshotSaved).toHaveBeenCalledWith(7, "2026-04-29T00:00:00Z");
    session.destroy();
  });

  it("destroy() unsubscribes, removes handlers, and stops fan-out", () => {
    const doc = new Y.Doc();
    const session = openWhiteboardSync({ artifactId, doc, originClientId });

    session.destroy();

    // After destroy, emitting an inbound op must not change the local doc.
    const peer = new Y.Doc();
    peer.getText("t").insert(0, "after-destroy");
    fakeWs.emit("artifact:wb_op", {
      artifactId,
      update: bytesToBase64(Y.encodeStateAsUpdate(peer)),
      originClientId: "wb-peer",
    });
    expect(doc.getText("t").toString()).toBe("");

    // And a local mutation must not be sent over the wire post-destroy.
    fakeWs.send.mockReset();
    doc.getText("t").insert(0, "post-destroy");
    const opSends = fakeWs.send.mock.calls.filter(
      (c) => (c[0] as { type: string }).type === "artifact:wb_op",
    );
    expect(opSends).toHaveLength(0);
  });
});
