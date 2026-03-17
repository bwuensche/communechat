# Backend Architecture Review — Commune Chat Platform

**Date**: 2026-03-16
**Reviewer**: Senior Backend Architect (10 years real-time chat systems)
**Scope**: Gateway, Chat Service, Database, Real-Time Infrastructure, Tooling
**Verdict**: Strong foundation with targeted areas needing hardening before production scale

---

## Executive Summary

Commune is architecturally well-considered for an agent-built codebase. The gateway-centric design, permission-aware broadcasting, and Result-type error handling show mature engineering patterns. However, there are **critical single-process limitations** that will bottleneck a self-hosted Slack/Discord alternative, and **observability is essentially absent**. The five metrics below rate the system honestly against what a production real-time chat platform requires.

---

## Metric 1: Scalability & Real-Time Performance

**Grade: C+**

### What works well

- **One Redis subscription per server, not per user** (`connection-manager.ts:42-44`). This is the right pattern — Discord and Slack both batch subscriptions at the server/workspace level. The code is clean:
  ```
  const serverSubscriptions = new Map<string, () => void>();
  ```
- **Permission-aware broadcast filtering** with 30-second TTL cache (`connection-manager.ts:47-53`). Channel-scoped events go through `broadcastToChannel()` which checks `VIEW_CHANNELS` per recipient with caching. This is the correct approach — you don't want to broadcast private channel messages to non-members.
- **Fire-and-forget for non-critical work** (link previews, embeddings, agent status clearing). Keeps the hot path fast.
- **Cursor-based pagination** with `limit+1` for `hasMore` detection. Correct pattern for message lists.

### Critical issues

1. **Single-process, in-memory connection state** — The `connections` Map, `serverUsers` Map, and `channelPermCache` Map all live in a single Bun process (`connection-manager.ts:34-52`). There is **zero horizontal scaling support**:
   - No sticky sessions
   - No shared connection registry (e.g., Redis-backed user→instance mapping)
   - No multi-instance pub/sub fan-out

   **Impact**: A single gateway process can realistically handle 5K-15K concurrent WebSocket connections on Bun. For a self-hosted tool targeting small-to-medium communities (50-500 users), this is fine. For anything approaching Slack-scale (10K+ concurrent per workspace), this is a hard wall.

2. **One connection per user enforced** (`connection-manager.ts:152-155`):
   ```
   if (connections.has(userId)) {
     await removeConnection(userId);
   }
   ```
   Opening a second tab/device disconnects the first. Slack and Discord both support multi-device. This is a significant UX limitation.

3. **No backpressure on WebSocket sends** — `broadcastToChannel()` does `conn.ws.send(message)` in a fire-and-forget loop. If a client's buffer fills up (slow connection), Bun will buffer internally but there's no mechanism to detect slow consumers and disconnect them. At scale, one slow client could cause memory pressure.

4. **Database connection pool is fixed at 20** (`client.ts:32-36`). For a monolithic gateway handling all business logic, 20 connections will saturate under moderate concurrent load (100+ active users doing reads/writes simultaneously). This needs to be configurable via environment variable and likely needs to be higher (50-100 for production).

### Recommendation

For the self-hosted target audience (small-medium communities), the single-process model is acceptable *if documented as a limitation*. Multi-device support should be a near-term priority — it's table-stakes for a chat app. Connection pool size needs to be environment-configurable.

---

## Metric 2: Data Integrity & Reliability

**Grade: B+**

### What works well

- **Discriminated Result type everywhere** (`client.ts:42-44`). Services never throw — they return `Result<T, ErrorCode>`. This eliminates an entire class of unhandled exception bugs:
  ```typescript
  type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
  ```
- **Soft deletes** on messages and servers preserve audit trails and prevent cascading referential integrity issues.
- **Transactions for multi-step operations** — Channel reordering, user registration (actor + credentials in F048) use `db.transaction()`.
- **Upsert with unique constraints** for reactions (`ON CONFLICT (messageId, userId) DO UPDATE`). Idempotent by design.
- **Three-phase migration strategy** for the actors refactor (F048). Creating new tables → dual-write → rename. This shows thoughtfulness about zero-downtime schema evolution.
- **40 migrations tracked with journal** and a `validate-migrations.ts` script. Migration discipline is strong.
- **Permission precomputation** (F047) with projection tables (`member_server_permissions`, `member_channel_permissions`). Computing permissions at write-time rather than read-time is the correct pattern for chat — reads vastly outnumber writes.

### Issues

1. **No optimistic concurrency control on message edits**. The edit path checks `NOT deleted` and `user IS author` but has no version field. Two concurrent edits to the same message result in last-write-wins with no conflict detection. For a chat app this is *usually acceptable* (message edits are rare and users can see `editedAt`), but it's worth noting.

2. **Rate limiter has a race condition** (`redis.ts:97-101`):
   ```typescript
   const count = await redis.incr(key);
   if (count === 1) {
     await redis.expire(key, config.windowSeconds);
   }
   ```
   Between `incr` and `expire`, if the process crashes, the key persists forever with no TTL. This is a known pattern issue — the fix is `INCR` + `EXPIRE` in a single Lua script or using `SET NX EX` patterns.

3. **Channel uniqueness enforced in service layer, not database** — The comment in the schema acknowledges this is due to NULL category handling. This means concurrent channel creation with the same name in the same server could create duplicates. A partial unique index (`WHERE category_id IS NULL`) plus a regular unique index (`WHERE category_id IS NOT NULL`) would fix this at the DB level.

4. **No foreign key on `messages.threadId → threads.id`** visible in the schema exploration. Thread integrity relies on service-layer validation.

### Recommendation

The Result-type pattern and migration discipline are genuinely excellent. Fix the rate limiter atomicity issue (use Lua scripts — this is a 5-minute fix). Consider adding a version column to messages if collaborative editing becomes a feature.

---

## Metric 3: Security Posture

**Grade: B+**

### What works well

- **Comprehensive security header middleware** (`security-headers.ts`): X-Frame-Options, CSP, HSTS, Referrer-Policy, Permissions-Policy. This covers OWASP recommendations thoroughly.
- **CSRF protection with timing-safe comparison** — Exempts auth, webhooks, API tokens, and WebSocket paths. The `cmc_` prefix for API tokens allowing CSRF bypass is correctly scoped.
- **Zod validation on all inputs** — Both REST bodies and all 25+ WebSocket message types. This is the right approach for a chat system where message content is user-controlled.
- **Permission-checked broadcasting** — Channel events only reach users with `VIEW_CHANNELS`. Audit log events only reach `VIEW_AUDIT_LOG` holders. Presence events respect privacy allowlists. This is the most security-critical part of a chat system and it's done correctly.
- **Rate limiting per endpoint category** with 16 distinct configurations (`redis.ts:55-86`). Login (5/15min), register (3/hr), file upload (30/min), stream append (600/min). Well-tuned values.
- **WebSocket message size limit** (256KB) prevents memory exhaustion attacks.
- **Link preview SSRF protection** — Private IP blocking when fetching OpenGraph data.
- **BigInt permission bitmasks** with proper serialization (custom serializer before JSON.stringify, per LEARNINGS.md L001).

### Issues

1. **Auth gate runs AFTER route handlers** (`auth-gate.ts`), acting as a safety net rather than a gatekeeper. In dev mode (`AUTH_GATE_MODE=warn`), unauthenticated requests will be processed and only logged. This is by design for development, but any route that forgets to call `authMiddleware` would be silently accessible in dev.

2. **No request-level timeout enforcement** — A slow database query or external service call (link preview, S3, LiveKit) could hold a connection open indefinitely. Hono doesn't enforce per-request timeouts by default. The link preview service has a 3-second timeout per URL, but other service calls don't.

3. **Session tokens stored with 7-day TTL in Redis** (`redis.ts:7`). Combined with JWT access tokens, this is standard. However, there's no visible mechanism for **token revocation on password change** or **forced logout across all sessions**. The `deleteSession()` function operates on a single refresh token.

4. **WebSocket authentication only happens at upgrade time** — There's no re-authentication or token refresh during long-lived WebSocket connections. If a user's session is revoked (admin suspension, password change), existing WebSocket connections continue until the 60-second idle timeout or client disconnect.

### Recommendation

Add per-request timeout middleware (30s default). Implement session invalidation on security-critical events (password change, suspension). Consider periodic WebSocket re-auth (e.g., require a fresh token every 30 minutes on the WebSocket).

---

## Metric 4: Operational Readiness

**Grade: C**

### What works well

- **Health check endpoints** with deep dependency checks (`/health/ready` checks Postgres, Redis, S3). Liveness (`/health/live`) is separate from readiness. This is Kubernetes-ready.
- **Graceful shutdown** with 30-second grace period, ordered cleanup (registered tasks → Redis subscriber → Redis client → exit), and duplicate signal protection.
- **Structured logging via Pino** (`logger.ts`). JSON output for machine parsing.
- **CI pipeline** with lint → typecheck → unit tests → migration validation → integration tests. The integration suite (28 test files) covers all major features against real Postgres and Redis.
- **Pre-commit hooks** via Husky with lint-staged (ESLint, Prettier, Stylelint, migration validation).
- **Docker build pipeline** with multi-stage builds and GitHub Actions cache.

### Critical issues

1. **No application metrics or observability** — There is **zero** Prometheus, DataDog, OpenTelemetry, or any metrics instrumentation in the codebase. For a real-time chat system, you need at minimum:
   - WebSocket connection count (current, peak)
   - Messages processed per second
   - Redis pub/sub lag
   - Database query latency (p50, p95, p99)
   - Rate limit hit rate
   - Memory usage trending

   Without metrics, you cannot diagnose performance issues, capacity plan, or detect degradation before users notice. This is the single biggest operational gap.

2. **No distributed tracing** — When a message goes through REST→Service→DB→Redis→WebSocket→Client, there's no trace ID to correlate the journey. Debugging production issues means grep-ing through Pino logs with timestamps.

3. **Unit test coverage is thin** — Only 6 unit tests for platform utilities. Zero unit tests for any service module (messages, channels, reactions, threads, DMs, etc.). The 28 integration tests provide feature coverage but are slow to run and don't isolate logic.
   - No coverage thresholds configured in vitest
   - No coverage reporting in CI beyond artifact upload

4. **Background jobs run in-process** — The embedding worker, idle detection, permission projection monitor, and cleanup jobs all run inside the gateway process. There is no job queue (Bull, BullMQ, or similar). If the gateway restarts, in-flight jobs are lost. The embedding worker uses Redis as a basic queue (`BRPOP`), which is fine, but cleanup jobs are just `setInterval`.

5. **No database backup automation in dev/CI** — Production docker-compose has backup scripts, but there's no automated backup verification or restore testing.

### Recommendation

Add OpenTelemetry with a Prometheus exporter as the highest priority operational improvement. Even basic counters (connections, messages/sec, errors) would transform debuggability. Extract background jobs into a separate worker process or use a proper job queue.

---

## Metric 5: Modularity & Maintainability

**Grade: A-**

### What works well

- **Clean module structure** — Each feature is a self-contained directory under `modules/` with `routes.ts` + `service.ts` + `service.test.ts`. 20+ modules follow this pattern consistently. Adding a new feature means adding a new directory — low coupling.

- **Shared platform layer** — Cross-cutting concerns (auth, CSRF, permissions, pub/sub, caching, error mapping) live in `platform/` and are imported by modules. The `Result` type + `serviceError()` helper creates a consistent error-to-HTTP mapping across all routes.

- **Monorepo with strong package boundaries**:
  - `@commune/db` — Schema + client (no business logic)
  - `@commune/types` — Shared type contracts (entities, API, events, components)
  - `@commune/permissions` — Permission utilities
  - `@commune/utils` — Redis, logging, JWT, email
  - `@commune/test-utils` — Factories, auth client, DB helpers

  These boundaries are well-enforced — packages don't reach into each other's internals.

- **Type safety end-to-end** — Drizzle schema inference, Zod validation at boundaries, discriminated union for WebSocket events, typed permission bitmasks. The TypeScript is strict mode (`noUncheckedIndexedAccess`, `noImplicitOverride`).

- **Per-request caching via AsyncLocalStorage** (`request-cache.ts`) — Prevents duplicate permission checks within a single request without global mutable state. This is a sophisticated pattern.

- **Agent/artifact architecture** (F038, F045, F048) — The actor-based identity model (humans and agents share `actors` table) is forward-thinking. Compact message types for LLM consumption, API tokens with granular scopes, and the GenUI component system show this is designed for AI integration from the start, not bolted on.

### Issues

1. **Gateway is a fat monolith** — Despite the `services/chat` directory existing in the architecture docs, all business logic actually lives in `apps/gateway/src/modules/`. The gateway handles routing, auth, WebSocket, *and* all domain logic (messages, channels, threads, DMs, voice, search, admin, agents, artifacts). The planned chat service extraction hasn't happened.

   This isn't necessarily bad for a self-hosted product (fewer moving parts = easier to deploy), but it means:
   - You can't scale the chat write path independently from the WebSocket read path
   - A bug in any module can crash the entire system
   - The gateway process does everything: HTTP, WebSocket, background jobs, embedding worker

2. **Some inconsistency in logging** — Some modules use the structured `wsLog` or `log` from Pino, others use `console.error` directly (e.g., `sendToUser` in `connection-manager.ts:386`). In production, `console.error` won't include structured context.

3. **Duplicate Result type definitions** — `Result` is defined in both `@commune/db/client.ts` and `apps/gateway/src/platform/result.ts`. This creates potential import confusion.

### Recommendation

The monolith-first approach is pragmatic for a self-hosted product. Document it as an intentional choice, not technical debt. Consolidate the Result type into `@commune/types`. Clean up `console.error` calls to use the structured logger.

---

## Summary Scorecard

| Metric | Grade | Key Strength | Key Risk |
|--------|-------|-------------|----------|
| **1. Scalability & Real-Time** | C+ | Permission-aware broadcasting, efficient Redis sub model | Single-process, single-connection-per-user, fixed pool size |
| **2. Data Integrity & Reliability** | B+ | Result types, migration discipline, permission precomputation | Rate limiter race condition, no optimistic concurrency |
| **3. Security Posture** | B+ | Full OWASP headers, Zod everywhere, permission-filtered broadcasts | No WebSocket re-auth, no session invalidation on security events |
| **4. Operational Readiness** | C | Health checks, graceful shutdown, solid CI/CD | Zero metrics/observability, thin unit tests, in-process jobs |
| **5. Modularity & Maintainability** | A- | Clean module boundaries, type safety, agent-ready architecture | Fat gateway monolith, inconsistent logging |

**Overall: B-** — A well-architected system for its current stage, with a clear path to production readiness. The top three priorities should be:

1. **Add observability** (OpenTelemetry + Prometheus) — You're flying blind without metrics
2. **Support multi-device connections** — Table-stakes for a chat app
3. **Fix the rate limiter atomicity** — Small fix, real security impact

---

## Appendix: Files Referenced

| File | Purpose |
|------|---------|
| `apps/gateway/src/ws/connection-manager.ts` | WebSocket connection tracking, broadcast filtering |
| `apps/gateway/src/platform/pubsub.ts` | Redis pub/sub event types and publishing |
| `apps/gateway/src/platform/redis.ts` | Rate limiting, session management |
| `apps/gateway/src/platform/graceful-shutdown.ts` | Shutdown lifecycle |
| `apps/gateway/src/platform/security-headers.ts` | OWASP security headers |
| `apps/gateway/src/platform/csrf.ts` | CSRF protection |
| `apps/gateway/src/platform/request-cache.ts` | AsyncLocalStorage per-request cache |
| `apps/gateway/src/platform/health.ts` | Health check endpoints |
| `apps/gateway/src/ws/websocket-handler.ts` | WebSocket lifecycle (open/message/close) |
| `packages/db/src/client.ts` | Database client, connection pool, Result type |
| `packages/db/src/schema.ts` | All table definitions (1,267 lines) |
| `packages/types/src/entities/index.ts` | Core domain entity types |
