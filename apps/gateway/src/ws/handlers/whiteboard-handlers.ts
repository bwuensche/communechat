// F066: Whiteboard realtime WebSocket handlers.
//
// Handles five inbound message types for `type === "whiteboard"` artifacts:
//   * artifact:wb_subscribe       — register subscriber, seed permission cache
//   * artifact:wb_unsubscribe     — drop subscriber
//   * artifact:wb_op              — apply Yjs update locally + fan-out
//   * artifact:wb_awareness       — relay awareness blob (best-effort, no apply)
//   * artifact:wb_sync_request    — answer with state-vector diff (direct send)
//
// Op fan-out reuses the existing `server:{serverId}:messages` Redis pub/sub
// channel so peer gateways receive the event back through their normal
// subscription path. The `applyWhiteboardOp` call is idempotent on the
// originating gateway because Yjs treats a re-applied update as a no-op.
//
// Permission gating: a 60-second per-(connection, artifactId) cache holds
// `{ canView, canEdit }`. `wb_subscribe` is the only path that fetches
// permissions; all other handlers consult the cache. Cache misses on
// `wb_op` reject silently with no fan-out (the client's subscribe must
// have failed or been GC'd).

import type { ServerWebSocket } from "bun";
import { eq } from "drizzle-orm";
import { db, artifacts as artifactsTable } from "@commune/db";
import type { WSData } from "../connection-manager";
import { wsLog } from "../../platform/logger";
import {
  checkChannelEditArtifacts,
  checkChannelViewArtifacts,
  checkCategoryEditArtifacts,
  checkCategoryViewArtifacts,
  checkEditArtifactsPermission,
  checkViewArtifactsPermission,
} from "../../platform/permissions";
import { broadcastArtifactEvent } from "../../modules/agents/artifact-service";
import {
  applyWhiteboardOp,
  base64ToBytes,
  bytesToBase64,
  hasWhiteboardDoc,
  recordWhiteboardOpDirection,
  resolveWhiteboardSync,
  subscribeWhiteboard,
  unsubscribeWhiteboard,
} from "../../modules/whiteboard/realtime-service";
import { rateLimit } from "@commune/gateway-shared";
import { MAX_WB_UPDATE_BYTES } from "@commune/types";

// F066: per-(user, artifact) wb_op rate limit. Spec mandates 60 ops/sec/pair
// — a hard backstop against a malicious or buggy client flooding the gateway
// with Yjs updates. Far above any realistic drawing rate (tldraw debounces
// strokes well below this) so it should never fire under normal use.
const WB_OPS_LIMIT_PER_SECOND = 60;

// ---------------------------------------------------------------------------
// Per-connection permission cache
// ---------------------------------------------------------------------------

interface PermCacheEntry {
  canView: boolean;
  canEdit: boolean;
  /** F066 perf: scope cached at subscribe time so wb_op fan-out skips a per-op DB roundtrip. */
  serverId: string;
  channelId: string | null;
  categoryId: string | null;
  expiresAt: number;
}

const PERM_CACHE_TTL_MS = 60_000;

// Map<userId, Map<artifactId, entry>>. Cleared from the close path.
const permCache = new Map<string, Map<string, PermCacheEntry>>();

function getPermCacheEntry(
  userId: string,
  artifactId: string,
): PermCacheEntry | null {
  const userCache = permCache.get(userId);
  if (!userCache) return null;
  const entry = userCache.get(artifactId);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    userCache.delete(artifactId);
    return null;
  }
  return entry;
}

function setPermCacheEntry(
  userId: string,
  artifactId: string,
  canView: boolean,
  canEdit: boolean,
  serverId: string,
  channelId: string | null,
  categoryId: string | null,
): void {
  let userCache = permCache.get(userId);
  if (!userCache) {
    userCache = new Map();
    permCache.set(userId, userCache);
  }
  userCache.set(artifactId, {
    canView,
    canEdit,
    serverId,
    channelId,
    categoryId,
    expiresAt: Date.now() + PERM_CACHE_TTL_MS,
  });
}

/** Called from the WS close handler to drop a user's permission cache. */
export function clearWhiteboardPermCacheForUser(userId: string): void {
  permCache.delete(userId);
}

/**
 * F066: invoked from connection-manager when a permission-changing pub/sub
 * event lands on a server this user belongs to. We can't cheaply target a
 * single artifact, so we wipe the user's whole whiteboard perm cache —
 * subsequent wb_op / wb_awareness events will silently no-op until the next
 * wb_subscribe re-seeds the cache. This is the same model the F063 lock-cache
 * uses (revocation latency is bounded by the next subscribe rather than the
 * 60s TTL).
 */
export function invalidateWhiteboardPermCacheForUser(userId: string): void {
  permCache.delete(userId);
}

// ---------------------------------------------------------------------------
// Permission resolution
// ---------------------------------------------------------------------------

async function resolveArtifactPermissions(
  userId: string,
  artifactId: string,
): Promise<
  | {
      ok: true;
      canView: boolean;
      canEdit: boolean;
      serverId: string;
      channelId: string | null;
      categoryId: string | null;
    }
  | { ok: false; reason: "NOT_FOUND" | "NOT_WHITEBOARD" | "DENIED" }
> {
  const row = await db.query.artifacts.findFirst({
    where: eq(artifactsTable.id, artifactId),
  });
  if (!row) return { ok: false, reason: "NOT_FOUND" };
  if (row.type !== "whiteboard") return { ok: false, reason: "NOT_WHITEBOARD" };

  // Resolve scope-aware view + edit. Each branch fully assigns canView,
  // and edit is only checked when view passed (cheap short-circuit).
  let canView: boolean;
  let canEdit = false;

  if (row.channelId) {
    const view = await checkChannelViewArtifacts(userId, row.channelId);
    canView = view.ok;
    if (canView) {
      const edit = await checkChannelEditArtifacts(userId, row.channelId);
      canEdit = edit.ok;
    }
  } else if (row.categoryId) {
    const view = await checkCategoryViewArtifacts(userId, row.categoryId);
    canView = view.ok;
    if (canView) {
      const edit = await checkCategoryEditArtifacts(userId, row.categoryId);
      canEdit = edit.ok;
    }
  } else {
    const view = await checkViewArtifactsPermission(userId, row.serverId);
    canView = view.ok;
    if (canView) {
      const edit = await checkEditArtifactsPermission(userId, row.serverId);
      canEdit = edit.ok;
    }
  }

  if (!canView) return { ok: false, reason: "DENIED" };
  return {
    ok: true,
    canView,
    canEdit,
    serverId: row.serverId,
    channelId: row.channelId,
    categoryId: row.categoryId,
  };
}

// ---------------------------------------------------------------------------
// Inbound handlers
// ---------------------------------------------------------------------------

export interface WbSubscribePayload {
  type: "artifact:wb_subscribe";
  artifactId: string;
}

export interface WbUnsubscribePayload {
  type: "artifact:wb_unsubscribe";
  artifactId: string;
}

export interface WbOpPayload {
  type: "artifact:wb_op";
  artifactId: string;
  update: string;
  originClientId: string;
}

export interface WbAwarenessPayload {
  type: "artifact:wb_awareness";
  artifactId: string;
  clientId: string;
  state: string;
}

export interface WbSyncRequestPayload {
  type: "artifact:wb_sync_request";
  artifactId: string;
  sv?: string;
}

/** A WS connection identifier — used by realtime-service to track subscribers. */
function connectionIdFor(userId: string): string {
  // F066: a user has at most one WS connection at a time per connection-manager
  // semantics, so userId works as the connection identifier here. If/when the
  // gateway supports multi-tab WS sessions, extend this to include a tab id.
  return userId;
}

export async function handleWbSubscribe(
  ws: ServerWebSocket<WSData>,
  payload: WbSubscribePayload,
): Promise<void> {
  const userId = ws.data.userId;
  try {
    const perms = await resolveArtifactPermissions(userId, payload.artifactId);
    if (!perms.ok) {
      ws.send(
        JSON.stringify({
          type: "error",
          code: perms.reason,
          message:
            perms.reason === "DENIED"
              ? "Cannot view this whiteboard"
              : perms.reason === "NOT_FOUND"
                ? "Whiteboard not found"
                : "Artifact is not a whiteboard",
        }),
      );
      return;
    }
    setPermCacheEntry(
      userId,
      payload.artifactId,
      perms.canView,
      perms.canEdit,
      perms.serverId,
      perms.channelId,
      perms.categoryId,
    );
    const sub = await subscribeWhiteboard(
      payload.artifactId,
      connectionIdFor(userId),
    );
    if (!sub.ok) {
      ws.send(
        JSON.stringify({
          type: "error",
          code: sub.reason,
          message: "Could not subscribe to whiteboard",
        }),
      );
    }
  } catch (error) {
    wsLog.error("Whiteboard subscribe failed", {
      error,
      userId,
      artifactId: payload.artifactId,
    });
  }
}

export function handleWbUnsubscribe(
  ws: ServerWebSocket<WSData>,
  payload: WbUnsubscribePayload,
): void {
  const userId = ws.data.userId;
  unsubscribeWhiteboard(payload.artifactId, connectionIdFor(userId));
  // Permission cache lingers under TTL; cheap to keep.
}

export async function handleWbOp(
  ws: ServerWebSocket<WSData>,
  payload: WbOpPayload,
): Promise<void> {
  const userId = ws.data.userId;
  const cache = getPermCacheEntry(userId, payload.artifactId);
  if (!cache || !cache.canEdit) {
    // Silent rejection: the client should have subscribed first. We do not
    // leak whether the artifact exists or whether the user lacks edit (vs
    // view) permission.
    return;
  }

  // F066: dedicated `wb_ops` per-(user, artifact) bucket — 60/s, hard. The
  // global hard bucket (10/s for writes) is too tight for active drawing.
  // Atomic Lua INCR + EXPIRE in `rateLimit()` keeps this cheap.
  const wbOpsKey = `ratelimit:wbOps:${userId}:${payload.artifactId}`;
  if (await rateLimit(wbOpsKey, WB_OPS_LIMIT_PER_SECOND, 1)) {
    wsLog.warn("Whiteboard ops storm rate-limited", {
      userId,
      artifactId: payload.artifactId,
    });
    return;
  }

  const updateBytes = base64ToBytes(payload.update);
  if (updateBytes.byteLength > MAX_WB_UPDATE_BYTES) {
    ws.send(
      JSON.stringify({
        type: "error",
        code: "VALIDATION_ERROR",
        message: "Whiteboard update exceeds size cap",
      }),
    );
    return;
  }

  recordWhiteboardOpDirection("in", updateBytes.byteLength);

  // Apply the op to THIS gateway's Y.Doc replica synchronously. Without this,
  // the local replica diverges from clients (and the coordinator's idle
  // snapshot timer never sees `lastEditorId`, so the 60s auto-snapshot never
  // fires). `applyWhiteboardOp` itself is idempotent at the Yjs layer — a
  // peer-gateway re-apply (when we later move ops onto Redis pub/sub for
  // cross-gateway fan-out) is a no-op. It also increments the `applied`
  // direction counter and reschedules the coordinator's idle timer.
  applyWhiteboardOp(payload.artifactId, updateBytes, userId);

  // Fan out to clients on this gateway. F066 perf: scope is cached at
  // subscribe time, so no per-op DB roundtrip. (Cross-gateway fan-out is a
  // pre-existing limitation of the artifact-event broadcast pattern, not
  // specific to F066 — tracked separately.)
  try {
    broadcastArtifactEvent(cache.serverId, cache.channelId, cache.categoryId, {
      type: "artifact:wb_op",
      artifactId: payload.artifactId,
      update: payload.update,
      originClientId: payload.originClientId,
      editorId: userId,
    });
    recordWhiteboardOpDirection("out", updateBytes.byteLength);
  } catch (error) {
    wsLog.warn("Whiteboard op publish failed", {
      error,
      userId,
      artifactId: payload.artifactId,
    });
  }
}

export function handleWbAwareness(
  ws: ServerWebSocket<WSData>,
  payload: WbAwarenessPayload,
): void {
  const userId = ws.data.userId;
  const cache = getPermCacheEntry(userId, payload.artifactId);
  if (!cache || !cache.canView) return;

  try {
    broadcastArtifactEvent(cache.serverId, cache.channelId, cache.categoryId, {
      type: "artifact:wb_awareness",
      artifactId: payload.artifactId,
      clientId: payload.clientId,
      state: payload.state,
      editorId: userId,
    });
  } catch (error) {
    wsLog.debug("Whiteboard awareness publish failed (ignored)", {
      error,
      userId,
      artifactId: payload.artifactId,
    });
  }
}

export async function handleWbSyncRequest(
  ws: ServerWebSocket<WSData>,
  payload: WbSyncRequestPayload,
): Promise<void> {
  const userId = ws.data.userId;
  const cache = getPermCacheEntry(userId, payload.artifactId);
  if (!cache || !cache.canView) return;

  // If the doc isn't loaded on this gateway yet (cold), the subscribe
  // pathway will load it. Sync requests against an unloaded doc return
  // an empty diff — clients should subscribe before sync.
  if (!hasWhiteboardDoc(payload.artifactId)) {
    // Trigger a load by subscribing — idempotent.
    await subscribeWhiteboard(payload.artifactId, connectionIdFor(userId));
  }

  const sv = payload.sv ? base64ToBytes(payload.sv) : null;
  const diff = resolveWhiteboardSync(payload.artifactId, sv);
  if (!diff) {
    return;
  }
  ws.send(
    JSON.stringify({
      type: "artifact:wb_sync_response",
      artifactId: payload.artifactId,
      update: bytesToBase64(diff.update),
      sceneAt: diff.sceneAt,
    }),
  );
}
