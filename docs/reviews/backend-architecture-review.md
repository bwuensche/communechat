# Backend Architecture Review: Commune Chat Platform

**Reviewer**: Senior Frontend/Backend Architect (10yr real-time chat experience)
**Date**: 2026-03-16
**Scope**: Backend architecture, tooling, real-time infrastructure, data model, security, scalability
**Codebase Size**: ~36,300 LoC gateway (non-test), 123 test files, 41 DB migrations

---

## Executive Summary

Commune is a well-architected self-hosted chat platform that demonstrates **production-quality patterns** in most areas. The codebase is remarkably mature for an agent-authored project, with thoughtful decisions around security, type safety, and real-time event delivery. However, there are several architectural gaps that would become critical at scale (1,000+ concurrent connections) and a few security patterns that need hardening.

**Overall Grade: B+**

| Dimension | Grade | Weight | Notes |
|-----------|-------|--------|-------|
| Architecture & Design | A- | 20% | Clean separation, well-documented ADRs |
| Security | B | 20% | Strong auth, some gaps in WS validation |
| Scalability | C+ | 15% | Single-process limitation is the elephant in the room |
| Data Model | A- | 15% | Thoughtful schema, good permission system |
| Real-time Infrastructure | B+ | 15% | Solid pub/sub, but scaling questions |
| Testing & Quality | B | 10% | Good integration tests, unit coverage gaps |
| Tooling & DX | A | 5% | Excellent monorepo setup, automation |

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

## 2. Security (B)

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

### Concerns

**WebSocket Rate Limiting Gap**: While REST endpoints have rate limiting (token bucket via Redis), WebSocket message processing has no rate limiting. A malicious client could send thousands of `message:send` events per second. The `handleActivityRecord` fire-and-forget call is the only per-message work, but the full handler chain runs for every message.

```typescript
// websocket-handler.ts line 260 - no rate check before dispatch
handleActivityRecord(userId).catch(/* ... */);
let response;
switch (data.type) { /* full processing */ }
```

**Channel Permission Cache Timing**: The 30-second TTL on `channelPermCache` in `connection-manager.ts` means a user who loses channel access can still receive messages for up to 30 seconds. For sensitive channels, this window may be too wide.

**Missing Input Sanitization for Content**: While Zod validates message structure, message `content` appears to pass through without server-side sanitization (relying on client-side DOMPurify). For a self-hosted platform where agents can send messages via API tokens, server-side content sanitization is important.

**Presence Privacy Data Leakage Risk**: The `allowedUserIds` array in presence events is stripped before forwarding to clients, which is correct. However, the filtering happens in memory and could be bypassed if a bug in the connection manager allows raw event passthrough.

**No Account Lockout**: The rate limiter for login (5/15min) prevents brute force at the network level, but there's no account-level lockout after N failed attempts. Combined accounts are vulnerable to distributed brute force across IPs.

### Recommendations

- **Critical**: Add per-connection WebSocket rate limiting (e.g., 30 messages/10s for `message:send`, higher for `typing`)
- **High**: Add server-side HTML/script sanitization for message content
- **Medium**: Reduce channel permission cache TTL to 5-10 seconds or implement instant invalidation via Redis pub/sub
- **Medium**: Add account lockout after N failed login attempts per account (not just per IP)
- **Low**: Add audit logging for WebSocket authentication failures

---

## 3. Scalability (C+)

### Critical Limitation: Single-Process Architecture

The connection manager uses in-memory `Map` objects:

```typescript
// connection-manager.ts
const connections = new Map<string, UserConnection>();    // userId -> connection
const serverUsers = new Map<string, Set<string>>();       // serverId -> userIds
const channelUsers = new Map<string, Set<string>>();      // channelId -> userIds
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

**Fan-out Concern**: When a message is sent, the `handleRedisEvent` in `connection-manager.ts` iterates all connected users in that server and checks channel permissions for each one (with 30s caching). For a server with 1,000 connected users, this means 1,000 cache lookups per message.

**DM Events**: DMs publish to individual `dm:user:{userId}` channels. For group DMs, events are published to each participant sequentially:

```typescript
// Sequential publish to each user's channel
for (const userId of userIds) {
  const channel = `dm:user:${userId}`;
  await redis.publish(channel, JSON.stringify(event));
}
```

This should use `Promise.all` or a Redis pipeline for group DMs with many participants.

### Recommendations

- **Document** the single-process scaling ceiling in architecture docs
- **Move link preview fetching to a background job** (publish placeholder, update asynchronously)
- **Parallelize** author lookup and mention resolution in `createMessage`
- **Use Redis pipeline** for multi-user DM event publishing
- **Consider** Redis Streams instead of pub/sub for guaranteed delivery in future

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

**pgvector for Semantic Search**: The embedding table with 768-dimensional vectors and HNSW indexing is well-designed for semantic search. Using Ollama locally keeps the self-hosted promise.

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

| Aspect | Commune | Discord | Slack | Assessment |
|--------|---------|---------|-------|-----------|
| Auth | JWT + API tokens | OAuth2 + bot tokens | OAuth2 + bot tokens | Comparable |
| Permissions | BigInt bitmap + projection | BigInt bitmap + computed | Workspace roles | Above average |
| Real-time | Redis pub/sub | Gateway sharding + Erlang | WebSocket + Kafka | Adequate for scale |
| Message delivery | Single-process broadcast | Sharded gateway fleet | Async event system | Ceiling ~10k connections |
| Search | pgvector semantic | Elasticsearch | Elasticsearch | Innovative (semantic) |
| Agent integration | First-class actors | Bot users (separate) | App framework | Ahead of curve |
| Plugin system | QuickJS sandbox | N/A | App framework | Early stage |
| File storage | S3-compatible | CDN + GCS | S3 + CDN | Good |

---

## 10. Priority Action Items

### Must-Do (Before Production)

1. **Add WebSocket rate limiting** — prevents abuse from malicious clients and misbehaving agents
2. **Add server-side content sanitization** — XSS protection can't rely solely on client-side DOMPurify
3. **Add request correlation IDs** — essential for debugging real-time message delivery issues

### Should-Do (Next Quarter)

4. **Move link preview fetching to background** — removes external HTTP latency from message send path
5. **Add WebSocket integration tests** — verify end-to-end message delivery
6. **Document horizontal scaling plan** — even if not implemented, the path should be clear
7. **Add load testing infrastructure** — k6/Artillery scripts for WebSocket throughput benchmarks

### Nice-to-Have (Future)

8. **Migration squashing** — reduce fresh install time
9. **Redis Streams migration** — guaranteed delivery for critical events
10. **OpenTelemetry integration** — distributed tracing for complex flows

---

## Appendix: Architecture Strengths by Feature

| Feature | Implementation Quality | Notes |
|---------|----------------------|-------|
| F004 (Messaging) | Excellent | Clean service layer, proper permission checks |
| F005 (Roles/Permissions) | Excellent | BitInt bitmaps, projection tables, hierarchy |
| F006 (Voice) | Good | LiveKit integration, proper state management |
| F008 (Presence) | Good | Privacy-aware broadcasting, idle detection |
| F011 (Threads) | Good | Proper thread-channel relationship |
| F012 (Reactions) | Good | Efficient summary aggregation |
| F013 (DMs) | Good | Separate conversation model, per-user pub/sub |
| F015 (Link Previews) | Adequate | Synchronous fetching adds latency |
| F017 (Audit Logs) | Excellent | Permission-filtered delivery, comprehensive |
| F035 (Read State) | Good | Per-channel tracking with unread counts |
| F041 (Semantic Search) | Good | pgvector with HNSW, Ollama embeddings |
| F044 (GenUI) | Good | JSONB storage, Zod validation |
| F045 (API Tokens) | Excellent | Hashed at rest, scoped, prefix-based lookup |
| F047 (Permission System) | Excellent | Projection tables, route security manifest |
| F048 (Actor Model) | Excellent | Unified identity for humans and agents |
