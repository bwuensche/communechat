// F066: Whiteboard realtime service.
//
// Owns the in-memory Y.Doc registry per artifact, coordinator election,
// idle-snapshot scheduling, sync-request resolution, and Postgres
// persistence for whiteboard artifacts. The CRDT replicas converge on every
// gateway that has subscribers; a single elected coordinator gateway per
// artifact owns the side effects that must run exactly once (idle snapshot,
// snapshot-saved broadcast, ops-stream archiving in Redis).
//
// Op fan-out across gateways uses the existing `server:{serverId}:messages`
// Redis pub/sub channel — there is no new pub/sub channel. Each gateway
// receives the WS event back from pub/sub, decodes the base64 update, and
// applies it to its local Y.Doc replica. Yjs guarantees convergence
// regardless of order; per-replica ordering is causal which is correct CRDT
// semantics.

import * as Y from "yjs";
import { randomUUID } from "node:crypto";
import { eq, desc } from "drizzle-orm";
import { db, artifacts as artifactsTable, artifactVersions } from "@commune/db";
import type { WhiteboardContentEnvelope, ArtifactType } from "@commune/types";
import { getRedis } from "@commune/utils/redis";
import { getLogger } from "@commune/utils/logger";
import type { MetricsCounter, MetricsHistogram } from "@commune/gateway-shared";
import {
  electCoordinator,
  refreshCoordinator,
  releaseCoordinator,
  COORD_REFRESH_INTERVAL_MS,
} from "./coordinator-redis";
import {
  broadcastArtifactEvent,
  saveArtifactWithVersion,
} from "../agents/artifact-service";

const log = getLogger(["commune", "gateway", "whiteboard", "realtime"]);

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Coordinator schedules an idle snapshot this long after the last applied op. */
export const IDLE_SNAPSHOT_DELAY_MS = 60_000;

/** Soft cap on in-memory Y.Doc replicas per gateway. Eviction is LRU non-coordinator-first. */
export const MAX_ACTIVE_DOCS = 200;

/** Inactive Y.Docs (no subscribers) are GC'd this long after the last touch. */
const INACTIVE_DOC_GC_MS = 5 * 60_000;

/** Live snapshot key in Redis (last `Y.encodeStateAsUpdate`, base64). */
function liveDocKey(artifactId: string): string {
  return `wb:${artifactId}:doc`;
}

/** TTL for the live Redis snapshot, refreshed on every coordinator-write. */
const LIVE_DOC_TTL_SECONDS = 24 * 60 * 60;

// ---------------------------------------------------------------------------
// Metric injection (set from index.ts at gateway boot)
// ---------------------------------------------------------------------------

type OpDirection = "in" | "out" | "applied";
type SnapshotTrigger = "idle" | "explicit" | "recovery";
type CoordinatorEvent = "elected" | "lost" | "refreshed";

let opsCounter: MetricsCounter<{ direction: OpDirection }> | null = null;
let opBytesHistogram: MetricsHistogram<{ direction: OpDirection }> | null =
  null;
let snapshotCounter: MetricsCounter<{ type: SnapshotTrigger }> | null = null;
let snapshotDurationHistogram: MetricsHistogram<{
  type: SnapshotTrigger;
}> | null = null;
let coordinatorEventsCounter: MetricsCounter<{
  type: CoordinatorEvent;
}> | null = null;
let activeDocsGauge: { set(value: number): void } | null = null;

export function setWhiteboardMetrics(metrics: {
  ops: MetricsCounter<{ direction: OpDirection }>;
  opBytes: MetricsHistogram<{ direction: OpDirection }>;
  snapshots: MetricsCounter<{ type: SnapshotTrigger }>;
  snapshotDuration: MetricsHistogram<{ type: SnapshotTrigger }>;
  coordinatorEvents: MetricsCounter<{ type: CoordinatorEvent }>;
  activeDocs: { set(value: number): void };
}): void {
  opsCounter = metrics.ops;
  opBytesHistogram = metrics.opBytes;
  snapshotCounter = metrics.snapshots;
  snapshotDurationHistogram = metrics.snapshotDuration;
  coordinatorEventsCounter = metrics.coordinatorEvents;
  activeDocsGauge = metrics.activeDocs;
}

// ---------------------------------------------------------------------------
// Per-artifact doc registry
// ---------------------------------------------------------------------------

interface DocEntry {
  artifactId: string;
  serverId: string;
  doc: Y.Doc;
  /** Connections currently subscribed to this artifact's realtime stream on THIS gateway. */
  subscribers: Set<string>; // connection ids
  /** Last activity timestamp (ms) — refreshed on every applied op or sync. */
  lastTouchedMs: number;
  /** When did we last become idle (no ops). Coordinator schedules snapshot from this. */
  idleSnapshotTimer: ReturnType<typeof setTimeout> | null;
  /** Author of the last applied op — used as the synthetic editor on idle snapshots. */
  lastEditorId: string | null;
  /** Whether this gateway currently holds the coordinator lease for this artifact. */
  isCoordinator: boolean;
  /** Coordinator refresh interval handle. */
  coordRefreshTimer: ReturnType<typeof setInterval> | null;
}

const registry = new Map<string, DocEntry>();

const GATEWAY_ID = process.env.GATEWAY_INSTANCE_ID ?? randomUUID();

function updateActiveDocsGauge(): void {
  activeDocsGauge?.set(registry.size);
}

/**
 * F066: record an op direction outside the apply path (handler-side
 * "in"/"out"). The "applied" direction is recorded inside `applyWhiteboardOp`
 * itself.
 */
export function recordWhiteboardOpDirection(
  direction: "in" | "out",
  bytes: number,
): void {
  opsCounter?.inc({ direction });
  opBytesHistogram?.observe({ direction }, bytes);
}

// ---------------------------------------------------------------------------
// Coordinator lifecycle
// ---------------------------------------------------------------------------

async function tryElectCoordinator(entry: DocEntry): Promise<void> {
  const outcome = await electCoordinator(entry.artifactId, GATEWAY_ID);
  if (outcome.status === "elected") {
    entry.isCoordinator = true;
    coordinatorEventsCounter?.inc({ type: "elected" });
    log.info("Whiteboard coordinator elected", {
      artifactId: entry.artifactId,
      gatewayId: GATEWAY_ID,
    });
    if (!entry.coordRefreshTimer) {
      entry.coordRefreshTimer = setInterval(() => {
        void runCoordinatorRefresh(entry);
      }, COORD_REFRESH_INTERVAL_MS);
    }
  }
}

async function runCoordinatorRefresh(entry: DocEntry): Promise<void> {
  if (!entry.isCoordinator) return;
  const outcome = await refreshCoordinator(entry.artifactId, GATEWAY_ID);
  if (outcome.status === "lost") {
    coordinatorEventsCounter?.inc({ type: "lost" });
    entry.isCoordinator = false;
    if (entry.coordRefreshTimer) {
      clearInterval(entry.coordRefreshTimer);
      entry.coordRefreshTimer = null;
    }
    if (entry.idleSnapshotTimer) {
      clearTimeout(entry.idleSnapshotTimer);
      entry.idleSnapshotTimer = null;
    }
    log.warn("Whiteboard coordinator lost", {
      artifactId: entry.artifactId,
      newHolder: outcome.holderGatewayId,
    });
  } else {
    coordinatorEventsCounter?.inc({ type: "refreshed" });
  }
}

// ---------------------------------------------------------------------------
// Doc loading (cold path: from Redis or Postgres)
// ---------------------------------------------------------------------------

async function loadDocFromPostgres(
  artifactId: string,
): Promise<{ doc: Y.Doc; serverId: string } | null> {
  const row = await db.query.artifacts.findFirst({
    where: eq(artifactsTable.id, artifactId),
  });
  if (!row) return null;
  if ((row.type as ArtifactType) !== "whiteboard") return null;

  const doc = new Y.Doc();
  if (row.content && row.content.length > 0) {
    try {
      const envelope = JSON.parse(
        row.content,
      ) as Partial<WhiteboardContentEnvelope>;
      if (envelope.yjsState) {
        Y.applyUpdate(doc, base64ToBytes(envelope.yjsState));
      }
    } catch (error) {
      // Corrupt envelope — start with an empty doc rather than failing the
      // entire artifact session. Operators see a warn-level log.
      log.warn("Failed to parse whiteboard envelope; starting empty doc", {
        artifactId,
        error,
      });
    }
  }
  return { doc, serverId: row.serverId };
}

async function loadDocFromRedis(artifactId: string): Promise<Y.Doc | null> {
  const redis = getRedis();
  try {
    const b64 = await redis.get(liveDocKey(artifactId));
    if (!b64) return null;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, base64ToBytes(b64));
    return doc;
  } catch (error) {
    log.warn("Failed to load live whiteboard doc from Redis", {
      artifactId,
      error,
    });
    return null;
  }
}

async function refreshLiveDocSnapshot(entry: DocEntry): Promise<void> {
  if (!entry.isCoordinator) return;
  const redis = getRedis();
  try {
    const update = Y.encodeStateAsUpdate(entry.doc);
    await redis.set(
      liveDocKey(entry.artifactId),
      bytesToBase64(update),
      "EX",
      LIVE_DOC_TTL_SECONDS,
    );
  } catch (error) {
    log.warn("Failed to refresh live whiteboard doc in Redis", {
      artifactId: entry.artifactId,
      error,
    });
  }
}

// ---------------------------------------------------------------------------
// Public API: subscribe / unsubscribe / op / sync / snapshot
// ---------------------------------------------------------------------------

export interface SubscribeResult {
  ok: true;
  serverId: string;
}

export interface SubscribeFailure {
  ok: false;
  reason: "NOT_FOUND" | "NOT_WHITEBOARD";
}

/**
 * Register a connection as a subscriber to a whiteboard's realtime stream.
 * Loads the Y.Doc from cache / Redis / Postgres on first subscribe and
 * triggers coordinator election. Idempotent for repeated subscribes from
 * the same connection.
 */
export async function subscribeWhiteboard(
  artifactId: string,
  connectionId: string,
): Promise<SubscribeResult | SubscribeFailure> {
  let entry = registry.get(artifactId);
  if (!entry) {
    // Cap check (soft) — refuse new subscribes once we hit the doc cap.
    if (registry.size >= MAX_ACTIVE_DOCS) {
      log.warn("Whiteboard doc cap reached; rejecting new subscribe", {
        artifactId,
        cap: MAX_ACTIVE_DOCS,
      });
      return { ok: false, reason: "NOT_FOUND" };
    }

    // Try Redis first (cheap), fall back to Postgres (cold load).
    const fromRedis = await loadDocFromRedis(artifactId);
    let doc: Y.Doc;
    let serverId: string;
    if (fromRedis) {
      // Redis hit means a doc is live — but we still need serverId from PG.
      const row = await db.query.artifacts.findFirst({
        where: eq(artifactsTable.id, artifactId),
      });
      if (!row || (row.type as ArtifactType) !== "whiteboard") {
        return { ok: false, reason: row ? "NOT_WHITEBOARD" : "NOT_FOUND" };
      }
      doc = fromRedis;
      serverId = row.serverId;
    } else {
      const fromPg = await loadDocFromPostgres(artifactId);
      if (!fromPg) return { ok: false, reason: "NOT_FOUND" };
      doc = fromPg.doc;
      serverId = fromPg.serverId;
      // First gateway to wake up a cold doc seeds Redis from Postgres.
      snapshotCounter?.inc({ type: "recovery" });
    }

    entry = {
      artifactId,
      serverId,
      doc,
      subscribers: new Set(),
      lastTouchedMs: Date.now(),
      idleSnapshotTimer: null,
      lastEditorId: null,
      isCoordinator: false,
      coordRefreshTimer: null,
    };
    registry.set(artifactId, entry);
    updateActiveDocsGauge();

    void tryElectCoordinator(entry).catch((error) => {
      log.error("Coordinator election failed (background)", {
        error,
        artifactId,
      });
    });
  }

  entry.subscribers.add(connectionId);
  entry.lastTouchedMs = Date.now();
  return { ok: true, serverId: entry.serverId };
}

export function unsubscribeWhiteboard(
  artifactId: string,
  connectionId: string,
): void {
  const entry = registry.get(artifactId);
  if (!entry) return;
  entry.subscribers.delete(connectionId);
  // Don't tear down the doc immediately — keep it warm for INACTIVE_DOC_GC_MS
  // so a quick page-reload doesn't pay the cold-load cost.
  entry.lastTouchedMs = Date.now();
}

/**
 * Apply an inbound Yjs update to the local Y.Doc replica. Called both for
 * locally-originated ops (from a WS client on this gateway) and for ops
 * received over Redis pub/sub from peer gateways. Convergence is provided
 * by Yjs.
 *
 * Returns whether the doc was found and the update was applied. If false,
 * the caller should ignore the op.
 */
export function applyWhiteboardOp(
  artifactId: string,
  updateBytes: Uint8Array,
  editorId: string,
): boolean {
  const entry = registry.get(artifactId);
  if (!entry) return false;
  try {
    Y.applyUpdate(entry.doc, updateBytes);
    entry.lastTouchedMs = Date.now();
    entry.lastEditorId = editorId;
    opsCounter?.inc({ direction: "applied" });
    opBytesHistogram?.observe({ direction: "applied" }, updateBytes.byteLength);

    if (entry.isCoordinator) {
      // Coordinator owns Redis snapshot refresh + idle-snapshot scheduling.
      void refreshLiveDocSnapshot(entry).catch((error) => {
        log.warn("Refresh live doc snapshot failed", {
          error,
          artifactId,
        });
      });
      scheduleIdleSnapshot(entry);
    } else {
      // We're not currently the coordinator. This happens after either an
      // initial election that lost the race (`already_held`) or a refresh
      // that observed the key gone (Redis blip / manual reset / process
      // restart by a peer that died without releasing). Take this op as a
      // signal to retry election so the idle-snapshot path can resume.
      // Fire-and-forget: the next op will retry if this attempt fails too.
      void tryElectCoordinator(entry).catch((error) => {
        log.warn("Coordinator re-election attempt failed", {
          error,
          artifactId,
        });
      });
    }
    return true;
  } catch (error) {
    log.error("Failed to apply whiteboard Yjs update", {
      error,
      artifactId,
      bytes: updateBytes.byteLength,
    });
    return false;
  }
}

/**
 * Resolve a sync request: given a client's state vector, return the diff
 * needed to advance the client to the live server-side state. Omit `sv` to
 * get a full state.
 */
export function resolveWhiteboardSync(
  artifactId: string,
  sv: Uint8Array | null,
): { update: Uint8Array; sceneAt: string } | null {
  const entry = registry.get(artifactId);
  if (!entry) return null;
  const update = sv
    ? Y.encodeStateAsUpdate(entry.doc, sv)
    : Y.encodeStateAsUpdate(entry.doc);
  return {
    update,
    sceneAt: new Date(entry.lastTouchedMs).toISOString(),
  };
}

/** Returns true if this gateway has a live replica of the artifact's doc. */
export function hasWhiteboardDoc(artifactId: string): boolean {
  return registry.has(artifactId);
}

/**
 * Look up the latest persisted version_number for an artifact. Used to fill
 * the `versionNumber` field on `wb_snapshot_saved` so clients can refresh
 * their history panel without a separate fetch. Falls back to `null` on
 * error — the event still fires, the panel just refetches lazily.
 */
async function latestVersionNumber(artifactId: string): Promise<number | null> {
  try {
    const row = await db
      .select({ vn: artifactVersions.versionNumber })
      .from(artifactVersions)
      .where(eq(artifactVersions.artifactId, artifactId))
      .orderBy(desc(artifactVersions.versionNumber))
      .limit(1);
    return row[0]?.vn ?? null;
  } catch {
    return null;
  }
}

/**
 * F066: emit `artifact:wb_snapshot_saved` to all subscribed clients after a
 * snapshot has been durably persisted. Reuses the scope-aware broadcast
 * helper so the fan-out matches the artifact's scope (channel / category /
 * server). Failures are swallowed — the snapshot row already committed.
 */
async function broadcastSnapshotSaved(
  artifactId: string,
  serverId: string,
  channelId: string | null,
  categoryId: string | null,
  editorId: string,
  snapshotAt: string,
): Promise<void> {
  const versionNumber = await latestVersionNumber(artifactId);
  if (versionNumber === null) return;
  broadcastArtifactEvent(serverId, channelId, categoryId, {
    type: "artifact:wb_snapshot_saved",
    artifactId,
    versionNumber,
    editorId,
    snapshotAt,
  });
}

/**
 * Public entry-point used by the REST PUT path: when a realtime artifact is
 * saved via the explicit "Save snapshot" button, the route handler calls this
 * after the persistence succeeds so subscribed WS clients get the
 * dedicated `wb_snapshot_saved` event in addition to the standard
 * `artifact:updated` broadcast.
 */
export async function broadcastExplicitWhiteboardSnapshot(
  artifactId: string,
  serverId: string,
  channelId: string | null,
  categoryId: string | null,
  editorId: string,
  snapshotAt: string,
): Promise<void> {
  snapshotCounter?.inc({ type: "explicit" });
  await broadcastSnapshotSaved(
    artifactId,
    serverId,
    channelId,
    categoryId,
    editorId,
    snapshotAt,
  );
}

/**
 * Force a snapshot to be persisted to Postgres (idle-timer path). Only
 * invoked when this gateway is the coordinator.
 */
async function persistIdleSnapshot(entry: DocEntry): Promise<void> {
  if (!entry.isCoordinator) return;
  if (!entry.lastEditorId) return; // nothing to attribute it to

  const start = Date.now();
  try {
    const update = Y.encodeStateAsUpdate(entry.doc);
    const snapshotAt = new Date().toISOString();
    const envelope: WhiteboardContentEnvelope = {
      v: 1,
      yjsState: bytesToBase64(update),
      snapshotAt,
    };
    const result = await saveArtifactWithVersion(
      entry.artifactId,
      entry.lastEditorId,
      {
        content: JSON.stringify(envelope),
        saveNonce: randomUUID(),
      },
    );
    if (!result.ok) {
      log.warn("Idle snapshot persist failed", {
        artifactId: entry.artifactId,
        error: result.error,
      });
      return;
    }
    snapshotCounter?.inc({ type: "idle" });
    snapshotDurationHistogram?.observe(
      { type: "idle" },
      (Date.now() - start) / 1000,
    );
    log.info("Whiteboard idle snapshot persisted", {
      artifactId: entry.artifactId,
      durationMs: Date.now() - start,
    });

    // Pull scope from the saved artifact (post-commit) so the snapshot-saved
    // broadcast targets the right viewers.
    const saved = result.value;
    await broadcastSnapshotSaved(
      entry.artifactId,
      saved.serverId,
      saved.channelId,
      saved.categoryId,
      entry.lastEditorId,
      snapshotAt,
    );
  } catch (error) {
    log.error("Idle snapshot persist threw", {
      error,
      artifactId: entry.artifactId,
    });
  }
}

function scheduleIdleSnapshot(entry: DocEntry): void {
  if (!entry.isCoordinator) return;
  if (entry.idleSnapshotTimer) {
    clearTimeout(entry.idleSnapshotTimer);
  }
  log.debug("Scheduling idle snapshot", {
    artifactId: entry.artifactId,
    delayMs: IDLE_SNAPSHOT_DELAY_MS,
  });
  entry.idleSnapshotTimer = setTimeout(() => {
    log.info("Idle snapshot timer fired", { artifactId: entry.artifactId });
    entry.idleSnapshotTimer = null;
    void persistIdleSnapshot(entry);
  }, IDLE_SNAPSHOT_DELAY_MS);
}

// ---------------------------------------------------------------------------
// GC: drop docs that have no subscribers and have been idle for a while
// ---------------------------------------------------------------------------

let gcTimer: ReturnType<typeof setInterval> | null = null;

export function startWhiteboardGc(): void {
  if (gcTimer) return;
  gcTimer = setInterval(() => {
    const now = Date.now();
    for (const [artifactId, entry] of registry) {
      if (
        entry.subscribers.size === 0 &&
        now - entry.lastTouchedMs > INACTIVE_DOC_GC_MS
      ) {
        if (entry.coordRefreshTimer) clearInterval(entry.coordRefreshTimer);
        if (entry.idleSnapshotTimer) clearTimeout(entry.idleSnapshotTimer);
        if (entry.isCoordinator) {
          void releaseCoordinator(artifactId, GATEWAY_ID).catch(() => {});
        }
        entry.doc.destroy();
        registry.delete(artifactId);
        log.info("Whiteboard doc GC'd", { artifactId });
      }
    }
    updateActiveDocsGauge();
  }, 60_000);
}

export function stopWhiteboardGc(): void {
  if (gcTimer) {
    clearInterval(gcTimer);
    gcTimer = null;
  }
}

// ---------------------------------------------------------------------------
// Encoding helpers
// ---------------------------------------------------------------------------

export function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
}

export function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
