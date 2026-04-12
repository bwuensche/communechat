// Prometheus metrics factory for Commune gateways.
//
// Each gateway creates its own metrics instance via createMetrics().
// Uses prom-client directly (not @hono/prometheus) to avoid polluting
// the chained AppType used by the frontend's typed RPC client.

import { Registry, Counter, Histogram, Gauge } from "prom-client";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { markPublic } from "./auth-gate";

/** Structural type for an injectable counter (used by pubsub.ts, websocket-handler.ts) */
export type MetricsCounter = { inc(labels: { type: string }): void };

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
  };
}
