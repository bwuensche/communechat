# Backend Architecture Review: Commune Chat Platform

**Reviewer**: Senior Frontend/Backend Architect (10yr real-time chat experience)
**Date**: 2026-03-16
**Scope**: Backend architecture, tooling, real-time infrastructure, data model, security, scalability
**Codebase Size**: ~36,300 LoC gateway (non-test), 123 test files, 41 DB migrations

---

## Executive Summary

Commune is a well-architected self-hosted chat platform that demonstrates **production-quality patterns** in most areas. The codebase is remarkably mature for an agent-authored project, with thoughtful decisions around security, type safety, and real-time event delivery. However, there are several architectural gaps that would become critical at scale (1,000+ concurrent connections) and a few security patterns that need hardening.

**Overall Grade: B+**

| Dimension                | Grade | Weight | Notes                                                      |
| ------------------------ | ----- | ------ | ---------------------------------------------------------- |
| Architecture & Design    | A-    | 20%    | Clean separation, well-documented ADRs                     |
| Security                 | B-    | 20%    | Strong auth foundations, but 3 critical/5 high vulns found |
| Scalability              | C+    | 15%    | Single-process limitation is the elephant in the room      |
| Data Model               | A-    | 15%    | Thoughtful schema, good permission system                  |
| Real-time Infrastructure | B+    | 15%    | Solid pub/sub, but scaling questions                       |
| Testing & Quality        | B     | 10%    | Good integration tests, unit coverage gaps                 |
| Tooling & DX             | A     | 5%     | Excellent monorepo setup, automation                       |

---

## 1. Architecture & Design (A-)

### Strengths

**Clean Service Boundaries**: The gateway-as-single-entry-point pattern is the right call for a self-hosted product. Unlike microservices sprawl, this keeps deployment simple while maintaining logical module separation (`modules/messages/`, `modules/channels/`, etc.). This mirrors early Slack architecture before they split into microservices at ~500k concurrent users.

**Result Type Pattern**: The `Result<T, E>` discriminated union for error handling (`platform/result.ts`) is excellent. It eliminates exception-driven control flow and provides type-safe error propagation:

```typescript
type MessageResult<T> = Result<T, MessageErrorCode>;
// Forces callers to handle both paths
```

**Event-Driven Architecture**: The Redis pub/sub backbone with typed event unions (`RedisMessageEvent` with 30+ event types) is clean. The single-delivery model (success via pub/sub, errors direct) prevents the duplicate message bug that plagues many chat implementations.

**ADR Documentation**: 13 architecture decision records with clear rationale and trade-offs. This is uncommon even in enterprise codebases and invaluable for an agent-maintained project.

### Concerns

**Gateway Monolith Risk**: While the coarse-grained approach is correct today, the gateway at 36k LoC is approaching the point where cognitive load becomes an issue. The `modules/` pattern helps, but there's no clear extraction path documented for when individual modules need to scale independently.

**Chat Service Vestige**: The `services/chat/` directory appears to have been merged back into the gateway (comment in `messages/service.ts`: "Merged from Chat Service"). This leaves an architectural ghost — the original separation was documented as ADR-005 but was apparently reversed. The ADR should be updated to reflect this.

**Missing Request Tracing**: No correlation IDs or distributed tracing (OpenTelemetry, Jaeger). For a real-time app, debugging "why didn't user X receive message Y" requires request-level tracing through the WebSocket -> handler -> Redis pub/sub -> connection manager pipeline.

### Recommendation

- Add a lightweight request ID middleware (generate UUID, attach to all log lines)
- Update ADR-005 to reflect chat service re-merge
- Document the extraction criteria for when a module should become a service

---

## 2. Security (B-)

> **Note**: A dedicated security audit was performed alongside this architecture review.
> The security grade has been adjusted from B to B- based on concrete vulnerability findings.

### Strengths

**Authentication Architecture**: Dual auth (JWT cookies + API tokens with `cmc_` prefix) is well-implemented. Key decisions are correct:

- httpOnly cookies for browser sessions (XSS-resistant)
- No query parameter auth (tokens in URLs leak via referer, logs)
- Separate access/refresh token validation
- API tokens are SHA-256 hashed at rest with prefix-based lookup
- Scoped API tokens with `requireScope()` middleware

**Password Security**: Double-hash architecture (client SHA-256 + server Argon2id) with proper parameters (64MB memory, 3 iterations, parallelism 4). This is defense-in-depth done right.

**Security Headers**: Comprehensive OWASP headers including CSP, HSTS (production-only), X-Frame-Options, Permissions-Policy for camera/mic.

**Route Security Manifest**: The `route-security.ts` file with 150+ route policies and a CI validation script (`validate-route-security.ts`) is exceptional. Every route has documented auth, authorization, and scope requirements.

**CSRF Protection**: Present via `platform/csrf.ts`.

**Body Size Limits**: 1MB default, 25MB for file uploads, 8MB for icons. WebSocket messages capped at 256KB.

**Passed Security Checks**:

- All database queries use Drizzle ORM parameterized queries (no raw SQL interpolation)
- API token hash comparison uses `crypto.timingSafeEqual`
- WebSocket origin validation enforced before upgrade
- JWT secret requires explicit production configuration
- CORS origin validated against explicit allowlist (no wildcard)
- Refresh token path-scoped to `/api/v1/auth`
- `pnpm audit` returns zero vulnerabilities across 771 dependencies

### Vulnerability Findings

#### CRITICAL

**VULN-001: Tokens Leaked in API Response Body** (CVSS ~8.8)

- **Location**: `modules/auth/routes.ts:144-149, :237-241, :290-295`
- Login, verify-email, and refresh endpoints return raw `accessToken` and `refreshToken` in the JSON response body (with a TODO comment to remove them). Any JavaScript on the page — including third-party scripts, browser extensions, or XSS payloads — can read the `tokens` field, completely bypassing the security purpose of httpOnly cookies.
- **Fix**: Remove the `tokens` property from all three response bodies immediately.

**VULN-003: File Attachment Ownership Not Verified (BOLA)** (CVSS ~7.1)

- **Location**: `modules/files/service.ts:393-415` (called from `modules/messages/service.ts:308-314`)
- `linkFilesToMessage` accepts `fileIds` with no check that files were uploaded by the message author. User B can attach User A's uploaded files to their own messages.
- **Fix**: Add an uploader ownership check (`eq(files.uploaderId, authorId)` + `isNull(files.messageId)`) before linking.

#### HIGH

**VULN-005: SSRF — Incomplete IP Block List in Link Previews** (CVSS ~8.8 in cloud)

- **Location**: `modules/messages/link-preview-service.ts:17-25`
- Missing `169.254.x.x` (AWS/GCP/Azure metadata endpoints), `100.64.x.x` (CGNAT), IPv6 unique-local ranges. An attacker controlling message content can trigger fetches to cloud metadata endpoints to steal credentials.
- **Fix**: Extend `BLOCKED_PATTERNS` and add post-DNS-resolution IP validation.

**VULN-002: Race Condition in Rate Limiter** (CVSS ~5.3)

- **Location**: `platform/redis.ts:97-103, :139-143`
- Non-atomic `INCR` + `EXPIRE` sequence. Under concurrent requests, the key can lose its TTL and grow unbounded (permanently rate-limiting an IP), or the window can be repeatedly extended.
- **Fix**: Replace with atomic Lua script: `INCR` + conditional `EXPIRE` in a single `redis.eval()`.

**VULN-006: Body Size Limit Bypassed by Chunked Transfer** (CVSS ~7.5)

- **Location**: `platform/body-limit.ts:41-57`
- Only checks `Content-Length` header. Chunked requests have no `Content-Length`, so arbitrarily large bodies can be streamed to any endpoint, causing memory exhaustion.
- **Fix**: Use Hono's built-in `bodyLimit` middleware which wraps the request stream.

**VULN-007: IP Spoofing in Rate Limiter** (CVSS ~7.5)

- **Location**: `modules/auth/routes.ts:55-67`
- `getClientIp()` trusts `X-Forwarded-For` unconditionally. Attackers can cycle through forged IPs to bypass rate limits on login/registration entirely.
- **Fix**: Only trust proxy headers when `TRUST_PROXY=true` env var is set; otherwise use actual connection IP.

#### MEDIUM

**VULN-008: GenUI Components Bypass Zod Validation** (CVSS ~4.3)

- **Location**: `modules/messages/routes.ts:82-83, :151-152`
- The `components` field is absent from the Zod schema. Routes call `c.req.json()` a second time to extract it, bypassing schema enforcement.
- **Fix**: Add `components: z.unknown().optional()` to the Zod schema; use `c.req.valid("json")` exclusively.

**VULN-012: No WebSocket Message Rate Limiting** (CVSS ~5.3)

- **Location**: `ws/websocket-handler.ts:210-551`
- No per-connection or per-user rate limit on WebSocket message frequency. An authenticated user can flood `message:send`, `reaction:add`, or `typing:start` events.
- **Fix**: Add per-user in-memory token bucket (e.g., 50 messages/10s) at the handler entry point.

**VULN-013: Auth Gate Defaults to "warn" in Development** (CVSS ~4.0)

- **Location**: `platform/auth-gate.ts:44-46`
- Routes that forget `authMiddleware` silently pass in development, masking auth bugs.
- **Fix**: Default to "enforce" in all non-development environments.

#### LOW / INFORMATIONAL

- **VULN-009**: Admin search endpoints have no `.max()` on search query strings — potential for expensive LIKE patterns
- **VULN-010**: Avatar endpoint (`/avatars/:userId`) doesn't validate UUID format, enabling user existence enumeration
- **VULN-011**: Link preview Redis cache key uses raw URL (no length bound, no hashing)
- **VULN-014**: S3 client falls back to default credentials (`commune/commune123`) when env vars are missing — risky if `NODE_ENV` is misconfigured in production
- **INFO-001**: Client-side SHA-256 becomes the effective credential if intercepted (documented trade-off in ADR-006, mitigated by HSTS)
- **INFO-004**: Several `console.log`/`console.error` calls bypass structured logger
- **INFO-005**: CSRF comparison doesn't use `crypto.timingSafeEqual` (low practical impact)

### Recommendations (Priority Order)

1. **Critical**: Remove `tokens` from login/verify-email/refresh response bodies (VULN-001)
2. **Critical**: Add file uploader ownership verification (VULN-003)
3. **High**: Add `169.254.x.x` and CGNAT ranges to SSRF block list (VULN-005)
4. **High**: Replace INCR+EXPIRE with atomic Lua script in rate limiter (VULN-002)
5. **High**: Replace custom body-limit with Hono's built-in streaming-aware middleware (VULN-006)
6. **High**: Gate proxy header trust on `TRUST_PROXY` env var (VULN-007)
7. **Medium**: Add `components` to Zod schema; eliminate double `c.req.json()` (VULN-008)
8. **Medium**: Add per-user WebSocket message rate limiting (VULN-012)
9. **Medium**: Default auth gate to "enforce" in non-development environments (VULN-013)
10. **Low**: Add `.max()` to admin search query params, UUID validation on avatar route

---

## 3. Scalability (C+)

### Critical Limitation: Single-Process Architecture

The connection manager uses in-memory `Map` objects:

```typescript
// connection-manager.ts
const connections = new Map<string, UserConnection>(); // userId -> connection
const serverUsers = new Map<string, Set<string>>(); // serverId -> userIds
const channelUsers = new Map<string, Set<string>>(); // channelId -> userIds
const serverSubscriptions = new Map<string, () => void>(); // serverId -> unsubscribe
```

This means **Commune cannot horizontally scale the gateway**. All WebSocket connections must terminate on a single process. This works for self-hosted deployments up to ~5,000-10,000 concurrent connections (Bun handles this well), but is a hard ceiling.

For context: Discord hit this wall at ~2,000 concurrent connections per gateway shard and built a sharding system. Slack had similar growing pains.

**Impact**: For a self-hosted product, this is acceptable in the medium term. Most self-hosted communities have <1,000 concurrent users. But the architecture should document this limitation and have a plan.

### Database Query Patterns

**Good**: Permission projection tables (`member_server_permissions`, `member_channel_permissions`) provide O(1) permission lookups instead of the typical role-aggregation join storm. This is a pattern Discord adopted years after launch.

**Concern: N+1 in Message Loading**: The `createMessage` function makes sequential queries:

1. `getChannelWithServer()` - channel lookup
2. `checkChannelPerm()` - permission check (may hit projection table)
3. `db.query.users.findFirst()` - author lookup
4. `fetchPreviewsForMessage()` - external HTTP calls for link previews
5. `extractAndResolveMentions()` - username resolution with join
6. `db.insert(messages)` - message insert

Steps 3 and 5 could be parallelized. Step 4 (link preview fetching) happens synchronously during message creation, adding latency. Slack and Discord both process link previews asynchronously and update the message after the fact.

**Request Cache**: The `AsyncLocalStorage`-based request cache (`request-cache.ts`) is a smart pattern that deduplicates permission queries within a single request. This prevents the common "check same permission 3 times in one handler" problem.

### Redis Pub/Sub Scalability

**Single Channel per Server**: All events for a server go through `server:{serverId}:messages`. This means a server with 10,000 members and 500 channels still uses a single Redis channel. Redis pub/sub is fire-and-forget — if the subscriber is slow, messages are dropped.

**Fan-out Concern (ARCH-002)**: `broadcastToChannel` creates one `Promise` per user in the server via `getCachedViewableChannels`. For a server with 1,000 online users, every message creates 1,000 promises (even with the 30s cache, this is 1,000 `.then()` chains per event). **Fix**: Pre-compute viewable channel sets on connect/permission-change; add a `hasOverrides` fast-path flag per channel to skip per-user checks when all members can see the channel.

**DM Events (ARCH-010)**: Each connected user gets a dedicated Redis subscription to `dm:user:{userId}`. With 10K users, that's 10K `SUBSCRIBE` commands on a single subscriber client. Group DM publishing is also sequential (`publishToUsers` loops and awaits `redis.publish` per user). **Fix**: Use Redis pipeline for group DM publishing. At higher scale, consider `PSUBSCRIBE dm:user:*` or shard-based DM channels.

### Performance Hotspots

**Presigned S3 URLs (ARCH-003)**: `fileToAttachment()` calls `getSignedUrl()` per attachment per request. A page of 50 messages with 2 attachments each = 150+ HMAC-SHA256 operations. Presigned URLs are valid for 1 hour but never cached. **Fix**: Cache presigned URLs in a `Map<s3Key, { url, expiresAt }>` with 50-minute TTL.

**Hybrid Search Double Query (ARCH-004)**: `hybridSearch` runs the full CTE (keyword + semantic vector distance) twice — once for results, once for count. The `<=>` distance computation is CPU-intensive. **Fix**: Use `COUNT(*) OVER()` window function to compute count alongside results, or use `limit + 1` pattern (already used in `getMessages`).

**Missing Vector Index (ARCH-005)**: The `embeddings` table has no HNSW or IVFFlat index on the `embedding` column. Without it, pgvector does O(n) sequential scans for every similarity query. **Fix**: Add `CREATE INDEX idx_embeddings_vector ON embeddings USING hnsw (embedding vector_cosine_ops)`.

**File Upload Memory Buffering (ARCH-006)**: `Buffer.from(await file.arrayBuffer())` reads entire files (up to 25MB) into memory. 10 concurrent 25MB uploads = 250MB buffer allocations. **Fix**: Use `@aws-sdk/lib-storage` `Upload` with streaming, or pipe `file.stream()` directly.

**Embedding Worker In-Process (ARCH-007)**: `startEmbeddingWorker()` runs on the gateway's event loop, competing with WebSocket handling for CPU time. Under heavy embedding load, this causes latency spikes for real-time delivery. **Fix**: Run as separate process or use Bun's `Worker` API.

**No Application-Level Caching for Hot Data (ARCH-008)**: Channel-to-server mapping, membership checks, and actor profiles are fetched from DB on every operation with no caching beyond the request-scoped cache. **Fix**: LRU cache for channel-server mapping (effectively immutable), 60s cache for membership checks, 5-minute cache for actor profiles.

**No Connection Limit (ARCH-004b)**: The gateway accepts unlimited WebSocket connections with no configured maximum. Under a connection flood, memory exhaustion is possible. **Fix**: Add a configurable connection counter with a hard cap via env var.

### Implementation Status (2026-03-16)

| Finding                           | Status              | Details                                                       |
| --------------------------------- | ------------------- | ------------------------------------------------------------- |
| ARCH-002 (Presigned URL cache)    | **Implemented**     | 50-min TTL cache in `platform/s3.ts`                          |
| ARCH-003 (Double search query)    | **Implemented**     | `COUNT(*) OVER()` window function in `search/service.ts`      |
| ARCH-004a (Override fast-path)    | **Implemented**     | `channelHasOverrides` cache in `connection-manager.ts`        |
| ARCH-004b (Connection limit)      | **Implemented**     | `MAX_WS_CONNECTIONS` env var, default 10,000                  |
| ARCH-005 (Vector index)           | **Already existed** | HNSW index in migration 0039; Drizzle just doesn't declare it |
| ARCH-006 (File upload streaming)  | Deferred            | Low priority; 25MB cap limits blast radius                    |
| ARCH-007 (Embedding worker)       | Deferred            | Needs load testing to confirm event loop contention           |
| ARCH-008 (Hot data caching)       | **Implemented**     | LRU cache for channel-server mapping in `data-helpers.ts`     |
| ARCH-010 (Parallel DM publishing) | **Implemented**     | `Promise.all` in `dm-pubsub.ts`                               |

### Recommendations

- **Critical**: Document the single-process scaling ceiling with horizontal scaling plan
- ~~**High**: Cache presigned S3 URLs (ARCH-003)~~ — **Done**
- **High**: Add vector index on embeddings table (ARCH-005) — **Already exists** (migration 0039)
- ~~**High**: Pre-compute channel visibility sets to eliminate per-event promise storms (ARCH-002)~~ — **Done** (override fast-path)
- **Medium**: Move embedding worker out of gateway process (ARCH-007) — Deferred
- ~~**Medium**: Eliminate double search query with window functions (ARCH-004)~~ — **Done**
- ~~**Medium**: Add connection limit (ARCH-004b)~~ — **Done**
- ~~**Medium**: Cache hot data (channel-server mapping, membership, actor profiles) (ARCH-008)~~ — **Done**
- ~~**Low**: Use Redis pipeline for group DM publishing (ARCH-010)~~ — **Done** (Promise.all)
- **Low**: Stream file uploads instead of buffering (ARCH-006) — Deferred

---

## 4. Data Model (A-)

### Strengths

**Actor Unification (F048)**: The rename from `users` to `actors` with `actorType` discriminator is architecturally sound. It allows agents, webhooks, and system accounts to share the same identity model. The separation of `user_credentials` for human-specific auth data is clean.

**Permission Bitmap System**: Using BigInt with 23 permission bits and the projection table pattern is sophisticated:

- Bitwise `(basePermissions & ~deny) | allow` for channel overrides
- Role hierarchy by position
- ADMINISTRATOR flag bypasses all checks

This matches Discord's permission model closely and scales well.

**JSONB for GenUI Components**: Using `jsonb` for the `components` field in messages (ADR-010) is the right call. Schema-free evolution for a rapidly iterating feature area beats rigid relational columns.

**pgvector for Semantic Search**: The embedding table with 768-dimensional vectors is well-designed for semantic search. Using Ollama locally keeps the self-hosted promise. **However**: the HNSW index on the vector column is missing from the schema (ARCH-005) — currently performing O(n) sequential scans.

### Concerns

**40 Migrations Without Squashing**: 41 migration files is manageable but approaching the point where fresh installs take unnecessarily long. Consider squashing to a baseline.

**Missing Indexes on Hot Paths**:

- `messages` table: The `channelId` filter with `createdAt` ordering is the most common query pattern. A composite index `(channelId, createdAt)` would help, but I couldn't confirm its existence from the schema definition alone.
- `dm_messages`: Same pattern for DM message pagination.

**No Soft Delete for Messages at DB Level**: Messages use `deletedAt` timestamp (application-level soft delete), but there's no database-level partition or archival strategy for old messages. For self-hosted deployments running years, the messages table will grow unbounded.

### Recommendations

- Verify composite indexes exist for `(channelId, createdAt)` on messages
- Plan migration squashing at a natural milestone
- Document a message archival strategy for long-running deployments

---

## 5. Real-Time Infrastructure (B+)

### Strengths

**Single Subscription per Server**: The connection manager correctly maintains one Redis subscription per server (not per user), preventing subscription explosion:

```typescript
// One subscription pair is shared by all connected users in that server
const serverSubscriptions = new Map<string, () => void>();
```

**Channel-Level Permission Filtering**: Messages from Redis pub/sub are filtered per-recipient based on channel view permissions before delivery. This prevents information leakage for private channels.

**Graceful Shutdown**: The `graceful-shutdown.ts` implements proper cleanup: drain connections, unsubscribe Redis, close DB pool, with a 30-second grace period.

**WebSocket Lifecycle Management**: Clean connection lifecycle with automatic Bun ping/pong (60s idle timeout), proper cleanup on disconnect (typing, voice, presence, Redis unsubscribe).

**Nonce-Based Deduplication**: Messages include an optional `nonce` field for client-side deduplication, preventing double-sends on reconnect.

### Concerns

**No Message Ordering Guarantee**: Redis pub/sub doesn't guarantee ordering across multiple publishers. If two users send messages simultaneously, different recipients could see them in different orders. For a chat app, this is usually acceptable but should be documented.

**No Offline Message Queue**: If a user disconnects and reconnects, they miss all messages sent during the disconnection window. The client must fetch via REST API on reconnect. This is standard (Discord does the same), but there's no mechanism to tell the client "you missed N messages in channels X, Y, Z" on reconnect.

**Typing Indicator Implementation**: Typing state uses Redis with 10-second TTL, which is correct. However, typing events are broadcast to all server users, not just users viewing the specific channel. The `CHANNEL_SCOPED_TYPES` set includes `typing:update`, so it is channel-filtered — good.

### Recommendations

- Add a "missed events" summary on reconnect (channels with unread, approximate counts)
- Consider WebSocket compression (Bun supports `perMessageDeflate`) for bandwidth reduction

---

## 6. Testing & Quality (B)

### Strengths

**123 Test Files**: Good coverage across the codebase:

- Unit tests for services (`*.test.ts` co-located with source)
- Integration tests in `__integration__/` covering auth, channels, messages, reactions, threads, DMs, permissions, search, pins, presence, etc.
- Platform tests for middleware, health checks, WebSocket heartbeat, graceful shutdown, body limits

**Vitest**: Modern test runner with watch mode support. Separate configs for unit vs integration.

**Integration Test Coverage**: 20+ integration test files covering major API flows. The `global-setup.ts` suggests proper test database setup/teardown.

**CI Validation Scripts**: The lint pipeline includes:

- Route security manifest validation
- API documentation validation
- Frontend API call validation
- CSS lint via custom Stylelint plugin

### Concerns

**No Load/Stress Testing**: No tooling for WebSocket load testing (k6, Artillery). For a real-time app, understanding message delivery latency under load is critical.

**No E2E WebSocket Tests**: Integration tests appear to test REST endpoints. The WebSocket handler tests (`websocket-handler.test.ts`, `connection-manager.test.ts`) are unit-level. There's no end-to-end test that opens a WebSocket, sends a message, and verifies delivery to another connected client.

**Missing Test for Permission Edge Cases**: The permission system is complex (bitmasks, overrides, global admin bypass). While `permissions.test.ts` and `permissions-projection.test.ts` exist, the interaction between channel overrides, role hierarchy, and global admin across WebSocket event delivery needs dedicated integration tests.

### Recommendations

- Add WebSocket integration tests (connect, send, verify delivery)
- Add k6 or Artillery load test scripts for benchmarking message throughput
- Add permission edge case tests (channel override + role change + WebSocket delivery)

---

## 7. Tooling & Developer Experience (A)

### Strengths

**Monorepo with Turborepo**: Correct choice for this scale. Shared types, atomic deploys, consistent tooling.

**pnpm**: Fast, disk-efficient package manager. Workspace protocol for internal deps.

**Bun Runtime**: Using Bun for the gateway gives ~2-3x better WebSocket performance vs Node.js. The `Bun.serve` WebSocket handler is lower-overhead than ws/socket.io.

**Drizzle ORM**: Type-safe queries without the overhead of Prisma's query engine. Generates clean SQL.

**Comprehensive Scripts**: `db:generate`, `db:migrate`, `db:studio`, `db:admin`, `db:dump-schema`, `security`, `audit` — all the operational scripts a self-hosted product needs.

**Husky + Pre-commit**: Enforces quality gates before commit.

**Custom Stylelint Plugin**: `@commune/stylelint-plugin-commune` — dedicated CSS linting for design system compliance.

### Minor Concerns

**No Docker Compose for Full Stack Dev**: `docker-compose up -d` starts PostgreSQL + Redis + LiveKit, but the gateway and web app run outside Docker. A `docker-compose.dev.yml` for full-stack containerized development would help contributors.

**No Database Seeding**: No seed script for development data. New developers get an empty database.

---

## 8. Agent Integration Architecture (B+)

This is Commune's differentiator. The agent architecture is well-thought-out:

### Strengths

- **Unified Actor Model**: Agents share the `actors` table with humans, getting first-class identity (username, avatar, presence)
- **API Token Auth**: Agents authenticate via scoped `cmc_` tokens with WebSocket support (`ws:connect` scope)
- **Agent Memory**: Persistent key-value storage per agent (`agent_memory` table)
- **Artifacts**: Agent-produced content stored separately with versioning
- **GenUI (Component Messages)**: JSONB-stored interactive UI components in messages, validated via Zod
- **Message Streaming**: SSE-based streaming for agent responses with real-time content updates via Redis pub/sub
- **Activity Events**: Per-agent activity feed for observability

### Concerns

- **No Agent Sandboxing for Message Content**: Agents can send any message content including components. There's no server-side validation that agent-sent components are within the agent's authorized component set.
- **No Agent Rate Limits**: Agents share the same rate limits as humans. A misbehaving agent could flood a channel. Agent-specific rate limits (configurable per-agent) would be valuable.
- **QuickJS Plugin Sandbox**: ADR-008 documents using QuickJS for plugin sandboxing, but the implementation status is unclear from the current codebase.

---

## 9. Comparison to Industry Standards

| Aspect            | Commune                    | Discord                   | Slack               | Assessment               |
| ----------------- | -------------------------- | ------------------------- | ------------------- | ------------------------ |
| Auth              | JWT + API tokens           | OAuth2 + bot tokens       | OAuth2 + bot tokens | Comparable               |
| Permissions       | BigInt bitmap + projection | BigInt bitmap + computed  | Workspace roles     | Above average            |
| Real-time         | Redis pub/sub              | Gateway sharding + Erlang | WebSocket + Kafka   | Adequate for scale       |
| Message delivery  | Single-process broadcast   | Sharded gateway fleet     | Async event system  | Ceiling ~10k connections |
| Search            | pgvector semantic          | Elasticsearch             | Elasticsearch       | Innovative (semantic)    |
| Agent integration | First-class actors         | Bot users (separate)      | App framework       | Ahead of curve           |
| Plugin system     | QuickJS sandbox            | N/A                       | App framework       | Early stage              |
| File storage      | S3-compatible              | CDN + GCS                 | S3 + CDN            | Good                     |

---

## 10. Priority Action Items

### Must-Do (Before Production)

1. **VULN-001: Remove tokens from auth response bodies** — raw JWTs in response body defeat httpOnly cookie security
2. **VULN-003: Add file ownership verification** — BOLA vulnerability allows cross-user file attachment
3. **VULN-005: Fix SSRF IP block list** — missing 169.254.x.x enables cloud metadata credential theft
4. **VULN-002: Make rate limiter atomic** — race condition allows bypass or permanent lockout
5. **VULN-006: Fix body size limit for chunked requests** — memory exhaustion via streaming bodies
6. **VULN-007: Gate proxy header trust** — forged X-Forwarded-For bypasses all rate limits
7. **Add request correlation IDs** — essential for debugging real-time message delivery issues

### Should-Do (Next Quarter)

8. **VULN-012: Add WebSocket rate limiting** — prevents abuse from malicious clients and misbehaving agents
9. **VULN-008: Fix GenUI component Zod validation bypass** — components bypass schema enforcement
10. **Move link preview fetching to background** — removes external HTTP latency from message send path
11. **Add WebSocket integration tests** — verify end-to-end message delivery
12. **Document horizontal scaling plan** — even if not implemented, the path should be clear
13. **Add load testing infrastructure** — k6/Artillery scripts for WebSocket throughput benchmarks

### Nice-to-Have (Future)

14. **Migration squashing** — reduce fresh install time
15. **Redis Streams migration** — guaranteed delivery for critical events
16. **OpenTelemetry integration** — distributed tracing for complex flows

---

## Appendix: Architecture Strengths by Feature

| Feature                  | Implementation Quality | Notes                                         |
| ------------------------ | ---------------------- | --------------------------------------------- |
| F004 (Messaging)         | Excellent              | Clean service layer, proper permission checks |
| F005 (Roles/Permissions) | Excellent              | BitInt bitmaps, projection tables, hierarchy  |
| F006 (Voice)             | Good                   | LiveKit integration, proper state management  |
| F008 (Presence)          | Good                   | Privacy-aware broadcasting, idle detection    |
| F011 (Threads)           | Good                   | Proper thread-channel relationship            |
| F012 (Reactions)         | Good                   | Efficient summary aggregation                 |
| F013 (DMs)               | Good                   | Separate conversation model, per-user pub/sub |
| F015 (Link Previews)     | Adequate               | Synchronous fetching adds latency             |
| F017 (Audit Logs)        | Excellent              | Permission-filtered delivery, comprehensive   |
| F035 (Read State)        | Good                   | Per-channel tracking with unread counts       |
| F041 (Semantic Search)   | Good                   | pgvector with HNSW, Ollama embeddings         |
| F044 (GenUI)             | Good                   | JSONB storage, Zod validation                 |
| F045 (API Tokens)        | Excellent              | Hashed at rest, scoped, prefix-based lookup   |
| F047 (Permission System) | Excellent              | Projection tables, route security manifest    |
| F048 (Actor Model)       | Excellent              | Unified identity for humans and agents        |
