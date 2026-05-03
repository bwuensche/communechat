// Prometheus metrics factory for Commune gateways.
//
// Each gateway creates its own metrics instance via createMetrics().
// Uses prom-client directly (not @hono/prometheus) to avoid polluting
// the chained AppType used by the frontend's typed RPC client.

import { Registry, Counter, Histogram, Gauge } from "prom-client";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { markPublic } from "./auth-gate";

/**
 * Structural type for an injectable labeled counter — avoids prom-client
 * import in modules. Generic over label shape so counters with non-`type`
 * label keys (e.g. F066 `whiteboard_ops_total{direction}`) can be injected
 * without re-importing prom-client. Default `{ type: string }` preserves
 * the prior single-label shape so existing injection sites compile unchanged.
 */
export type MetricsCounter<L = { type: string }> = {
  inc(labels: L): void;
};

/** Structural type for an injectable no-label counter */
export type MetricsSimpleCounter = { inc(value?: number): void };

/**
 * Structural type for an injectable labeled histogram.
 *
 * Generic over label shape so histograms with additional label dimensions
 * (e.g. F063 `artifact_content_bytes` with `{ type, artifact_type }`) can be
 * injected into service modules without re-importing prom-client. The default
 * `{ type: string }` preserves the prior single-label shape so existing
 * injection sites continue to compile without change.
 */
export type MetricsHistogram<L = { type: string }> = {
  observe(labels: L, value: number): void;
};

/** Grouped handles for background job metrics — avoids 3-arg setter boilerplate */
export interface JobMetricsHandles {
  completed: MetricsCounter;
  failed: MetricsCounter;
  duration: MetricsHistogram;
}

const EXCLUDED_PATHS = new Set(["/metrics", "/health"]);

function shouldSkipPath(path: string): boolean {
  return EXCLUDED_PATHS.has(path) || path.startsWith("/health/");
}

export interface MetricsOptions {
  /** Metric name prefix (default: "commune") */
  prefix?: string;
  /** Build version info for the build_info gauge */
  buildInfo?: { version: string; gitCommit: string };
  /** Callback to read current WS stats (main gateway only) */
  getWsStats?: () => {
    totalConnections: number;
    serverCount: number;
    channelCount: number;
  };
}

export interface MetricsInstance {
  registry: Registry;
  httpTimingMiddleware: MiddlewareHandler;
  metricsRoutes: Hono;
  pubsubEventsTotal: Counter;
  wsMessagesTotal: Counter;
  authLoginFailuresTotal: Counter;
  messagesTotal: Counter;
  filesUploadedTotal: Counter;
  searchQueriesTotal: Counter;
  dmMessagesTotal: Counter;
  presenceUpdatesTotal: Counter;
  rateLimitHitsTotal: Counter;
  agentMemoryOpsTotal: Counter;
  artifactSaveTotal: Counter;
  artifactLockEventsTotal: Counter;
  /** Argon2 semaphore — queue rejected because queue depth exceeded. */
  passwordHashSaturatedTotal: Counter;
  /** Argon2 semaphore — waiter exceeded queue wait timeout. */
  passwordHashQueueTimeoutTotal: Counter;
  /** F063 hardening (ARCH-012) — artifact content size distribution on save. */
  artifactContentBytes: Histogram;
  /** F063 hardening (L-001) — artifact lock hold duration on release. */
  artifactLockDurationSeconds: Histogram;
  /** F066 — whiteboard CRDT op counter (`{ direction: "in" | "out" | "applied" }`). */
  whiteboardOpsTotal: Counter;
  /** F066 — whiteboard op byte size distribution. */
  whiteboardOpBytes: Histogram;
  /** F066 — active Y.Doc replicas on this gateway. */
  whiteboardActiveDocs: Gauge;
  /** F066 — snapshot persisted to Postgres (`{ trigger: "idle" | "explicit" | "recovery" }`). */
  whiteboardSnapshotTotal: Counter;
  /** F066 — snapshot persistence wall-clock duration. */
  whiteboardSnapshotDurationSeconds: Histogram;
  /** F066 — coordinator lifecycle (`{ type: "elected" | "lost" | "refreshed" }`). */
  whiteboardCoordinatorEventsTotal: Counter;
  jobsCompletedTotal: Counter;
  jobsFailedTotal: Counter;
  filesUploadSizeBytes: Histogram;
  searchDurationSeconds: Histogram;
  jobsDurationSeconds: Histogram;
}

export function createMetrics(opts: MetricsOptions): MetricsInstance {
  const prefix = opts.prefix || "commune";
  const registry = new Registry();

  const httpDuration = new Histogram({
    name: `${prefix}_http_request_duration_seconds`,
    help: "HTTP request duration in seconds",
    labelNames: ["method", "route", "status_code"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });

  const httpTotal = new Counter({
    name: `${prefix}_http_requests_total`,
    help: "Total HTTP requests",
    labelNames: ["method", "route", "status_code"],
    registers: [registry],
  });

  // getWsStats() is O(1) — reads .size on three Maps. Safe to call per gauge.
  const getStats = opts.getWsStats;

  new Gauge({
    name: `${prefix}_ws_connections_active`,
    help: "Active WebSocket connections",
    registers: [registry],
    collect() {
      this.set(getStats ? getStats().totalConnections : 0);
    },
  });

  new Gauge({
    name: `${prefix}_ws_servers_active`,
    help: "Number of servers with active WebSocket subscribers",
    registers: [registry],
    collect() {
      this.set(getStats ? getStats().serverCount : 0);
    },
  });

  new Gauge({
    name: `${prefix}_ws_channels_active`,
    help: "Number of channels with active WebSocket subscribers",
    registers: [registry],
    collect() {
      this.set(getStats ? getStats().channelCount : 0);
    },
  });

  const wsMessagesTotal = new Counter({
    name: `${prefix}_ws_messages_total`,
    help: "Total WebSocket messages received",
    labelNames: ["type"],
    registers: [registry],
  });

  const pubsubEventsTotal = new Counter({
    name: `${prefix}_pubsub_events_total`,
    help: "Total pub/sub events by type",
    labelNames: ["type"],
    registers: [registry],
  });

  const authLoginFailuresTotal = new Counter({
    name: `${prefix}_auth_login_failures_total`,
    help: "Total failed login attempts by reason",
    labelNames: ["type"],
    registers: [registry],
  });

  const messagesTotal = new Counter({
    name: `${prefix}_messages_total`,
    help: "Total messages by operation type",
    labelNames: ["type"],
    registers: [registry],
  });

  const filesUploadedTotal = new Counter({
    name: `${prefix}_files_uploaded_total`,
    help: "Total file uploads by content type category",
    labelNames: ["type"],
    registers: [registry],
  });

  const filesUploadSizeBytes = new Histogram({
    name: `${prefix}_files_upload_size_bytes`,
    help: "File upload size in bytes",
    labelNames: ["type"],
    buckets: [
      1024, 10240, 102400, 524288, 1048576, 5242880, 10485760, 52428800,
    ], // 1KB, 10KB, 100KB, 512KB, 1MB, 5MB, 10MB, 50MB
    registers: [registry],
  });

  const searchQueriesTotal = new Counter({
    name: `${prefix}_search_queries_total`,
    help: "Total search queries by type",
    labelNames: ["type"],
    registers: [registry],
  });

  const searchDurationSeconds = new Histogram({
    name: `${prefix}_search_duration_seconds`,
    help: "Search query duration in seconds",
    labelNames: ["type"],
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });

  const dmMessagesTotal = new Counter({
    name: `${prefix}_dm_messages_total`,
    help: "Total DM messages by operation type",
    labelNames: ["type"],
    registers: [registry],
  });

  const presenceUpdatesTotal = new Counter({
    name: `${prefix}_presence_updates_total`,
    help: "Total presence status updates",
    labelNames: ["type"],
    registers: [registry],
  });

  const rateLimitHitsTotal = new Counter({
    name: `${prefix}_rate_limit_hits_total`,
    help: "Total rate limit rejections by action",
    labelNames: ["type"],
    registers: [registry],
  });

  const agentMemoryOpsTotal = new Counter({
    name: `${prefix}_agent_memory_ops_total`,
    help: "Total agent memory operations by type (list, get, set, delete)",
    labelNames: ["type"],
    registers: [registry],
  });

  // F063: artifact editor — save-path and lock-event counters
  const artifactSaveTotal = new Counter({
    name: `${prefix}_artifact_save_total`,
    help: "Total artifact save operations by type (content, metadata, noop, prune, restore, version_conflict, upload_success, upload_rejected_unsupported, upload_rejected_too_large)",
    labelNames: ["type"],
    registers: [registry],
  });

  const artifactLockEventsTotal = new Counter({
    name: `${prefix}_artifact_lock_events_total`,
    help: "Total artifact edit-lock events by type (acquired, refreshed, released, conflict, heartbeat_extended, heartbeat_dropped, expired)",
    labelNames: ["type"],
    registers: [registry],
  });

  // F063 hardening (ARCH-012): artifact content byte size distribution.
  // Bounded label cardinality: 3 save stages × 5 artifact types = 15 series.
  // Bucket boundaries cover 256 B to the 5 MB content cap enforced at the
  // route layer, giving observable latency-like skew if agents start pushing
  // larger payloads over time.
  const artifactContentBytes = new Histogram({
    name: `${prefix}_artifact_content_bytes`,
    help: "Artifact content size in bytes, labeled by save stage and artifact type",
    labelNames: ["type", "artifact_type"],
    buckets: [256, 1024, 4096, 16384, 65536, 262144, 1048576, 5242880],
    registers: [registry],
  });

  // F063 hardening (L-001): wall-clock duration that an artifact edit lock
  // was held, observed at release time. Single "type" label keeps room for
  // future release-reason discrimination (e.g. "expired") without reshaping.
  const artifactLockDurationSeconds = new Histogram({
    name: `${prefix}_artifact_lock_duration_seconds`,
    help: "Artifact edit-lock hold duration in seconds, observed at release",
    labelNames: ["type"],
    buckets: [1, 5, 15, 30, 60, 120, 300, 900],
    registers: [registry],
  });

  // F066: whiteboard realtime — six signals required by the spec. Label
  // cardinality is bounded: direction × 3, type × 3 (idle/explicit/recovery),
  // type × 3 (elected/lost/refreshed). Per-user / per-artifact labels are
  // explicitly avoided so the TSDB stays manageable.
  const whiteboardOpsTotal = new Counter({
    name: `${prefix}_whiteboard_ops_total`,
    help: "Whiteboard Yjs ops by direction (in=client→gateway, out=gateway→client, applied=local Y.Doc apply)",
    labelNames: ["direction"],
    registers: [registry],
  });

  const whiteboardOpBytes = new Histogram({
    name: `${prefix}_whiteboard_op_bytes`,
    help: "Whiteboard Yjs op size in decoded bytes",
    labelNames: ["direction"],
    buckets: [128, 512, 2048, 8192, 16384, 32768, 65536],
    registers: [registry],
  });

  const whiteboardActiveDocs = new Gauge({
    name: `${prefix}_whiteboard_active_docs`,
    help: "Active in-memory Y.Doc replicas on this gateway",
    registers: [registry],
  });

  const whiteboardSnapshotTotal = new Counter({
    name: `${prefix}_whiteboard_snapshot_total`,
    help: "Whiteboard snapshots persisted by trigger (idle, explicit, recovery)",
    labelNames: ["type"],
    registers: [registry],
  });

  const whiteboardSnapshotDurationSeconds = new Histogram({
    name: `${prefix}_whiteboard_snapshot_duration_seconds`,
    help: "Whiteboard snapshot persistence wall-clock duration in seconds",
    labelNames: ["type"],
    buckets: [0.005, 0.025, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  const whiteboardCoordinatorEventsTotal = new Counter({
    name: `${prefix}_whiteboard_coordinator_events_total`,
    help: "Whiteboard coordinator lifecycle events (elected, lost, refreshed)",
    labelNames: ["type"],
    registers: [registry],
  });

  const passwordHashSaturatedTotal = new Counter({
    name: `${prefix}_password_hash_saturated_total`,
    help: "Argon2 hash requests rejected because the semaphore queue was full",
    registers: [registry],
  });

  const passwordHashQueueTimeoutTotal = new Counter({
    name: `${prefix}_password_hash_queue_timeout_total`,
    help: "Argon2 hash waiters that exceeded the queue wait timeout",
    registers: [registry],
  });

  const jobsCompletedTotal = new Counter({
    name: `${prefix}_jobs_completed_total`,
    help: "Total background job completions by job name",
    labelNames: ["type"],
    registers: [registry],
  });

  const jobsFailedTotal = new Counter({
    name: `${prefix}_jobs_failed_total`,
    help: "Total background job failures by job name",
    labelNames: ["type"],
    registers: [registry],
  });

  const jobsDurationSeconds = new Histogram({
    name: `${prefix}_jobs_duration_seconds`,
    help: "Background job duration in seconds",
    labelNames: ["type"],
    buckets: [0.1, 0.5, 1, 5, 10, 30, 60, 120, 300],
    registers: [registry],
  });

  if (opts.buildInfo) {
    const buildInfoGauge = new Gauge({
      name: `${prefix}_build_info`,
      help: "Build information",
      labelNames: ["version", "git_commit"],
      registers: [registry],
    });
    buildInfoGauge
      .labels(opts.buildInfo.version, opts.buildInfo.gitCommit)
      .set(1);
  }

  const httpTimingMiddleware: MiddlewareHandler = async (c, next) => {
    if (shouldSkipPath(c.req.path)) {
      await next();
      return;
    }

    const start = performance.now();
    await next();
    const duration = (performance.now() - start) / 1000;

    // Use matched route pattern for bounded cardinality; fall back to
    // "unmatched" for 404s to prevent label explosion from scanners/fuzzers
    const route = c.req.routePath || "unmatched";
    const method = c.req.method;
    const statusCode = String(c.res.status);

    httpDuration.observe({ method, route, status_code: statusCode }, duration);
    httpTotal.inc({ method, route, status_code: statusCode });
  };

  const metricsRoutes = new Hono().get("/metrics", markPublic(), async (c) => {
    const metrics = await registry.metrics();
    return c.text(metrics, 200, {
      "Content-Type": registry.contentType,
    });
  });

  return {
    registry,
    httpTimingMiddleware,
    metricsRoutes,
    pubsubEventsTotal,
    wsMessagesTotal,
    authLoginFailuresTotal,
    messagesTotal,
    filesUploadedTotal,
    filesUploadSizeBytes,
    searchQueriesTotal,
    searchDurationSeconds,
    dmMessagesTotal,
    presenceUpdatesTotal,
    rateLimitHitsTotal,
    agentMemoryOpsTotal,
    artifactSaveTotal,
    artifactLockEventsTotal,
    artifactContentBytes,
    artifactLockDurationSeconds,
    whiteboardOpsTotal,
    whiteboardOpBytes,
    whiteboardActiveDocs,
    whiteboardSnapshotTotal,
    whiteboardSnapshotDurationSeconds,
    whiteboardCoordinatorEventsTotal,
    passwordHashSaturatedTotal,
    passwordHashQueueTimeoutTotal,
    jobsCompletedTotal,
    jobsFailedTotal,
    jobsDurationSeconds,
  };
}
