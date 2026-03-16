# Backend Architecture Review

**Date**: 2026-03-16
**Reviewer**: Senior Backend Architect (10 years real-time chat systems)
**Scope**: Full backend architecture, tooling, and production readiness assessment
**Codebase**: ~28,800 LOC gateway, ~18,700 LOC tests, 40+ DB tables, 40 migrations

---

## Executive Summary

Commune is a well-structured, **early-production-stage** real-time chat platform built as a TypeScript monorepo. The architecture makes sound foundational choices: Hono/Bun gateway, Drizzle ORM, Redis pub/sub for real-time, and LiveKit for media. Type safety is excellent end-to-end. The codebase is remarkably well-organized for an agent-authored project, with consistent patterns, comprehensive validation, and thoughtful security. However, several gaps remain before this is production-ready at scale: no structured logging or metrics, no graceful shutdown, limited health checks, and some horizontal scaling concerns in the WebSocket layer.

**Overall Grade: B+** --- Strong foundation with clear areas needing hardening before production traffic.

---

## Assessment by Key Metric

### 1. Architecture & Service Design --- Grade: A-

**Strengths:**

- **Coarse-grained service split** is exactly right for this stage. The decision to merge the chat service back into the gateway (ADR-005, superseded March 2026) was pragmatic --- avoiding premature microservice overhead during MVP.
- **Modular monolith pattern** within the gateway (`src/modules/`) gives clean separation without network overhead. 26 feature modules with consistent service/routes/handlers layering.
- **Gateway-as-single-entry-point** simplifies deployment, TLS termination, and auth. One process to scale, one to debug.
- **Redis pub/sub for event distribution** is the correct choice for this scale. The single-subscription-per-server optimization (connection-manager.ts:173-179) prevents the N-squared broadcast problem documented in LEARNINGS.md L024.
- **ADR discipline** is strong --- 11 ADRs documenting key decisions with rationale and trade-offs.

**Concerns:**

- **No service mesh or inter-service contract enforcement**. If the chat service is re-extracted later, the direct DB imports create tight coupling. The `@commune/types` package helps but doesn't enforce API boundaries.
- **Background jobs run in-process** (index.ts:201-273). Cleanup tasks, embedding workers, and permission monitors all share the gateway event loop. A crash in any background job could impact request serving.
- **No job queue abstraction**. Fire-and-forget patterns (`catch(logBackgroundError(...))`) lose work on crash. For embeddings and file cleanup, this means eventual consistency gaps after restarts.

**Recommendation:**

- Extract background jobs into a separate worker process sharing the same codebase. Use BullMQ (Redis-backed) for durable job queuing. This is the single highest-impact architectural improvement.

---

### 2. Data Model & Database --- Grade: A-

**Strengths:**

- **40+ well-normalized tables** with thoughtful relationship design. The unified `actors` table (F048) for humans and agents is forward-looking and eliminates polymorphic joins.
- **Drizzle ORM** provides type-safe queries with `$inferSelect`/`$inferInsert` keeping TypeScript types synchronized with the schema. No raw SQL string concatenation anywhere.
- **Precomputed permission projections** (F047: `memberServerPermissions`, `memberChannelPermissions`) trade storage for O(1) permission checks --- critical for broadcast filtering.
- **Strategic indexing**: Composite indexes on `(channel, createdAt)` for pagination, partial index on `apiTokens.tokenPrefix WHERE revokedAt IS NULL` for O(1) token lookup, GIN indexes for full-text search and JSONB mentions.
- **pgvector integration** (F051) for semantic search with 768-dimensional embeddings --- well-prepared for AI-enhanced search.
- **40 migrations** are idempotent with `IF NOT EXISTS` guards and proper statement breakpoints.

**Concerns:**

- **Connection pool at 20 max** (client.ts:32-36). Under load with 26 modules + background jobs + embedding workers all sharing one pool, connection starvation is possible. Discord runs ~100-200 per gateway instance at comparable scale.
- **No read replica configuration**. All reads and writes go to a single PostgreSQL connection string. For a self-hosted product, this limits vertical scaling before requiring architectural changes.
- **Soft deletes without archival strategy**. Messages use `deletedAt` but there's no mechanism to archive old messages to cold storage. The `messages` table will grow unboundedly.
- **No query performance monitoring**. No slow query logging, no `pg_stat_statements` integration, no query plan analysis tooling.

**Recommendation:**

- Increase connection pool to 50 with monitoring. Add a read-replica-aware connection wrapper (`primary` vs `replica` exports from `@commune/db`). Implement message archival for servers with >1M messages.

---

### 3. Real-Time Infrastructure --- Grade: A

**Strengths:**

- **Single-delivery pattern** (websocket-handler.ts:267-289): Success events arrive only via Redis pub/sub, errors sent directly. This is exactly the pattern Discord uses --- prevents duplicate delivery and ensures consistency across gateway instances.
- **Permission-filtered broadcasts** (connection-manager.ts:341-372): Channel events are filtered by `VIEW_CHANNELS` permission with a 30-second cache. This prevents information leakage without per-message permission queries.
- **Privacy-aware presence** (presence service:569-632): Visibility levels ("everyone", "friends", "nobody") with audience computation. Shows maturity in the design.
- **Smart subscription management**: One Redis subscription per server (not per user), with atomic add/remove and rollback on failure. Directly addresses the L024 learning.
- **Typing indicators using sorted sets** (typing-service.ts): Score-based TTL with ZREMRANGEBYSCORE auto-cleanup is the standard approach. 10-second timeout with 1-second buffer is correct.
- **Voice/video delegation to LiveKit**: Correct decision. Building your own SFU would be a multi-year effort.

**Concerns:**

- **In-memory connection tracking** (connection-manager.ts). The `connections`, `serverUsers`, and `channelUsers` maps are local to each gateway instance. With multiple gateways behind a load balancer, `sendToUser()` only reaches users on the same instance. Needs Redis-backed presence for cross-instance direct messaging.
- **No WebSocket heartbeat/ping-pong**. The idle detection system (presence:385-445) tracks activity at the application level, but there's no transport-level keepalive. NAT timeouts (typically 30-60 seconds) will silently kill idle connections.
- **`KEYS typing:*`** in `removeUserFromAllTyping()` (typing-service.ts:98-117). While `SCAN` is used for presence (good), typing cleanup still uses `KEYS` which is O(N) and blocks Redis.
- **256KB max WebSocket message** is generous. For a chat app where messages are 2000 chars max, 16KB would be safer. The current limit allows a single client to send large payloads that consume server memory during JSON parsing.

**Recommendation:**

- Add WebSocket ping/pong with 30-second intervals. Replace `KEYS typing:*` with `SCAN`. Consider reducing WS max message size to 32KB. For multi-instance deployments, add Redis-backed user-to-instance routing.

---

### 4. Type Safety & Validation --- Grade: A

**Strengths:**

- **Three-tier validation**: Zod schemas at REST layer (`@hono/zod-validator`), Zod schemas at WebSocket layer (ws-validation.ts), and Drizzle schema at database layer. Defense in depth.
- **713 lines of Zod schemas** in `@commune/utils/validation.ts` covering every input surface: auth, servers, channels, messages, roles, DMs, plugins, search, and agent APIs.
- **Shared types package** (`@commune/types`) with granular path exports (`.`, `./entities`, `./api`, `./events`, `./plugins`, `./admin`). Clean dependency graph with types at the leaf.
- **Result type pattern** (result.ts) with discriminated unions forces exhaustive error handling at compile time. Each module defines domain-specific error code unions (e.g., `DMErrorCode`).
- **BigInt permission bitmaps** with Zod validation including range checks (0 to 2^64-1).
- **TypeScript strict mode** with `strictNullChecks`, `noUncheckedIndexedAccess`, and `noImplicitOverride`. This is the strictest practical configuration.

**Concerns:**

- **No runtime type validation on Redis pub/sub messages**. Events are JSON-parsed and cast to TypeScript types without Zod validation. A malformed Redis message (from a bug in another service or manual Redis CLI usage) could crash the handler.
- **WebSocket event types are checked via `z.literal()` but the discriminated union isn't exhaustive at the Zod level** --- only at the TypeScript switch statement level. A typo in an event type would pass Zod and fall through to the default case.

**Recommendation:**

- Add Zod validation to Redis pub/sub message parsing in `handleRedisEvent()`. Consider a `z.discriminatedUnion()` for the WebSocket event envelope.

---

### 5. Security --- Grade: A-

**Strengths:**

- **Double-hash password architecture** (ADR-006): Client-side SHA-256 + server-side Argon2id (64MB memory, 3 iterations, 4 threads). Passwords never transit in plaintext even if TLS is terminated early.
- **JWT with short-lived access tokens** (15 minutes) and longer refresh tokens (7 days) stored in Redis with revocation support.
- **Comprehensive security headers**: HSTS, CSP, X-Frame-Options DENY, no-referrer, restrictive Permissions-Policy. All OWASP recommended headers present.
- **CSRF protection** with timing-safe comparison (constant-time XOR). Correctly exempts WebSocket, webhooks, and API token routes.
- **Rate limiting on all sensitive endpoints**: Login (5/15m), register (3/hr), password change (5/hr), file upload (30/min), token creation (10/hr).
- **API token design** (ADR-011): SHA-256 hashed storage, prefix-based O(1) lookup, scoped permissions, timing-safe verification.
- **Auth gate safety net** (auth-gate.ts): Catches routes that forget to resolve authentication. Excellent defensive pattern.
- **Cookie security**: httpOnly, Secure (production), SameSite: strict, path-scoped refresh tokens.
- **ESLint security plugin** with rules for unsafe regex, eval, child process, CSRF, and pseudorandom bytes.

**Concerns:**

- **JWT_SECRET validation is a warning, not a fatal error** (jwt.ts:26-29). A weak secret in production should prevent startup.
- **No request body size limit** at the HTTP layer beyond the 256KB WebSocket limit. A POST to `/api/v1/messages` with a multi-GB body could exhaust memory.
- **No IP-based brute force protection beyond rate limiting**. After 5 failed logins per 15 minutes, the attacker simply waits. No progressive lockout or CAPTCHA integration.
- **`AUTH_GATE_MODE` defaults to "warn"** not "enforce". In production, unresolved routes should be blocked, not logged.
- **DOMPurify sanitization is client-side only** (apps/web/src/lib/sanitize.ts). Server-stored content (messages, profiles) is not sanitized before storage. If a non-web client (API token, agent) sends HTML, it's stored as-is.

**Recommendation:**

- Make JWT_SECRET validation fatal in production. Add HTTP request body size limits (e.g., 1MB default). Default `AUTH_GATE_MODE` to "enforce" in production. Add server-side HTML sanitization for message content.

---

### 6. Error Handling & Resilience --- Grade: B+

**Strengths:**

- **Centralized error-to-HTTP mapping** (route-helpers.ts): 60+ error codes mapped to 8 HTTP status categories. Single source of truth.
- **Result<T, ErrorCode> pattern** consistently used across all 26 modules. No thrown exceptions in the service layer.
- **Global error handler** (index.ts:85-97) with environment-aware error messages (verbose in dev, generic in production).
- **Fire-and-forget with error logging** (background-tasks.ts): Background operations don't block request path but failures are captured.
- **Retry with exponential backoff** in embedding client (MAX_RETRIES=2, 100ms \* attempt).
- **Timeout with AbortController** for link preview fetching (3s timeout, 500KB content limit).

**Concerns:**

- **No circuit breaker pattern**. If the embedding service (Ollama) goes down, every message create will attempt and timeout. Need to fail-fast after consecutive failures.
- **No graceful shutdown** (SIGTERM/SIGINT handlers). Background workers use `while(true)` loops without shutdown signals. In-flight WebSocket connections are not drained. Kubernetes deployments would see connection drops during rolling updates.
- **Unhandled promise rejections** are not explicitly caught at the process level.
- **Redis connection failures** have retry logic (max 3, 50ms backoff to 2s) but no health status propagation. The `/health` endpoint always returns `{ status: "ok" }` even if Redis is down.

**Recommendation:**

- Add SIGTERM/SIGINT handlers with connection draining (30s grace period). Implement circuit breaker for external services (Ollama, LiveKit, S3). Enhance `/health` to check PostgreSQL and Redis connectivity (deep health check).

---

### 7. Observability & Monitoring --- Grade: C

This is the weakest area of the backend.

**Strengths:**

- **Structured log prefixes**: `[embedding-worker]`, `[auth-gate]`, `[background]` provide basic context.
- **Audit logging** (ADR-007): JSONB before/after snapshots with 90-day retention. Good for compliance.
- **Login history tracking**: Success/failure with IP, user agent, and failure reason.

**Concerns:**

- **Console.log/error/warn only**. No structured logging framework (Pino, Winston). No log levels, no JSON output, no correlation IDs, no request tracing.
- **No metrics collection whatsoever**. No Prometheus, StatsD, or custom counters. Cannot measure: request latency, WebSocket connection count, message throughput, Redis pub/sub lag, database query time, error rates, rate limit hits.
- **No distributed tracing**. No OpenTelemetry, no request IDs propagated through the stack. Debugging a failed message delivery across WebSocket -> service -> Redis -> broadcast is guesswork.
- **Health check is a stub**. `/health` returns `{ status: "ok" }` unconditionally. No dependency checks (PostgreSQL, Redis, S3, LiveKit).
- **No alerting integration**. No PagerDuty, Slack, or email notifications for critical failures.
- **No performance benchmarks or load testing infrastructure**.

**Recommendation (Priority Order):**

1. Replace `console.*` with Pino (structured JSON logging with log levels, request IDs).
2. Add Prometheus metrics: `http_request_duration_seconds`, `ws_connections_active`, `messages_sent_total`, `redis_pubsub_events_total`, `db_query_duration_seconds`.
3. Implement deep health checks: `/health/live` (basic), `/health/ready` (dependencies).
4. Add OpenTelemetry tracing for request lifecycle.
5. Create a load testing suite (k6 or Artillery) targeting 1000 concurrent WebSocket connections.

---

### 8. Testing --- Grade: B+

**Strengths:**

- **123 test files** with ~18,700 lines of test code. Healthy test-to-code ratio.
- **Two-tier test strategy**: Unit tests co-located with source, integration tests in `__integration__/` with real PostgreSQL and Redis.
- **28 integration test suites** covering auth, channels, threads, voice, DMs, agents, permissions, artifacts, reactions, pins, files, search, soundboard, admin, and more.
- **Dedicated test utilities package** (`@commune/test-utils`) with auth client, factories, and database helpers.
- **CI pipeline** with parallel jobs: lint, typecheck, unit tests, migration validation, security audit.
- **Separate integration CI** (integration.yml) with PostgreSQL 16 and Redis 7 service containers.

**Concerns:**

- **No test coverage enforcement**. Coverage is generated (artifact upload in CI) but no minimum threshold is enforced. Easy for coverage to silently regress.
- **No WebSocket integration tests**. The 28 integration tests cover REST API endpoints but not the WebSocket event flow (message:send -> pub/sub -> broadcast).
- **No load/stress testing**. For a real-time chat app, testing under concurrent load is critical. No k6, Artillery, or custom load test scripts.
- **No chaos testing**. No tests for Redis disconnection, database failover, or network partition scenarios.
- **`passWithNoTests: true`** in web and db configs allows empty test suites to pass silently.

**Recommendation:**

- Add WebSocket integration tests using `ws` client library. Enforce 70% coverage minimum in CI. Add a basic load test targeting 500 concurrent WebSocket connections with message exchange. Remove `passWithNoTests` from production packages.

---

### 9. Developer Tooling & DX --- Grade: A

**Strengths:**

- **Turborepo** for monorepo orchestration with cached builds, intelligent task dependencies, and parallel execution.
- **pnpm workspaces** with `workspace:*` protocol for cross-package imports. Clean dependency graph.
- **Pre-commit hooks** via Husky + lint-staged: ESLint, Prettier, Stylelint, and migration validation run on every commit.
- **TypeScript strict mode** with shared base config (tsconfig.base.json) across all packages.
- **Docker Compose** with all dependencies: PostgreSQL (pgvector), Redis, LiveKit, SeaweedFS (S3), Ollama. One command to start infrastructure.
- **ESLint security plugin** catches common vulnerability patterns at lint time.
- **Custom Stylelint plugin** (`@commune/stylelint-plugin-commune`) enforces design system token usage.
- **Comprehensive documentation**: CLAUDE.md, QUICKSTART.md, CONVENTIONS.md, LEARNINGS.md, 11 ADRs, architecture docs, feature specs, concept docs, guides.
- **Migration validation script** prevents common migration errors.

**Concerns:**

- **No database seed script for development**. New developers must manually create test data or rely on integration test setup.
- **No API documentation generation**. With 26 modules and 100+ endpoints, auto-generated OpenAPI/Swagger docs would significantly help.
- **No environment validation on startup**. Missing env vars cause runtime errors instead of clear startup failures.

**Recommendation:**

- Add a `pnpm db:seed` script for development data. Consider Hono's OpenAPI plugin for auto-generated API docs. Add Zod-based env validation at startup (e.g., `@t3-oss/env-core`).

---

### 10. Scalability & Production Readiness --- Grade: B

**Strengths:**

- **Stateless gateway design** allows horizontal scaling behind a load balancer.
- **Redis pub/sub is inherently multi-instance safe**. Each gateway subscribes to the same channels independently.
- **Distributed rate limiting** via shared Redis counters requires no coordination.
- **Clear scaling path documented** (OVERVIEW.md:122-139): Read replicas -> Redis Cluster -> Message partitioning -> Geo-replication.
- **Docker-based deployment** with multi-stage Dockerfile (build -> runtime, non-root user).
- **pgvector for semantic search** avoids external search infrastructure (Elasticsearch) at small scale.

**Concerns:**

- **No sticky sessions for WebSocket**. Load balancers must route WebSocket connections to the same instance for the duration. Not documented in deployment guides.
- **In-memory connection maps** mean `sendToUser()` only works on the local instance. Cross-instance targeted delivery (e.g., DM notifications) requires Redis-mediated routing.
- **Single PostgreSQL instance**. No connection routing for read replicas, no statement-level read/write splitting.
- **No Kubernetes manifests, Helm charts, or Terraform configs**. Self-hosted deployment documentation is missing.
- **No database backup strategy** documented. For a self-hosted product, this is a critical gap.
- **No capacity planning benchmarks**. Unknown: how many concurrent users per gateway? How many messages/second before degradation? What's the Redis pub/sub fan-out limit?

**Recommendation:**

- Add Redis-backed user-to-instance routing for cross-instance delivery. Create deployment documentation for Docker Compose (small) and Kubernetes (medium/large). Document backup strategy (pg_dump schedule, WAL archiving). Run capacity planning benchmarks.

---

## Priority Recommendations (Ranked)

### Critical (Before Production)

| #   | Area          | Recommendation                                           | Effort   |
| --- | ------------- | -------------------------------------------------------- | -------- |
| 1   | Observability | ~~Replace console.\* with Pino structured logging~~      | **DONE** |
| 2   | Resilience    | ~~Add SIGTERM/SIGINT handlers with graceful shutdown~~   | **DONE** |
| 3   | Health        | ~~Implement deep health checks (PostgreSQL, Redis, S3)~~ | **DONE** |
| 4   | Security      | ~~Enforce `AUTH_GATE_MODE=enforce` in production~~       | **DONE** |
| 5   | Security      | ~~Add HTTP request body size limits~~                    | **DONE** |
| 6   | WebSocket     | ~~Add ping/pong heartbeat (60s idle timeout)~~           | **DONE** |

### High Priority (First Month)

| #   | Area          | Recommendation                                                       | Effort   |
| --- | ------------- | -------------------------------------------------------------------- | -------- |
| 7   | Observability | Add Prometheus metrics (request latency, WS connections, throughput) | 3-5 days |
| 8   | Architecture  | Extract background jobs to worker process with BullMQ                | 3-5 days |
| 9   | Database      | Increase connection pool to 50, add monitoring                       | 1 day    |
| 10  | Testing       | Add WebSocket integration tests                                      | 3-5 days |
| 11  | Real-time     | Replace `KEYS typing:*` with `SCAN`                                  | 0.5 days |
| 12  | Security      | Add server-side HTML sanitization for stored content                 | 2 days   |

### Medium Priority (First Quarter)

| #   | Area          | Recommendation                                              | Effort   |
| --- | ------------- | ----------------------------------------------------------- | -------- |
| 13  | Observability | Add OpenTelemetry distributed tracing                       | 5-7 days |
| 14  | Scalability   | Redis-backed user-to-instance routing for multi-gateway     | 5-7 days |
| 15  | Resilience    | Circuit breaker for external services (Ollama, LiveKit, S3) | 3-5 days |
| 16  | Testing       | Load testing suite (k6, 1000 concurrent WS connections)     | 3-5 days |
| 17  | Database      | Read replica support in `@commune/db`                       | 3-5 days |
| 18  | DX            | Environment validation on startup (Zod-based)               | 1-2 days |
| 19  | Deployment    | Kubernetes manifests + Helm chart                           | 5-7 days |
| 20  | DX            | Auto-generated OpenAPI docs from Hono routes                | 3-5 days |

---

## Comparison with Industry Standards

| Dimension     | Commune                                | Discord (Early)        | Slack (Early)    | Assessment                    |
| ------------- | -------------------------------------- | ---------------------- | ---------------- | ----------------------------- |
| Language      | TypeScript/Bun                         | Python/Elixir          | Java/PHP         | Modern, fast runtime          |
| Database      | PostgreSQL + pgvector                  | Cassandra + PostgreSQL | MySQL + Solr     | Simpler, sufficient for scale |
| Real-time     | Redis pub/sub                          | Redis + Elixir         | Redis + Java WS  | Standard approach             |
| Auth          | JWT + Argon2id                         | JWT + bcrypt           | Session + bcrypt | Strong (double-hash)          |
| Type safety   | End-to-end (Zod + Drizzle + TS strict) | Partial                | Minimal          | Excellent                     |
| Observability | Console logging only                   | Datadog + custom       | StatsD + ELK     | Major gap                     |
| Testing       | 123 files, integration suite           | Extensive              | Extensive        | Good foundation               |
| Documentation | Excellent (ADRs, guides, concepts)     | Internal wikis         | Internal wikis   | Excellent for open source     |

---

## Final Assessment

Commune's backend architecture demonstrates strong engineering judgment in its foundational choices. The modular monolith pattern, type-safe stack, and Redis pub/sub infrastructure are the right tools for this stage. The codebase is unusually well-documented for an agent-authored project, with ADRs, concept docs, and a rich learnings database.

The primary risk is **operational readiness**. The observability gap (no structured logging, no metrics, no tracing) means that production incidents would be diagnosed through guesswork. The lack of graceful shutdown and health checks means deployments under load will drop connections. These are all solvable with 2-3 weeks of focused work.

The secondary risk is **scale preparation**. The in-memory WebSocket connection tracking works for a single instance but needs Redis-backed routing for multi-gateway deployments. The database connection pool is undersized. There's no capacity planning data.

For a self-hosted Slack/Discord alternative at the 100-1000 user scale, this architecture is solid. For 10,000+ concurrent users, the critical and high-priority recommendations must be addressed first.

**Bottom line**: Ship the critical items (1-6), then iterate on high-priority items in the first month. The foundation is strong --- the gaps are operational, not architectural.
