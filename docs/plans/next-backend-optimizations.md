# Next Backend Optimizations (Phase 1 & 3)

**Created**: 2026-03-15 | **Completed**: 2026-03-16 | **Status**: ✅ Complete

All three findings have been implemented. Phase 2 (connection pooling & type safety) was completed previously.

---

## 1. Request-Scoped Permission Caching + Missing DB Indexes

**Rating: 9.5/10** | **Effort: 6–8 hours** | **Category: Performance** | **Status: ✅ Done**

### Problem

Every route independently calls `getUserServerPermissions()` in `apps/gateway/src/platform/permissions.ts`, which joins 3 tables (members → memberRoles → memberServerPermissions). There are 74+ permission check sites across 18 route files. Within a single HTTP request, the same user+server permission check may run multiple times. Additionally, the `memberServerPermissions` table lacks a composite `(serverId, userId)` index, causing unnecessary scans on large servers.

### Impact

- Each message send triggers redundant permission DB queries
- Servers with 1000+ members see visible latency on permission checks
- Estimated **40–60% reduction in total DB queries** once fixed

### Implementation Approach

1. **Add Hono request-scoped cache middleware**: Cache `userId:serverId → permissions` within a single HTTP request using `c.set()`/`c.get()`. Invalidate only on mutation operations (role changes, channel overrides).

2. **Add missing database indexes** (new migration):

   ```sql
   CREATE INDEX idx_member_server_perms_server_user
     ON member_server_permissions (server_id, user_id);
   CREATE INDEX idx_member_channel_perms_user_channel
     ON member_channel_permissions (user_id, channel_id);
   CREATE INDEX idx_messages_channel_created_author
     ON messages (channel_id, created_at, author_id);
   ```

3. **Verify with EXPLAIN ANALYZE** on the permission lookup query before/after.

### Key Files

- `apps/gateway/src/platform/permissions.ts` — add caching layer
- `apps/gateway/src/platform/permissions-projection.ts` — verify projection freshness
- `packages/db/migrations/0040_*.sql` — new migration for indexes
- `packages/db/src/schema.ts` — add index definitions to match

### Risks

- Cache within a request is safe (no staleness across requests), but must not cache across requests
- Index creation on large tables may lock briefly — use `CREATE INDEX CONCURRENTLY` in production

### Implementation Notes (2026-03-16)

- Used `AsyncLocalStorage<Map<string, Promise>>` instead of Hono `c.set()`/`c.get()` — transparent to all call sites, works for both HTTP and WebSocket contexts
- Caches the Promise itself (not resolved value) for concurrent call dedup
- 2 of 3 proposed indexes already existed (added in migration 0032). The 3rd (messages 3-column composite) is marginal since `(channel_id, created_at)` already covers queries.
- Files: `request-cache.ts` (new), `permissions.ts` (4 functions wrapped), `index.ts` (middleware), `websocket-handler.ts` (WS scope)
- Tests: `request-cache.test.ts` (6 tests), `permissions-caching.test.ts` (9 regression tests)

---

## 2. Transaction Wrapping for Multi-Step Operations

**Rating: 8.5/10** | **Effort: 6–8 hours** | **Category: Data Integrity** | **Status: ✅ Done**

### Problem

Many operations that should be atomic are executed as separate DB calls:

| Operation               | Steps                                                        | Risk if partial failure                  |
| ----------------------- | ------------------------------------------------------------ | ---------------------------------------- |
| Create channel          | Insert channel + insert default category                     | Orphaned channel without category        |
| Join server             | Insert member + assign default role                          | Roleless member, broken permissions      |
| Send message with files | Insert message + link file records + queue embedding         | Orphaned files, missing embeddings       |
| Create server           | Insert server + create default channel + add owner as member | Partial server with no channels or owner |

### Impact

- Race conditions under concurrent load lead to inconsistent state
- Silent data corruption that accumulates over time
- Hard to diagnose — symptoms (missing role, orphaned file) appear far from the cause

### Implementation Approach

1. **Audit all multi-step operations** in `apps/gateway/src/modules/*/service.ts` — identify every function that makes 2+ DB writes.

2. **Wrap with `db.transaction()`**:

   ```typescript
   const result = await db.transaction(async (tx) => {
     const channel = await tx.insert(channels).values(data).returning();
     await tx.insert(categories).values({ channelId: channel[0].id, ... });
     return channel[0];
   });
   ```

3. **Add rollback tests** — verify that if step N fails, steps 1..N-1 are rolled back.

### Key Files

- `apps/gateway/src/modules/channels/service.ts` — `createChannel()`
- `apps/gateway/src/modules/servers/service.ts` — `createServer()`, `joinServer()`
- `apps/gateway/src/modules/messages/service.ts` — `createMessage()` (file linking + embedding)
- `apps/gateway/src/modules/roles/service.ts` — role assignment operations

### Risks

- Transactions hold connections longer — pair with Phase 2's pool config (max: 20) to avoid exhaustion
- Some fire-and-forget operations (embedding queue, pub/sub publish) should remain outside the transaction since they're not DB writes

### Implementation Notes (2026-03-16)

- Full audit found most multi-step operations were **already transactional** (createServer, joinServerViaInvite, reorderChannels, reorderRoles, updateMemberRoles, signup, createAgent, createPlatformUser).
- Only `createRole()` needed wrapping: position-shift UPDATE + role INSERT now in `db.transaction()`.
- Messages `createMessage` is single-write; file linking and embeddings are correctly fire-and-forget outside transactions.
- Tests: `roles/service.test.ts` updated with transaction verification test.

---

## 3. Fire-and-Forget Error Observability

**Rating: 8.0/10** | **Effort: 3–4 hours** | **Category: Observability** | **Status: ✅ Done**

### Problem

20+ background operations across the gateway use `.catch(() => {})`, silently swallowing all errors:

```typescript
// Current: errors vanish
agentStatusService.clearStatus(channelId, authorId).catch(() => {});
embeddingQueue.add(messageId).catch(() => {});
publishEvent(channel, event).catch(() => {});
```

When these fail, there's zero indication in logs. The system appears healthy but features silently degrade (agent status never clears, messages never get embedded for search, real-time updates don't propagate).

### Impact

- Production issues go unnoticed for days/weeks
- No metrics on background task failure rates
- Debugging requires adding logging, reproducing the issue, and redeploying — instead of reading existing logs

### Implementation Approach

1. **Create a `logBackgroundError` utility** in `apps/gateway/src/platform/`:

   ```typescript
   export function logBackgroundError(task: string) {
     return (err: unknown) => {
       logger.error({ task, err }, "Background task failed");
     };
   }
   ```

2. **Replace all `.catch(() => {})` calls**:

   ```typescript
   // After: errors are logged with context
   agentStatusService
     .clearStatus(channelId, authorId)
     .catch(logBackgroundError("agent-status-clear"));
   ```

3. **Search for all occurrences**: `grep -r "\.catch(() => {})" apps/gateway/src/` — currently ~20 sites.

4. **For critical operations (pub/sub publish, embedding queue), add retry logic**:
   ```typescript
   publishEvent(channel, event).catch(async (err) => {
     logger.warn({ err }, "Publish failed, retrying once");
     await publishEvent(channel, event).catch(
       logBackgroundError("publish-retry"),
     );
   });
   ```

### Key Files

- `apps/gateway/src/modules/messages/service.ts` — 5+ catch sites (embedding, agent status, reactions)
- `apps/gateway/src/modules/messages/routes.ts` — pub/sub publish catch sites
- `apps/gateway/src/modules/pins/routes.ts` — publish catch
- `apps/gateway/src/modules/threads/routes.ts` — publish catch
- All other route files with event publishing

### Risks

- Low risk — logging errors doesn't change behavior, only adds visibility
- Retry logic for pub/sub should be limited to 1 retry to avoid cascading failures

### Implementation Notes (2026-03-16)

- Created `logBackgroundError(task)` utility in `background-tasks.ts`
- Replaced all 7 `.catch(() => {})` sites across `messages/service.ts` (4 sites) and `agents/artifact-service.ts` (3 sites)
- Each catch now logs `[background] {task} failed:` with the error for observability
- Did not add retry logic for pub/sub — publish errors are already logged via existing `console.error` in the pub/sub module
- Tests: `background-tasks.test.ts` (3 tests)

---

## 4. DM N+1 Query Fix (Bonus Finding)

**Rating: 9.0/10** | **Effort: 2 hours** | **Category: Performance** | **Status: ✅ Done**

### Problem

`findOrCreateDM()` queried all conversation IDs for a user, then looped through each one doing 2 queries per conversation (fetch conversation + check target participant). For a user in 50 DM conversations, this caused ~100 queries.

`getUserConversations()` called `buildConversationPreview()` per conversation, each doing 2 queries (fetch participants + unread count). For 50 conversations, this caused ~100 queries.

`createConversation()` double-fetched participants — once for the return value and once for the broadcast preview.

### Implementation

- **findOrCreateDM**: Replaced N+1 loop with single SQL join: `dmParticipants → dmConversations (non-group) → dp2 (target user)`. Queries: 100 → 1.
- **getUserConversations**: Batch-loaded all participants in one query, batch-computed unread counts in one query. Queries: 2N → 2.
- **createConversation**: Reused `buildConversationWithParticipants` data for the preview instead of re-querying. Queries: 2 → 1.
- Tests: `dms/service.test.ts` (13 tests) — verifies join-based lookup, input validation, access control.
