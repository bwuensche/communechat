# Concept: Observability

## Overview

Commune has four observability signals: structured logs, Prometheus metrics, audit logs, and admin UI data. This guide helps decide which signal to use for any given observation need, and how to add new metrics correctly.

## The Four Signals

| Signal            | Library/Tool    | Storage            | Query Via                  | Audience                  |
| ----------------- | --------------- | ------------------ | -------------------------- | ------------------------- |
| Structured log    | LogTape         | JSON Lines → Loki  | Grafana log explorer       | Developers, on-call       |
| Prometheus metric | prom-client     | Prometheus TSDB    | Grafana dashboards, alerts | Developers, on-call       |
| Audit log         | audit-service   | PostgreSQL (JSONB) | Admin UI Activity page     | Server admins, compliance |
| Admin UI data     | React admin app | API → PostgreSQL   | Admin dashboard pages      | Platform admins           |

## Decision Framework

When you need to observe something, ask these questions in order:

1. **Is it an administrative action performed by a person that needs accountability?**
   → **Audit log** ([ADR-007](../adr/007-audit-logging.md)). Actor, target, timestamp, before/after snapshot.

2. **Is it a number you want to aggregate, alert on, or see trends over time?**
   → **Prometheus metric**. Rates, percentiles, gauges, thresholds.

3. **Is it a discrete event useful for debugging or tracing a specific request?**
   → **Structured log** ([logging.md](logging.md)). Context-rich, per-event, searchable by arbitrary fields.

4. **Is it operational data that non-technical admins need to see in a UI?**
   → **Admin UI** data (DB-backed queries surfaced on dashboard pages).

### Decision Table

| Scenario                               | Signal                 | Why                                                            |
| -------------------------------------- | ---------------------- | -------------------------------------------------------------- |
| Admin bans a user                      | Audit log              | Needs actor, target, timestamp for accountability              |
| HTTP request latency                   | Metric (histogram)     | Needs percentiles and aggregation across thousands of reqs     |
| User failed to log in (bad password)   | Structured log         | Individual event with context, not aggregatable                |
| WebSocket connection count             | Metric (gauge)         | Current value, alerting threshold, trend over time             |
| "How many users registered this week?" | Admin UI query (DB)    | Business metric, shown in dashboard, not real-time operational |
| Redis pub/sub event processed          | Metric (counter)       | Need rate (events/sec) for capacity planning                   |
| Background job failed                  | Structured log (error) | Stack trace and context needed for diagnosis                   |
| Admin changed server name              | Audit log              | Before/after snapshot, actor accountability                    |
| Rate limit triggered for IP            | Both: log + metric     | Log the specific event; metric tracks rate across all IPs      |
| Service startup completed              | Structured log (info)  | One-time event, no aggregation value                           |
| Message throughput per second          | Metric (counter)       | High-frequency, need `rate()` in Grafana for capacity alerts   |
| Slow database query (>1s)              | Structured log (warn)  | Individual event with query details for investigation          |

## When to Add a Metric vs Rely on Logs

### Add a Prometheus metric when

- You need to **alert** on a threshold (error rate > 5%, latency p99 > 2s)
- You need **aggregated trends** over time (rate, percentile, sum)
- You need a **real-time gauge** of current state (queue depth, active connections)
- The data is **high-frequency** (every request, every event) — logs would be too noisy for aggregation
- You need to answer "how many per second?" or "what is the p99 latency?"

### Rely on structured logs when

- You need the **full context** of a single event (stack trace, request body, user details)
- The event is **low-frequency** (startup, shutdown, configuration change)
- You need to **search/filter** by arbitrary fields (userId, serverId, errorCode)
- You need to **trace a request** across the system (via requestId correlation)
- The data has **unbounded cardinality** (per-user, per-server, per-message)

### Use both when

- **Rate limit violations**: metric `commune_rate_limit_hits_total{type}` for alerting + HTTP 429/request context for investigation until dedicated rejection logs exist
- **Error spikes**: metric counter by status code for alerting + log with error details for debugging
- **Slow requests**: histogram captures latency distribution + log requests exceeding threshold (e.g., >5s) with full context

## Metric Naming Conventions

### Prefix Rules

| Gateway/Service | Prefix                                        |
| --------------- | --------------------------------------------- |
| Main gateway    | `commune_`                                    |
| Admin gateway   | `commune_admin_`                              |
| New service     | `commune_{service}_` (e.g., `commune_media_`) |

### Naming Template

```
{prefix}_{subsystem}_{what}_{unit}
```

Examples:

- `commune_http_request_duration_seconds` — subsystem=http, what=request_duration, unit=seconds
- `commune_ws_connections_active` — subsystem=ws, what=connections, descriptor=active
- `commune_pubsub_events_total` — subsystem=pubsub, what=events, unit=total

### Rules

1. **snake_case**: `commune_ws_connections_active`, not `commune-ws-connections-active`
2. **Include unit as suffix**: `_seconds`, `_bytes`, `_total`
   - Counters end in `_total`: `commune_http_requests_total`
   - Duration histograms use `_seconds`: `commune_http_request_duration_seconds`
   - Gauges describe current state: `commune_ws_connections_active`
3. **Name describes what is measured, not how**:
   - Good: `commune_ws_messages_total` (what: messages)
   - Bad: `commune_ws_message_counter` (how: counter type)
4. **Choose the right metric type**:
   - **Counter**: monotonically increasing (requests, errors, events)
   - **Gauge**: value that goes up and down (connections, queue depth)
   - **Histogram**: distribution of values (latency, response sizes)

## Label Cardinality Rules

Each unique label combination creates a new time series. Unbounded labels cause memory explosion, slow queries, and disk exhaustion in Prometheus.

### Rule: Every label MUST have bounded cardinality

**Acceptable labels** (bounded, known set):

- `method`: GET, POST, PUT, DELETE, PATCH (~5 values)
- `status_code`: 200, 201, 400, 401, 403, 404, 500 (~10–15 values)
- `route`: matched route pattern like `/api/v1/servers/:id` (~50–100 routes)
- `type`: event type enum like `message:new`, `typing:update` (~20–40 event types)

**NEVER use as labels**:

- User IDs, server IDs, channel IDs (millions of values)
- Request IDs or correlation IDs (unique per request)
- Free-form strings (error messages, user input)
- IP addresses

### How Commune handles this today

```typescript
// packages/gateway-shared/src/metrics.ts, lines 127-129
// Uses matched route PATTERN (bounded) not the actual URL path (unbounded)
const route = c.req.routePath || "unmatched";
// /api/v1/servers/abc-123 → /api/v1/servers/:id  (bounded)
// Unknown paths from scanners → "unmatched"        (bounded)
```

If you need per-user or per-server data, use structured logs (query in Loki with LogQL), NOT metric labels.

## Anti-Patterns

### 1. Logging what should be a metric

```typescript
// BAD: logging every request to compute rates from logs
log.info("Request completed", { method, path, duration });
// Then writing LogQL rate() queries — slow, expensive, imprecise

// GOOD: The HTTP histogram + counter middleware already handles this.
// Log only interesting individual events (errors, slow requests).
```

### 2. Metric with unbounded labels

```typescript
// BAD: userId as a label
requestCounter.inc({ userId: ctx.userId, method: "GET" });

// GOOD: userId in structured log, bounded labels in metric
requestCounter.inc({ method: "GET", route: ctx.routePath });
log.debug("Request completed", { userId: ctx.userId, duration });
```

### 3. Audit logs for non-admin actions

```typescript
// BAD: audit entries for regular user actions
await createAuditLog({ action: "MESSAGE_SENT", ... }); // Not an admin action!

// GOOD: Audit logs are for administrative actions only (ADR-007).
log.debug("Message sent", { channelId, userId, messageId });
```

### 4. Error details as metric labels

```typescript
// BAD: error message as label — unbounded cardinality
errorCounter.inc({ error: err.message });

// GOOD: count by error category, log the details
errorCounter.inc({ type: "database_error" }); // Bounded enum
log.error("Database query failed", { error, query, table });
```

### 5. Standalone registries

```typescript
// BAD: creating your own registry — not exposed on /metrics
import { Registry, Counter } from "prom-client";
const myRegistry = new Registry();

// GOOD: Add to the shared createMetrics() factory in
// packages/gateway-shared/src/metrics.ts, or use the
// MetricsCounter injection pattern for module-level counters.
```

## Implementation Patterns

### Adding a metric to the shared factory

Define new metrics inside `createMetrics()` in `packages/gateway-shared/src/metrics.ts`:

1. Create the metric with `registers: [registry]` (not the global default)
2. Follow the naming template: `${prefix}_{subsystem}_{what}_{unit}`
3. Add a `help` string describing what it measures
4. Return it in the `MetricsInstance` interface if application code needs to increment it
5. Update the reference table below

### Counter injection for module-level metrics

To avoid circular dependencies, the codebase uses a setter injection pattern:

```typescript
// In the module that needs to count (e.g., pubsub.ts)
import type { MetricsCounter } from "@commune/gateway-shared";

let counter: MetricsCounter | null = null;
export function setPubsubMetricsCounter(c: MetricsCounter) {
  counter = c;
}

// Later, in the event handler:
counter?.inc({ type: event.type });
```

```typescript
// In index.ts, after createMetrics():
setPubsubMetricsCounter(pubsubEventsTotal);
```

This keeps metrics optional (graceful no-op when null) and avoids import cycles.

### Instrumenting a new module (example: file uploads)

If you were adding upload metrics, you would:

1. **Define** in `packages/gateway-shared/src/metrics.ts`:
   - `commune_file_uploads_total` (Counter, labels: `type` for image/video/document)
   - `commune_file_upload_size_bytes` (Histogram, no labels, bucket sizes for file sizes)
2. **Export** both from `MetricsInstance`
3. **Inject** via setter in the upload module (`apps/gateway/src/modules/channels/`)
4. **Wire up** in `apps/gateway/src/index.ts` after `createMetrics()`

## Infrastructure Context

- **Prometheus** scrapes `/metrics` on both gateways (main :3000, admin :3005)
- **Grafana** dashboards query Prometheus (metrics) and Loki (logs)
- **Loki** receives JSON Lines from gateway containers via stdout
- **Alertmanager** receives alerts from Prometheus alerting rules
- `/metrics` endpoints bypass auth but are VPN-restricted via Traefik `admin-whitelist` middleware
- **Database metrics**: handled by `postgres_exporter` at infra level (not application code)
- **Redis metrics**: handled by `redis_exporter` at infra level (not application code)
- Application-level Redis metric: only `commune_pubsub_events_total` (semantic event types that redis_exporter can't see)

## Existing Metrics Reference

### HTTP & Infrastructure

| Metric                                  | Type      | Labels                     | Source                 |
| --------------------------------------- | --------- | -------------------------- | ---------------------- |
| `commune_http_request_duration_seconds` | Histogram | method, route, status_code | HTTP timing middleware |
| `commune_http_requests_total`           | Counter   | method, route, status_code | HTTP timing middleware |
| `commune_ws_connections_active`         | Gauge     | —                          | WS connection manager  |
| `commune_ws_servers_active`             | Gauge     | —                          | WS connection manager  |
| `commune_ws_channels_active`            | Gauge     | —                          | WS connection manager  |
| `commune_ws_messages_total`             | Counter   | type                       | WS message handler     |
| `commune_pubsub_events_total`           | Counter   | type                       | Redis pub/sub handler  |
| `commune_build_info`                    | Gauge     | version, git_commit        | Startup                |

### Application Metrics

| Metric                                         | Type      | Labels              | Source                                 | Label values                                                                                                                                                                                                                            |
| ---------------------------------------------- | --------- | ------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commune_messages_total`                       | Counter   | type                | Message service                        | created, updated, deleted                                                                                                                                                                                                               |
| `commune_files_uploaded_total`                 | Counter   | type                | File service                           | image, video, audio, document                                                                                                                                                                                                           |
| `commune_files_upload_size_bytes`              | Histogram | type                | File service                           | image, video, audio, document                                                                                                                                                                                                           |
| `commune_search_queries_total`                 | Counter   | type                | Search service                         | text, hybrid, vector                                                                                                                                                                                                                    |
| `commune_search_duration_seconds`              | Histogram | type                | Search service                         | text, hybrid, vector                                                                                                                                                                                                                    |
| `commune_dm_messages_total`                    | Counter   | type                | DM service                             | message                                                                                                                                                                                                                                 |
| `commune_presence_updates_total`               | Counter   | type                | Presence service                       | online, offline, idle, dnd                                                                                                                                                                                                              |
| `commune_agent_memory_ops_total`               | Counter   | type                | Agent memory service                   | list, get, set, delete                                                                                                                                                                                                                  |
| `commune_artifact_save_total`                  | Counter   | type                | Artifact service                       | content, metadata, noop, prune, restore, version_conflict, upload_success, upload_rejected_unsupported, upload_rejected_too_large (F064 reuses this counter for upload outcomes — no separate series)                                   |
| `commune_artifact_lock_events_total`           | Counter   | type                | Artifact lock Redis                    | acquired, refreshed, released, conflict, heartbeat_extended, heartbeat_dropped                                                                                                                                                          |
| `commune_artifact_content_bytes`               | Histogram | type, artifact_type | Artifact service                       | type ∈ {create, save, restore}; artifact_type ∈ {markdown, json, text, html, image}. F063 hardening (ARCH-012) — content byte size on every save that writes content. Buckets 256 B → 5 MB. Bounded to 15 series. Observed post-commit. |
| `commune_artifact_lock_duration_seconds`       | Histogram | type                | Artifact lock Redis                    | type ∈ {released}. F063 hardening (L-001) — wall-clock hold duration computed from the Lua-returned acquiredAt. Buckets 1 s → 15 min.                                                                                                   |
| `commune_whiteboard_ops_total`                 | Counter   | direction           | Whiteboard handlers / realtime-service | direction ∈ {in, out, applied}. F066 — Yjs op flow: `in` = client→gateway, `out` = gateway→fan-out, `applied` = local Y.Doc apply (incl. pubsub-loopback).                                                                              |
| `commune_whiteboard_op_bytes`                  | Histogram | direction           | Whiteboard handlers / realtime-service | F066 — decoded Yjs op size in bytes. Buckets 128 B → 64 KB (the per-op decoded cap). Same `direction` label set as the ops counter.                                                                                                     |
| `commune_whiteboard_active_docs`               | Gauge     | —                   | Realtime-service                       | F066 — number of in-memory Y.Doc replicas on this gateway. Capped at 200 (`MAX_ACTIVE_DOCS`); GC drops inactive (no-subscriber) replicas after 5 min.                                                                                   |
| `commune_whiteboard_snapshot_total`            | Counter   | type                | Realtime-service                       | F066 — snapshots persisted to `artifact_versions`. type ∈ {idle, explicit, recovery} (idle = 60s coordinator timer, explicit = "Save snapshot" button, recovery = first cold load that re-seeded Redis from Postgres).                  |
| `commune_whiteboard_snapshot_duration_seconds` | Histogram | type                | Realtime-service                       | F066 — wall-clock duration of a snapshot persistence (encode + tx commit). Buckets 5 ms → 5 s. Same `type` label set as the counter.                                                                                                    |
| `commune_whiteboard_coordinator_events_total`  | Counter   | type                | Realtime-service                       | F066 — coordinator lifecycle. type ∈ {elected, lost, refreshed}. Lost spikes signal Redis instability or a slow refresher; sustained lost > elected means leases are constantly being grabbed by peers.                                 |

### Security Metrics

| Metric                              | Type    | Labels | Source                | Label values                                                                                      |
| ----------------------------------- | ------- | ------ | --------------------- | ------------------------------------------------------------------------------------------------- |
| `commune_auth_login_failures_total` | Counter | type   | Auth service          | USER_NOT_FOUND, INVALID_PASSWORD, ACCOUNT_SUSPENDED, EMAIL_NOT_VERIFIED, PASSWORD_RESET_REQUIRED  |
| `commune_rate_limit_hits_total`     | Counter | type   | Rate limit middleware | login, register, resendVerification, and other bounded action keys from `checkRateLimitGeneric()` |

### Background Job Metrics

| Metric                          | Type      | Labels | Source     | Label values                                                                           |
| ------------------------------- | --------- | ------ | ---------- | -------------------------------------------------------------------------------------- |
| `commune_jobs_completed_total`  | Counter   | type   | Job runner | cleanup_deleted_servers, cleanup_orphaned_files, idle_detection, permission_projection |
| `commune_jobs_failed_total`     | Counter   | type   | Job runner | (same as above)                                                                        |
| `commune_jobs_duration_seconds` | Histogram | type   | Job runner | (same as above)                                                                        |

Admin gateway exposes the same HTTP metrics and build info with `commune_admin_` prefix (no WS/pubsub/application metrics).

## Important Logs to Monitor

These structured log entries (queryable in Grafana via Loki) are critical for production monitoring:

| Log message                                             | Level       | Module                                 | When to investigate                                                                                                                       |
| ------------------------------------------------------- | ----------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `"Login failed"`                                        | warn        | commune.gateway.auth                   | Spike indicates brute-force attempt                                                                                                       |
| `"Password changed"`                                    | info        | commune.gateway.auth                   | Unexpected volume may indicate compromise                                                                                                 |
| `"API token created"` / `"API token revoked"`           | info        | commune.gateway.tokens                 | Track token lifecycle, spike in creation = potential leak                                                                                 |
| `"Failed to fetch avatar from S3"`                      | error       | commune.gateway.avatars                | S3 connectivity or permissions issue                                                                                                      |
| `"Failed to parse presence activity data"`              | error       | commune.gateway.presence               | Redis data corruption                                                                                                                     |
| `"Failed to parse typing entry in {func}"`              | warn        | commune.gateway.ws.typing              | Redis data corruption                                                                                                                     |
| `"Password verification failed"`                        | error       | commune.admin-gateway.auth             | Admin auth infrastructure issue                                                                                                           |
| `"Embedding dimension mismatch"`                        | error       | commune.gateway.embeddings             | Embedding model output doesn't match DB schema (EMBEDDING_DIMENSIONS)                                                                     |
| `"saveNonce dedup race caught at insert time"`          | info        | commune.gateway.agents                 | Concurrent retry of a saveNonce — expected under retries, alert if rate climbs (F063)                                                     |
| `"Failed to acquire artifact lock"`                     | error       | commune.gateway.agents.artifact-lock   | Redis Lua CAS error on lock acquire — Redis blip or key corruption (F063)                                                                 |
| `"Failed to acquire artifact lock"`                     | error       | commune.gateway                        | Route-level exception on lock acquire (e.g. artifact not found, unexpected throw) — includes artifactId + userId (F063)                   |
| `"Failed to release artifact lock"`                     | error       | commune.gateway.agents.artifact-lock   | Redis Lua CAS error on lock release — Redis blip or key corruption (F063)                                                                 |
| `"Failed to release artifact lock"`                     | error       | commune.gateway                        | Route-level exception on lock release — includes artifactId + userId (F063)                                                               |
| `"Artifact heartbeat failed"`                           | warn        | commune.gateway.ws                     | Redis blip while extending lock TTL — non-fatal, but lock may expire earlier than expected (F063)                                         |
| `"Failed to seed v1 artifact version"`                  | error       | commune.gateway.agents                 | createArtifact seeded artifacts row but v1 version insert failed — history panel will be empty for this artifact (F063, ARCH-011)         |
| `"Failed to prune older artifact versions"`             | error       | commune.gateway.agents                 | Retention prune query failed — storage may exceed `artifactRetentionCap` for this artifact (F063)                                         |
| `"Artifact upload rate limited"`                        | warn        | commune.gateway                        | Spike = upload hammering; query by userId in Loki to identify the caller (F064)                                                           |
| `"Artifact upload rejected: file too large"`            | warn        | commune.gateway                        | Unexpected spike = large-file probing; includes mimeType, fileSize (F064)                                                                 |
| `"Artifact upload rejected: unsupported type"`          | warn        | commune.gateway                        | Client-side validation bypass; includes mimeType, fileName (F064)                                                                         |
| `"Artifact upload rejected: encoded content too large"` | warn        | commune.gateway                        | Base64 encoding pushed an image past the 5 MB cap; includes mimeType, fileSize (F064)                                                     |
| `"Failed to parse multipart form data"`                 | error       | commune.gateway                        | Malformed upload body or network drop mid-stream; includes userId (F064)                                                                  |
| `"Failed to broadcast artifact event to category"`      | error       | commune.gateway.agents                 | WS fan-out to category viewers threw — one-off send failure; alert if rate climbs (F065)                                                  |
| `"Category permission check: category not found"`       | debug       | commune.gateway.permissions            | Deny surfaced as `PERMISSION_DENIED` with no target; enable when investigating user-reported "can't view artifact" (F065)                 |
| `"Whiteboard coordinator elected"` / `"... lost"`       | info / warn | commune.gateway.whiteboard.coordinator | F066 — coordinator lifecycle. Frequent elect↔lost cycling on a single artifact suggests Redis instability or a too-tight refresh cadence. |
| `"Idle snapshot persist failed"`                        | warn        | commune.gateway.whiteboard.realtime    | F066 — coordinator-side snapshot persistence returned a service error; the next op will reschedule.                                       |
| `"Idle snapshot persist threw"`                         | error       | commune.gateway.whiteboard.realtime    | F066 — uncaught exception inside the idle-snapshot path; investigate alongside the version-row insert.                                    |
| `"Whiteboard ops storm rate-limited"`                   | warn        | commune.gateway.ws                     | F066 — a (user, artifact) pair tripped the dedicated 60/s wb_ops bucket. One-offs are fine; sustained = misbehaving client.               |
| `"Failed to apply whiteboard Yjs update"`               | error       | commune.gateway.whiteboard.realtime    | F066 — a malformed Yjs update was rejected at apply time; usually indicates protocol drift between gateway and a client.                  |
| `"Failed to load live whiteboard doc from Redis"`       | warn        | commune.gateway.whiteboard.realtime    | F066 — Redis blip on cold-load. Falls through to Postgres seed; observable as a `recovery` snapshot increment.                            |

### Recommended Loki Alerts

```logql
# Brute-force detection: >10 login failures in 5 minutes
count_over_time({app="commune-gateway"} |= "Login failed" [5m]) > 10

# S3 errors
count_over_time({app="commune-gateway"} |= "Failed to fetch" | level="error" [5m]) > 0

# Background job errors (any module)
count_over_time({app="commune-gateway"} | level="error" | logger=~"commune.gateway.jobs.*" [10m]) > 0
```

## Agent Governance Logging (F060)

All agent governance operations emit structured info logs and audit log entries. No new Prometheus metrics were added — these are low-frequency admin operations best monitored via log queries.

### Key log statements for operators

| Log message                                         | Level | Module                           | When                                                                               |
| --------------------------------------------------- | ----- | -------------------------------- | ---------------------------------------------------------------------------------- |
| `Non-owner agent update via MANAGE_AGENTS`          | info  | `commune.gateway.agents`         | Non-owner updates an agent profile                                                 |
| `Non-owner agent delete via MANAGE_AGENTS`          | info  | `commune.gateway.agents`         | Non-owner deletes an agent                                                         |
| `Non-owner agent settings update via MANAGE_AGENTS` | info  | `commune.gateway.agents`         | Non-owner changes server agent settings                                            |
| `Agent ownership transferred`                       | info  | `commune.gateway.agents`         | Agent transferred to new owner                                                     |
| `Agent binding created`                             | info  | `commune.gateway.agent-bindings` | New agent binding; `targetType` ∈ {channel, thread, dm, category} (F065)           |
| `Agent binding updated`                             | info  | `commune.gateway.agent-bindings` | Binding priority/enabled changed; payload carries `targetType` + `targetId` (F065) |
| `Agent binding deleted`                             | info  | `commune.gateway.agent-bindings` | Binding removed; payload carries `targetType` + `targetId` (F065)                  |
| `Agent memory write rate limited`                   | warn  | `commune.gateway.agents`         | Agent exceeded 60 writes/min; includes userId for investigation                    |
| `Agent memory key read/set/deleted/listed`          | debug | `commune.gateway.agents`         | Per-operation trace; query by userId/key in Loki                                   |

### Suggested LogQL queries

```logql
# All governance actions in the last hour
{app="commune-gateway"} | logger=~"commune.gateway.agent.*" | level="info" [1h]

# Ownership transfers (high-sensitivity)
{app="commune-gateway"} |= "Agent ownership transferred" [24h]

# Binding changes for a specific server
{app="commune-gateway"} |= "Agent binding" | json | serverId="<server-uuid>" [1h]

# F065: all bindings for a specific category (targetType/targetId now on every binding log)
{app="commune-gateway"} |= "Agent binding" | json | targetType="category" | targetId="<category-uuid>" [24h]
```

### Audit log action types (F060)

Viewable in the admin UI Activity page and via `GET /api/v1/servers/:serverId/audit-logs`:

- `AGENT_UPDATE` — agent profile updated by non-owner
- `AGENT_DELETE` — agent deleted by non-owner
- `AGENT_OWNERSHIP_TRANSFER` — ownership transferred (includes before/after owner IDs)
- `AGENT_BINDING_CREATE` — binding created (includes agent, target, priority)
- `AGENT_BINDING_UPDATE` — binding modified (includes before/after diff)
- `AGENT_BINDING_DELETE` — binding removed (includes prior state)

### Audit log action types (F063 + F064)

F063 adds two action types for the artifact editor. F064 extends `ARTIFACT_SAVE` to cover file upload creation. Target type is `artifact`.

- `ARTIFACT_SAVE` — any write that persists an artifact to the DB:
  - `PUT /artifacts/:id` — editor save. `changes.after` carries `{ contentChanged, titleChanged, summaryChanged, versionNumber? }` so auditors can distinguish content saves (new version row) from metadata-only saves.
  - `POST /artifacts/upload` (F064) — file upload creation. `changes.after` carries `{ contentChanged: true, titleChanged: false, summaryChanged: false, versionNumber: 1 }`. This ensures file-uploaded artifacts appear in the admin Activity log alongside edits.
- `ARTIFACT_RESTORE` — copy-forward restore via `POST /artifacts/:id/versions/:versionId/restore`. `changes.after` carries `{ restoredFromVersionId, restoredFromVersionNumber }`. A restore emits BOTH an `ARTIFACT_SAVE` (from the underlying save-with-version path) and an `ARTIFACT_RESTORE` — the pair lets auditors see the write and its provenance separately.

## Category Scope (F065)

F065 adds **category** as a first-class scope for agent bindings and artifacts without introducing new metrics, event types, or audit action types. The observability surface changes are structural:

- **Agent binding logs** now carry `targetType: "category"` (and the matching category UUID in `targetId`) when the binding covers every channel under a category. The `AGENT_BINDING_CREATE` / `UPDATE` / `DELETE` audit-action payloads reflect the same values — filter the admin Activity page by target type to isolate category bindings.
- **Category-scoped artifacts** (`artifacts.category_id IS NOT NULL`, `channel_id IS NULL`) reuse the existing `artifact:created`, `artifact:updated`, `artifact:deleted`, `artifact:lock_acquired`, `artifact:lock_released` WS events. The artifact payload includes `categoryId`, so clients can render the scope badge without an additional lookup. No new event type was added.
- **WS fan-out is category-gated.** `broadcastArtifactEvent` dispatches to `broadcastToCategoryArtifactViewers` (in `apps/gateway/src/ws/connection-manager.ts`) which filters by `VIEW_ARTIFACTS` evaluated at category scope via `getCategoryPermissions`. Members without category access do NOT receive the event over WS — this keeps WS delivery aligned with the REST 403 path. The helper logs `"Failed to send category artifact event to user"` (wsLog, error) on per-user send failures; the route-level wrapper logs `"Failed to broadcast artifact event to category"` on dispatch failures.
- **`ARTIFACT_SAVE` audit coverage** now spans all three scopes (server / channel / category). The action payload carries `{ contentChanged, titleChanged, summaryChanged, versionNumber? }` as before; the scope is implicit in the target artifact's row (`channelId` vs `categoryId`). For category-scoped uploads, the `POST /artifacts/upload` handler emits the same `ARTIFACT_SAVE` audit entry documented for F064.

No new `commune_*` Prometheus series — the existing `commune_artifact_save_total{type}` counter is emitted on category-scoped saves using the same label values (`content`, `metadata`, `noop`, `prune`, `restore`, `version_conflict`, `upload_*`), and `commune_artifact_content_bytes{type, artifact_type}` observes category-scoped saves alongside channel and server-wide ones. If you need to segment dashboards by scope, join with Loki by filtering artifact logs on `artifact.categoryId`.

## Related

- [Structured Logging](logging.md) — LogTape guide, log levels, request correlation
- [F059: Prometheus Metrics](../features/f059-prometheus-metrics.md) — feature spec and implementation details
- [ADR-007: Audit Logging](../adr/007-audit-logging.md) — audit log architecture and design decisions
- [Metrics source code](../../packages/gateway-shared/src/metrics.ts) — shared metrics factory
- [CONVENTIONS.md](../../CONVENTIONS.md) — pre-commit checklist including observability item
