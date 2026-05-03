// F066: Whiteboard WebSocket ↔ Yjs sync glue.
//
// Bridges a local Y.Doc into the gateway's realtime whiteboard service via
// the existing WebSocket connection. Manages:
//   * subscribe / unsubscribe lifecycle
//   * outbound op publish (Yjs `update` on Y.Doc)
//   * inbound op apply, with echo-suppression on `originClientId`
//   * sync-request / sync-response flow on connect + reconnect
//   * awareness throttle on outbound (≤10/s)
//
// The component owning the Y.Doc passes a `WhiteboardSyncSession` to its
// editor binding. Lifetimes: one session per artifact, per editor instance.

import * as Y from "yjs";
import {
  Awareness,
  encodeAwarenessUpdate,
  applyAwarenessUpdate,
} from "y-protocols/awareness";
import { useWebSocketStore } from "../stores/websocket";

const AWARENESS_THROTTLE_MS = 100; // 10/s cap

export interface WhiteboardSyncSession {
  /** Stop syncing and unsubscribe. Idempotent. */
  destroy(): void;
}

export interface WhiteboardSyncOptions {
  artifactId: string;
  doc: Y.Doc;
  awareness?: Awareness;
  /** Stable client-side identifier used for echo suppression. */
  originClientId: string;
  /** Called when an inbound snapshot-saved event lands. */
  onSnapshotSaved?: (versionNumber: number, snapshotAt: string) => void;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Open a sync session for a whiteboard artifact. Subscribes via WS, sends
 * a sync request seeded with the local state vector, and forwards local
 * Yjs updates (other than the apply hooks themselves) to the server.
 */
export function openWhiteboardSync(
  opts: WhiteboardSyncOptions,
): WhiteboardSyncSession {
  const ws = useWebSocketStore.getState();
  const { artifactId, doc, awareness, originClientId } = opts;
  let destroyed = false;

  // Inbound updates are tagged with REMOTE_ORIGIN by Y.applyUpdate so the
  // local-update listener below can suppress echoes without a separate
  // boolean flag.
  const handleLocalUpdate = (update: Uint8Array, origin: unknown): void => {
    if (destroyed) return;
    // Don't echo our own remote-apply back over the wire.
    if (origin === REMOTE_ORIGIN) return;
    ws.send({
      type: "artifact:wb_op",
      artifactId,
      update: bytesToBase64(update),
      originClientId,
    });
  };
  doc.on("update", handleLocalUpdate);

  // Awareness fan-out (throttled).
  let awarenessTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingAwareness = false;
  const flushAwareness = (): void => {
    if (destroyed || !awareness) return;
    const state = awareness.getStates().get(awareness.clientID);
    if (!state) return;
    const encoded = encodeAwarenessUpdate(awareness, [awareness.clientID]);
    ws.send({
      type: "artifact:wb_awareness",
      artifactId,
      clientId: String(awareness.clientID),
      state: bytesToBase64(encoded),
    });
  };
  const handleAwarenessUpdate = (): void => {
    if (destroyed) return;
    pendingAwareness = true;
    if (awarenessTimer) return;
    awarenessTimer = setTimeout(() => {
      awarenessTimer = null;
      if (pendingAwareness) {
        pendingAwareness = false;
        flushAwareness();
      }
    }, AWARENESS_THROTTLE_MS);
  };
  awareness?.on("update", handleAwarenessUpdate);

  // Inbound op handler.
  const onOp = (data: unknown): void => {
    if (destroyed) return;
    const evt = data as {
      artifactId: string;
      update: string;
      originClientId: string;
    };
    if (evt.artifactId !== artifactId) return;
    if (evt.originClientId === originClientId) return; // echo
    Y.applyUpdate(doc, base64ToBytes(evt.update), REMOTE_ORIGIN);
  };

  const onAwareness = (data: unknown): void => {
    if (destroyed || !awareness) return;
    const evt = data as { artifactId: string; clientId: string; state: string };
    if (evt.artifactId !== artifactId) return;
    if (evt.clientId === String(awareness.clientID)) return;
    try {
      applyAwarenessUpdate(awareness, base64ToBytes(evt.state), REMOTE_ORIGIN);
    } catch {
      // Malformed awareness — drop silently.
    }
  };

  const onSyncResponse = (data: unknown): void => {
    if (destroyed) return;
    const evt = data as { artifactId: string; update: string };
    if (evt.artifactId !== artifactId) return;
    Y.applyUpdate(doc, base64ToBytes(evt.update), REMOTE_ORIGIN);
  };

  const onSnapshotSaved = (data: unknown): void => {
    if (destroyed) return;
    const evt = data as {
      artifactId: string;
      versionNumber: number;
      snapshotAt: string;
    };
    if (evt.artifactId !== artifactId) return;
    opts.onSnapshotSaved?.(evt.versionNumber, evt.snapshotAt);
  };

  ws.addHandler("artifact:wb_op", onOp);
  ws.addHandler("artifact:wb_awareness", onAwareness);
  ws.addHandler("artifact:wb_sync_response", onSyncResponse);
  ws.addHandler("artifact:wb_snapshot_saved", onSnapshotSaved);

  // Subscribe + sync request.
  ws.send({ type: "artifact:wb_subscribe", artifactId });
  const sv = Y.encodeStateVector(doc);
  ws.send({
    type: "artifact:wb_sync_request",
    artifactId,
    sv: bytesToBase64(sv),
  });

  return {
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      ws.send({ type: "artifact:wb_unsubscribe", artifactId });
      ws.removeHandler("artifact:wb_op", onOp);
      ws.removeHandler("artifact:wb_awareness", onAwareness);
      ws.removeHandler("artifact:wb_sync_response", onSyncResponse);
      ws.removeHandler("artifact:wb_snapshot_saved", onSnapshotSaved);
      doc.off("update", handleLocalUpdate);
      awareness?.off("update", handleAwarenessUpdate);
      if (awarenessTimer) {
        clearTimeout(awarenessTimer);
        awarenessTimer = null;
      }
    },
  };
}

/** Origin tag passed to Y.applyUpdate so the binding can ignore self-echoes. */
export const REMOTE_ORIGIN = Symbol("commune.whiteboard.remote");
