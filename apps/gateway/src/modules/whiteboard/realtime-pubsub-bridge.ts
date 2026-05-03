// F066: Pub/sub → realtime-service bridge.
//
// Sits between `connection-manager.handleRedisEvent` and `realtime-service`.
// Lets the connection-manager dispatch whiteboard pub/sub events without
// importing the heavier realtime-service module synchronously (keeps gateway
// boot fast when no whiteboard activity is in flight) and without taking on
// a circular dependency on the artifacts service.

import {
  applyWhiteboardOp,
  base64ToBytes,
  hasWhiteboardDoc,
} from "./realtime-service";
import { wsLog } from "../../platform/logger";

interface WbOpEvent {
  type: "artifact:wb_op";
  artifactId: string;
  update: string;
  originClientId: string;
  editorId: string;
}

interface WbAwarenessEvent {
  type: "artifact:wb_awareness";
  artifactId: string;
  clientId: string;
  state: string;
  editorId: string;
}

type WbPubsubEvent = WbOpEvent | WbAwarenessEvent;

/**
 * Dispatch a whiteboard event arriving from Redis pub/sub. Currently only
 * `artifact:wb_op` mutates the local Y.Doc replica; awareness blobs are
 * relayed without server-side state.
 */
export function applyWhiteboardPubsubEvent(event: unknown): void {
  const wbEvent = event as WbPubsubEvent;
  if (wbEvent.type !== "artifact:wb_op") return;
  if (!hasWhiteboardDoc(wbEvent.artifactId)) return;

  try {
    const updateBytes = base64ToBytes(wbEvent.update);
    applyWhiteboardOp(wbEvent.artifactId, updateBytes, wbEvent.editorId);
  } catch (error) {
    wsLog.warn("Failed to decode/apply whiteboard pubsub op", {
      error,
      artifactId: wbEvent.artifactId,
    });
  }
}
