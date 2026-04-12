// Prometheus metrics factory for Commune gateways (F059)
//
// Each gateway creates its own metrics instance via createMetrics().
// Uses prom-client directly (not @hono/prometheus) to avoid polluting
// the chained AppType used by the frontend's typed RPC client.

import { Registry, Counter, Histogram, Gauge } from "prom-client";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { markPublic } from "./auth-gate";

// Paths excluded from HTTP timing (would cause recursion or noise)
const EXCLUDED_PATHS = new Set([
  "/metrics",
  "/health",
  "/health/live",
  "/health/ready",
]);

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
}

export function createMetrics(opts: MetricsOptions): MetricsInstance {
  const prefix = opts.prefix || "commune";
  const registry = new Registry();

  // --- HTTP metrics (auto via middleware) ---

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

  // --- WebSocket metrics ---

  new Gauge({
    name: `${prefix}_ws_connections_active`,
    help: "Active WebSocket connections",
    registers: [registry],
    collect() {
      if (opts.getWsStats) {
        this.set(opts.getWsStats().totalConnections);
      } else {
        this.set(0);
      }
    },
  });

  new Gauge({
    name: `${prefix}_ws_servers_active`,
    help: "Number of servers with active WebSocket subscribers",
    registers: [registry],
    collect() {
      if (opts.getWsStats) {
        this.set(opts.getWsStats().serverCount);
      } else {
        this.set(0);
      }
    },
  });

  const wsMessagesTotal = new Counter({
    name: `${prefix}_ws_messages_total`,
    help: "Total WebSocket messages received",
    labelNames: ["type"],
    registers: [registry],
  });

  // --- Pub/sub metrics ---

  const pubsubEventsTotal = new Counter({
    name: `${prefix}_pubsub_events_total`,
    help: "Total pub/sub events by type",
    labelNames: ["type"],
    registers: [registry],
  });

  // --- Build info ---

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

  // --- HTTP timing middleware ---

  const httpTimingMiddleware: MiddlewareHandler = async (c, next) => {
    if (shouldSkipPath(c.req.path)) {
      await next();
      return;
    }

    const start = performance.now();
    await next();
    const duration = (performance.now() - start) / 1000; // Convert to seconds

    // Use the matched route pattern for bounded cardinality
    const route = c.req.routePath || c.req.path;
    const method = c.req.method;
    const statusCode = String(c.res.status);

    httpDuration.observe({ method, route, status_code: statusCode }, duration);
    httpTotal.inc({ method, route, status_code: statusCode });
  };

  // --- /metrics route ---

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
  };
}
