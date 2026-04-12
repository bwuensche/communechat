# Plan: F059 - Prometheus Metrics

**Author**: Lead + Architect Agent | **Created**: 2026-04-12 | **Status**: Completed

## Overview

Add Prometheus metrics endpoints to both gateways (main + admin) using `prom-client` directly. Collects HTTP request metrics (auto via middleware), WebSocket metrics (gauges from existing `getStats()`), app-level pub/sub event counters, and a build info gauge. VPN-restricted via Traefik's existing `admin-whitelist` middleware.

## Prerequisites

Before implementing, complete these steps:

- [x] Read feature spec: [docs/features/f059-prometheus-metrics.md](../features/f059-prometheus-metrics.md)
- [x] Read relevant architecture: gateway index.ts, connection-manager.ts, pubsub.ts
- [x] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues — no blocking learnings
- [x] Verify dependencies are complete: None required

## Approach

### Option A: prom-client directly with Hono timing middleware (Recommended)

**Description**: Use `prom-client` Registry directly. Create a simple Hono middleware for HTTP timing, a `/metrics` endpoint that calls `registry.metrics()`, and manual instrumentation in pubsub.ts and connection-manager.ts.

**Pros**:

- Does not pollute the chained `AppType` (RPC type safety preserved)
- No extra dependency beyond `prom-client`
- Full control over metric names, labels, and registration
- Proven Bun compatibility when `collectDefaultMetrics` is disabled

**Cons**:

- ~50 lines of custom middleware instead of a library one-liner

**Effort**: M

### Option B: @hono/prometheus middleware

**Description**: Use the official `@hono/prometheus` Hono middleware wrapper.

**Pros**:

- Less boilerplate for HTTP metrics

**Cons**:

- Wraps routes, polluting the `typeof app` chain — would break `AppType` export used by frontend's typed RPC client
- Still needs manual instrumentation for WS, pub/sub, build info

**Why not chosen**: Breaks the typed RPC contract that powers the frontend API client.

## Implementation Steps

### Phase 1: Shared Metrics Module (Lead)

1. [ ] Install `prom-client` in `packages/gateway-shared`
   - **Files**: `packages/gateway-shared/package.json`
   - **Details**: `pnpm add prom-client -F @commune/gateway-shared`

2. [ ] Create metrics factory module
   - **Files**: `packages/gateway-shared/src/metrics.ts`
   - **Details**: Factory function `createMetrics()` that returns:
     - `registry` — fresh `prom-client` Registry (not the global default)
     - `httpTimingMiddleware` — Hono middleware: starts timer, awaits `next()`, records duration + status to histogram. Skips `/metrics` and `/health*` paths.
     - `metricsRoutes` — Hono router with `GET /metrics` (markPublic) returning `registry.metrics()`
     - `pubsubEventsTotal` — Counter with `type` label
     - `wsMessagesTotal` — Counter with `type` label
     - `wsConnectionsActive` — Gauge with `collect` callback (reads from provided `getWsStats()`)
     - `wsServersActive` — Gauge with `collect` callback
     - `buildInfo` — Gauge set to 1 with `version` and `git_commit` labels
   - **Key decisions**:
     - Each gateway creates its own metrics instance (own Registry) — no shared singleton
     - `collectDefaultMetrics` is NOT called (Bun incompatibility)
     - HTTP histogram uses `method`, `route`, `status_code` labels
     - Route label should use the matched route pattern (e.g., `/api/v1/servers/:serverId`) not the actual path, to keep cardinality bounded

3. [ ] Export from barrel
   - **Files**: `packages/gateway-shared/src/index.ts`
   - **Details**: Add `export { createMetrics } from "./metrics"`

### Phase 2: Main Gateway Integration (Lead)

4. [ ] Wire metrics into gateway
   - **Files**: `apps/gateway/src/index.ts`
   - **Details**:
     - Import `createMetrics` from `@commune/gateway-shared`
     - Import `getStats` from `./ws/connection-manager`
     - Call `createMetrics({ prefix: "commune", buildInfo: { version, gitCommit }, getWsStats: getStats })`
     - Insert `httpTimingMiddleware` as second `.use()` (after `withRequestCache`, before `honoLogger`)
     - Mount `metricsRoutes` alongside `healthRoutes`: `.route("", metricsRoutes)`
     - Export `pubsubEventsTotal` and `wsMessagesTotal` for use by pubsub.ts and WS handler

5. [ ] Instrument pub/sub events
   - **Files**: `apps/gateway/src/platform/pubsub.ts`
   - **Details**:
     - In the `subscriberClient.on("message")` handler (line ~652), after parsing the event, increment `pubsubEventsTotal.inc({ type: event.type })`
     - Import the counter from `../index.ts` or accept it as a parameter to avoid circular deps
     - **Circular dep strategy**: Use a `setPubsubCounter()` setter function in pubsub.ts, called from index.ts after metrics are created

6. [ ] Instrument WebSocket messages
   - **Files**: `apps/gateway/src/ws/websocket-handler.ts`
   - **Details**:
     - In the `message` handler, after dispatching, increment `wsMessagesTotal.inc({ type: parsedType })`
     - Import pattern: same setter approach as pubsub to avoid circular deps

### Phase 3: Admin Gateway Integration (Lead)

7. [ ] Wire metrics into admin gateway
   - **Files**: `apps/admin-gateway/src/index.ts`
   - **Details**:
     - Same pattern as main gateway but simpler (no WS, no pub/sub)
     - `createMetrics({ prefix: "commune_admin", buildInfo: { version, gitCommit } })`
     - Insert middleware, mount route
     - Admin gateway has no WebSocket or pub/sub — only HTTP metrics + build info

### Phase 4: Infrastructure (Lead)

8. [ ] Add Traefik routing for /metrics with VPN restriction
   - **Files**: `infrastructure/docker/docker-compose.prod.yml`
   - **Details**:
     - Add new Traefik router `gateway-metrics` for main gateway:
       ```
       rule=Host(`api.${DOMAIN}`) && Path(`/metrics`)
       middlewares=admin-whitelist@file
       priority=200
       ```
     - Add new Traefik router `admin-gateway-metrics` for admin gateway:
       ```
       rule=Host(`admin.${DOMAIN}`) && Path(`/metrics`)
       middlewares=admin-whitelist@file
       priority=200
       ```
     - Priority 200 ensures metric routes match before the general API routers (priority 100)

### Phase 5: Wiring & Version Info (Lead)

9. [ ] Add build info to gateway startup
   - **Files**: `apps/gateway/src/index.ts`, `apps/admin-gateway/src/index.ts`
   - **Details**:
     - Read version from `package.json` (import or require)
     - Read git commit from `GIT_COMMIT` env var (set in Dockerfile) or `"dev"`
     - Pass to `createMetrics()` buildInfo option

## Test Strategy (TDD)

Tests are written as the first implementation artifact — before feature code.

### Test Scaffold Files

| File                                                    | Category              | Owner |
| ------------------------------------------------------- | --------------------- | ----- |
| `packages/gateway-shared/src/__tests__/metrics.test.ts` | Functional            | Lead  |
| `apps/gateway/src/__integration__/metrics.test.ts`      | Integration, Security | Lead  |

### Test Categories Applied

- [x] **Functional**: Metrics module creates registry, middleware times requests, /metrics returns text format
- [x] **Integration**: Gateway /metrics endpoint returns valid Prometheus output, counter increments on API calls
- [x] **Security**: /metrics is accessible without auth (public), does not leak secrets
- [ ] **Performance**: N/A — middleware overhead is trivially small (histogram observe is O(1))

### Key Test Cases

**Functional**:

- [ ] `createMetrics()` returns registry, middleware, routes, and counters
- [ ] HTTP timing middleware records request duration to histogram
- [ ] HTTP timing middleware skips /metrics and /health paths
- [ ] `/metrics` endpoint returns 200 with `text/plain` content type
- [ ] `/metrics` output contains expected metric names
- [ ] Build info gauge includes version and git_commit labels
- [ ] WS connections gauge reads from getWsStats callback
- [ ] Pub/sub counter increments with event type label

**Integration**:

- [ ] Main gateway `/metrics` returns valid Prometheus exposition format
- [ ] Sending an API request increments `commune_http_requests_total`
- [ ] `/metrics` does not require authentication (no 401)

**Security**:

- [ ] `/metrics` response contains only metric data, no secrets or internal state

### Agent Test Rules

- Agents receive their test file paths and must make pre-written tests pass
- Agents MAY add new tests for discovered edge cases
- Agents must NOT delete, comment out, or `.skip` any pre-written test

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [ ] `docs/features/f059-prometheus-metrics.md` - Update status to Done, add implementation notes
- [ ] `docs/architecture/components/backend.md` - Add /metrics endpoint docs
- [ ] `BACKLOG.md` - Mark feature complete, check acceptance criteria
- [ ] `WHATS_NEW.md` - Add entry

## Risks & Mitigations

| Risk                                 | Impact | Likelihood | Mitigation                                                                              |
| ------------------------------------ | ------ | ---------- | --------------------------------------------------------------------------------------- |
| prom-client breaks on Bun            | H      | L          | Disable collectDefaultMetrics, use only custom metrics. Smoke test in CI.               |
| High-cardinality route labels        | M      | M          | Use matched route pattern (`:serverId`) not actual path. Exclude dynamic path segments. |
| Circular dependency (pubsub ↔ index) | M      | M          | Use setter function pattern: pubsub exports `setPubsubCounter()`, called from index.ts  |
| Metrics middleware affects AppType   | H      | L          | Middleware only calls next() and records timing — does not change response type         |

## Review Checklist

Before starting implementation, verify:

- [x] Approach aligns with feature spec acceptance criteria
- [x] All dependencies are identified and complete
- [x] Test strategy covers acceptance criteria
- [x] Documentation update list is complete
- [x] No conflicts with existing ADRs
- [x] Design system rules followed (N/A — no frontend)

---

## Execution Log

### Session 1 - 2026-04-12

**Completed**:

- Feature spec created and approved
- Architecture review completed (key decision: use prom-client directly, skip @hono/prometheus)
- Implementation plan created and approved
- Test scaffold written (12 unit tests + 5 integration tests)
- Shared metrics module implemented (packages/gateway-shared/src/metrics.ts)
- Main gateway wired: HTTP middleware, /metrics route, pubsub + WS instrumentation
- Admin gateway wired: HTTP middleware, /metrics route
- Traefik VPN routing added for /metrics on both gateways
- Auth gate updated to skip /metrics path
- All tests pass, lint clean
