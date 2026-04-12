# Feature: Prometheus Metrics

**ID**: F059 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Expose Prometheus-compatible `/metrics` endpoints on both the main gateway and admin gateway, collecting HTTP request metrics (duration, count by route/method/status), WebSocket connection and message metrics, application-level pub/sub event counters (by event type), and a build info gauge. Database metrics are handled at the infrastructure level via `postgres_exporter`, and raw Redis metrics via `redis_exporter` (neither in this feature). The endpoints are accessible only from the VPN via Traefik's existing `admin-whitelist` IP allowlist middleware.

## Why

The platform has zero observability today (flagged in the 2026-03-16 architecture review). Production runs Prometheus + Grafana + Loki + Alertmanager, but there are no application-level metrics to scrape. This blocks basic operational capabilities: alerting on latency spikes, monitoring WebSocket connection counts, tracking message throughput, and detecting Redis pub/sub lag.

## Acceptance Criteria

- [ ] `GET /metrics` on main gateway (port 3000) returns Prometheus text exposition format
- [ ] `GET /metrics` on admin gateway (port 3005) returns Prometheus text exposition format
- [ ] HTTP metrics collected: `commune_http_request_duration_seconds` (histogram), `commune_http_requests_total` (counter) — labeled by method, route, status
- [ ] WebSocket metrics collected: `commune_ws_connections_active` (gauge), `commune_ws_messages_total` (counter by event type)
- [ ] Pub/sub event counter: `commune_pubsub_events_total` (counter labeled by event type — e.g., `message:new`, `typing:update`)
- [ ] Build info gauge: `commune_build_info` with `version` and `git_commit` labels
- [ ] `/metrics` endpoints bypass auth gate (marked public) and CSRF
- [ ] Traefik config restricts `/metrics` to VPN subnet via `admin-whitelist` middleware
- [ ] `collectDefaultMetrics` is disabled or handled safely (Bun compatibility)
- [ ] Both gateways share a common metrics utility module
- [ ] Existing tests continue to pass — no regressions from instrumentation

## Technical Approach

### Library Choice

**`prom-client`** (standard Node.js Prometheus client) used directly — **not** `@hono/prometheus`.

The `@hono/prometheus` middleware wraps routes and would pollute the chained type used for `AppType` (the RPC contract that powers the frontend's type-safe API client). Instead, a simple Hono timing middleware + raw `prom-client` achieves the same HTTP instrumentation without type chain risks.

**Bun caveat**: `collectDefaultMetrics()` uses Node-specific APIs (`monitorEventLoopDelay`) that Bun doesn't implement. Must be disabled — only register custom metrics.

**DB metrics**: Handled at the infrastructure level via `postgres_exporter` (scrapes `pg_stat_*` views). Not instrumented in the application — keeps app code simpler and provides richer server-side metrics (connections, locks, cache hit ratios, replication).

### Components Affected

| Component                                             | Change    | Details                                                                        |
| ----------------------------------------------------- | --------- | ------------------------------------------------------------------------------ |
| packages/gateway-shared                               | New       | Shared metrics module: registry, custom metric definitions, middleware factory |
| apps/gateway/src/index.ts                             | Modify    | Add metrics middleware + `/metrics` route                                      |
| apps/gateway/src/ws/websocket-handler.ts              | Modify    | Instrument WS open/close/message with counters/gauges                          |
| apps/gateway/src/ws/connection-manager.ts             | Modify    | Export metrics for active connections gauge                                    |
| apps/admin-gateway/src/index.ts                       | Modify    | Add metrics middleware + `/metrics` route                                      |
| infrastructure/docker/docker-compose.prod.yml         | Modify    | Add Traefik labels for `/metrics` routing with VPN whitelist                   |
| infrastructure/docker/traefik/dynamic/middlewares.yml | No change | Existing `admin-whitelist` middleware reused                                   |

### Interface Contract

```typescript
// packages/gateway-shared/src/metrics.ts

import { Registry, Counter, Histogram, Gauge } from "prom-client";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";

/** Factory: each gateway gets its own registry + metrics */
export function createMetrics(opts: {
  prefix?: string; // default: "commune"
  buildInfo?: { version: string; gitCommit: string };
  getWsStats?: () => {
    totalConnections: number;
    serverCount: number;
    channelCount: number;
  };
}): {
  registry: Registry;
  httpTimingMiddleware: MiddlewareHandler; // Insert early in .use() chain
  metricsRoutes: Hono; // Mount at "" (GET /metrics, markPublic)
  pubsubEventsTotal: Counter; // Increment in pubsub.ts
  wsMessagesTotal: Counter; // Increment in WS handler
};
```

### Data Changes

None. No schema changes or migrations needed.

## Test Cases

### Functional

| Scenario                      | Given                | When         | Then                                                     |
| ----------------------------- | -------------------- | ------------ | -------------------------------------------------------- |
| Metrics endpoint responds     | Gateway running      | GET /metrics | 200 with text/plain; Prometheus format                   |
| HTTP metrics recorded         | Send any API request | GET /metrics | `commune_http_request_duration_seconds` bucket populated |
| WS gauge reflects connections | 1 WS connected       | GET /metrics | `commune_ws_connections_active` = 1                      |
| WS gauge decrements on close  | WS disconnects       | GET /metrics | `commune_ws_connections_active` = 0                      |
| No auth required              | No cookies/tokens    | GET /metrics | 200 (not 401)                                            |

### Integration

| Scenario                | Services Involved     | Assertion                                    |
| ----------------------- | --------------------- | -------------------------------------------- |
| Main gateway /metrics   | gateway               | Returns valid Prometheus exposition format   |
| Admin gateway /metrics  | admin-gateway         | Returns valid Prometheus exposition format   |
| HTTP counter increments | gateway + API request | `commune_http_requests_total` increases by 1 |

### Security

| Scenario                           | Attack Vector           | Expected Response                              |
| ---------------------------------- | ----------------------- | ---------------------------------------------- |
| Public access blocked in prod      | Request from non-VPN IP | 403 (Traefik middleware rejects)               |
| /metrics does not leak app secrets | GET /metrics            | Response contains only metric names and values |

### Performance

| Scenario               | Structural Assertion                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| Metrics overhead       | Middleware adds < 1ms latency to requests (histogram observation is O(1)) |
| Registry serialization | /metrics response time < 100ms with 10k+ observations                     |

## Dependencies

- **Requires**: None
- **Blocks**: Future alerting rules, Grafana dashboards, SLO monitoring

## Resolved Questions

- **Build info gauge**: Yes — include `commune_build_info` with `version` and `git_commit` labels
- **DB metrics**: Dropped from app scope — handled at infra level via `postgres_exporter` (richer server-side metrics, no Drizzle wrapper needed)
- **Redis metrics**: Raw Redis metrics (connections, memory, command rates) dropped — handled by `redis_exporter` at infra level. App keeps only `commune_pubsub_events_total` counter labeled by event type (semantic data redis_exporter can't see)
