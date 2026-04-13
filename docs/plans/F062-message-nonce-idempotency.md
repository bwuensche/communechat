# Plan: F062 - Message Nonce Idempotency

**Author**: Claude | **Created**: 2026-04-13 | **Status**: Completed

## Overview

Close the latent nonce-dedup bug in Commune's channel and DM message POST paths by adding a dedicated `message_nonces` table, making `createMessage`/`sendDMMessage` idempotent on retry (201 with the original row), and wiring a daily TTL cleanup job. Unlocks future write-path retry work and closes the F061 HIGH-1 landmine in the OpenClaw plugin outbound path.

## Prerequisites

- [ ] Read feature spec: [docs/features/f062-message-nonce-idempotency.md](../features/f062-message-nonce-idempotency.md)
- [ ] Read relevant architecture: [docs/architecture/components/backend.md](../architecture/components/backend.md), [docs/architecture/data-model/messaging.md](../architecture/data-model/messaging.md), [docs/architecture/data-model/dm.md](../architecture/data-model/dm.md)
- [ ] Check [LEARNINGS.md](../../LEARNINGS.md) — especially L033 (cursor precision) which is unrelated but in the same neighborhood
- [ ] Read F061 spec at [docs/features/f061-pre-launch-hardening.md](../features/f061-pre-launch-hardening.md) to understand the plugin-side landmine this feature closes
- [ ] Verify next migration number is 0046 by listing `packages/db/migrations/`
- [ ] Verify next feature ID is F063 in `BACKLOG.md` after reserving F062

## Approach

### Option A: Separate `message_nonces` dedup table (Recommended)

**Description**: A new table stores `(scope_type, scope_id, author_id, nonce, message_id, created_at)` rows. The main `messages` and `dm_messages` tables are untouched. Inserts become a transaction that writes both the message row and the nonce row, with unique-constraint-based race resolution. TTL cleanup is a single DELETE against the dedup table.

**Pros**:

- Main messages/dm_messages tables stay completely untouched — no column change, no schema migration on a 100M+-row table
- TTL cleanup is clean: one DELETE on one table, no row rewrites in the hot tables
- Rollback is trivial: `DROP TABLE message_nonces`. Existing messages are unaffected
- Avoids partial unique indexes (some query planners handle them awkwardly)
- Clean separation between "message content storage" and "message delivery dedup metadata" — easier to reason about and evolve independently
- The polymorphic `scope_type` enum naturally extends if we ever add a third message-producing path (e.g. webhooks, bot SDK)

**Cons**:

- One extra INSERT per message (small hot-path cost, ~0.5ms local Postgres)
- Polymorphic `message_id` cannot be a foreign key — cleanup job must handle orphaned rows manually
- Extra round-trip on conflict to re-read the stored message row
- More code than a nullable column + partial unique index (but only marginally — ~60 LOC for the helper and service call sites)

**Effort**: M (3-4 days of focused work)

### Option B: Nullable `nonce` column on `messages` / `dm_messages`

**Description**: Add a `nonce varchar(64)` column to each messages table with a partial unique index `(channel_id, author_id, nonce) WHERE nonce IS NOT NULL`.

**Pros**:

- Slightly less code
- No polymorphic `message_id` — real FK relationships
- Simpler cleanup (UPDATE SET nonce = NULL WHERE created_at < cutoff)

**Cons**:

- Touches the hot messages table with a new column — must be rolled out carefully on a table that could be 100M+ rows
- Partial unique index adds complexity around NULL semantics
- Cleanup UPDATE rewrites rows in the hot table
- TTL model is less clean ("I want to drop old nonces, not null them out")

**Why not chosen**: The user's scoping decision explicitly prefers the separate-table approach for the cleaner operational story and the trivial rollback path. Option B was the initial recommendation; Option A is better for the long term.

## Implementation Steps

### Phase 0: Discovery + scaffolding (~45 minutes)

1. [x] Confirm no other code path inserts into `messages` or `dm_messages` outside of `createMessage` / `sendDMMessage` — specifically check webhooks ingest, SSE stream processor, and agent-status service
   - **Files**: `apps/gateway/src/modules/webhooks/ingest-service.ts`, `apps/gateway/src/modules/messages/sse-stream-processor.ts`, `apps/gateway/src/modules/messages/agent-status-service.ts`
   - **Finding**: grep for `.insert(messages)` and `.insert(dmMessages)` found **4 production insert sites** (the spec initially said 2):
     - `modules/messages/service.ts:349` — channel messages (known)
     - `modules/dms/service.ts:675` — DM messages (known)
     - `modules/threads/service.ts:265` — `createThread` first-reply insert (new)
     - `modules/threads/service.ts:388` — `replyInThread` insert (new)
   - **Finding**: both thread paths already accept and plumb `nonce` through to the pub/sub broadcast (`publishThreadCreated`/`publishThreadReply` at `threads/service.ts:127-161`). Same half-wired pattern as DMs.
   - **Finding**: webhooks at `modules/webhooks/ingest-service.ts:146` and `modules/webhooks/service.ts:488` both call into `createMessage` and therefore inherit the channel-scope dedup automatically. No separate webhook wiring needed.
   - **Decision**: expand F062 scope to include thread replies under a new `scope_type="thread"`. `createThread` itself is deferred to F063 because its first-reply nonce would need to dedupe by `(parentMessageId, author, nonce)` BEFORE the thread row exists — a different scope model than the other three paths. Documented in the feature spec acceptance criteria.

2. [ ] Grep the web client for any other use of the `nonce` field beyond the optimistic-UI path we already know about
   - **Files**: `apps/web/src/stores/messages.ts`, `apps/web/src/lib/rpc.ts`
   - **Why**: to make sure the new server behavior (201 with original row on retry) doesn't confuse any existing client assumption

3. [ ] Generate test scaffold files
   - **Files**:
     - `apps/gateway/src/platform/nonceDedup.test.ts`
     - `apps/gateway/src/__integration__/f062-nonce-dedup.test.ts`
     - `apps/gateway/src/jobs/cleanup-old-message-nonces.test.ts`
   - **Details**: failing tests matching the feature spec acceptance criteria. Lead owns these; agents make them pass

### Phase 1: Database & types (~1 hour)

4. [ ] Migration 0046 — create `message_nonces` table
   - **Files**: `packages/db/migrations/0046_message_nonce_dedup.sql`, `packages/db/migrations/meta/_journal.json` (update both!)
   - **Details**: SQL from the feature spec's "Data Changes" section. Run `pnpm run validate-migrations` in `packages/db` to confirm the journal is consistent

5. [ ] Drizzle schema entry
   - **Files**: `packages/db/src/schema.ts`
   - **Details**: `messageNonces` export mirroring the SQL. Add to the barrel exports at the bottom of the file. Run `pnpm tsc --noEmit` in `packages/db` to confirm the types resolve

6. [ ] Shared types
   - **Files**: `packages/types/src/...` or local to the platform layer
   - **Details**: `MessageNonceScope = "channel" | "dm"`. Do NOT bleed this into the public `packages/types` API unless consumers need it — prefer `apps/gateway/src/platform/nonceDedup.ts` as the source of truth

### Phase 2: Platform helper (Lead-owned, ~2 hours)

7. [ ] Implement `apps/gateway/src/platform/nonceDedup.ts`
   - **Files**: new file
   - **Owner**: Lead (platform/ is lead-owned per `apps/gateway/CLAUDE.md`)
   - **Details**: exports `lookupMessageNonce(...)` and `insertMessageNonce(...)` per the feature spec's interface contract. Uses the drizzle `messageNonces` table. Returns discriminated-union results (`"hit" | "miss"`, `"inserted" | "raced"`) so callers can pattern-match cleanly. `insertMessageNonce` wraps the insert in a try/catch on the unique-constraint violation and returns `{ kind: "raced" }` — the caller then re-runs `lookupMessageNonce` to pick up the winner

8. [ ] Unit tests for `nonceDedup.ts`
   - **Files**: `apps/gateway/src/platform/nonceDedup.test.ts`
   - **Owner**: Lead
   - **Details**: happy path (miss → insert → subsequent lookup is hit), race path (two near-simultaneous inserts → one inserted, one raced), different scopes isolated (channel:X and dm:X with same nonce do not collide), different authors isolated. Use `packages/test-utils` DB fixtures for a real Postgres test

### Phase 3: Service layer (backend agent, ~3 hours)

9. [ ] Wire dedup into `messages/service.ts` `createMessage`
   - **Files**: `apps/gateway/src/modules/messages/service.ts`
   - **Owner**: backend agent
   - **Details**:
     1. Add optional `nonce?: string` parameter (last position to avoid breaking call sites that pass positional args)
     2. If `nonce` present, call `lookupMessageNonce({scopeType: "channel", scopeId: channelId, authorId, nonce})` BEFORE any of the expensive work (permission check, mention extraction, link previews). On hit: fetch the stored `messages` row via `message_id` and return it as the `MessageResult<MessageWithAuthor>`. On miss: proceed with the existing insert, then call `insertMessageNonce(...)`. Wrap the message insert + nonce insert in a single transaction. On nonce insert race, rollback and re-read via `lookupMessageNonce`
     3. On content mismatch in the hit path: compare the stored row's `content` against the incoming `content` (and any other provided fields). If different, log a structured warn via `getLogger()` with `{ nonce, storedHash: sha256(stored.content), incomingHash: sha256(incoming.content) }`. Return the stored row regardless — the caller's contract is "retry succeeded", not "diff accepted"
     4. Reuse the existing pub/sub broadcast path — the broadcast still carries the nonce as today so the web optimistic path is unaffected

10. [ ] Wire dedup into `dms/service.ts` `sendDMMessage`
    - **Files**: `apps/gateway/src/modules/dms/service.ts`
    - **Owner**: backend agent
    - **Details**: same pattern as step 9 but with `scopeType: "dm"`, `scopeId: conversationId`. The route already passes `nonce` through so no route change is needed on the DM side

11. [ ] Wire dedup into `threads/service.ts` `replyInThread`
    - **Files**: `apps/gateway/src/modules/threads/service.ts` (the `replyInThread` function around line 346, inserting around line 388)
    - **Owner**: backend agent
    - **Details**: same pattern as step 9 but with `scopeType: "thread"`, `scopeId: threadId`. The thread route `POST /api/v1/threads/:threadId/messages` already passes `nonce` through to the service (`threads/service.ts:346` parameter). No route change needed.
    - **Do NOT modify `createThread` in this step.** The first-reply insert at line 265 is deferred to F063 because its scope model is different (bootstrap problem — retrying createThread needs `(parentMessageId, author, nonce)` before the thread row exists). Keep `createThread`'s existing behavior unchanged in F062

12. [ ] Route change for channel messages
    - **Files**: `apps/gateway/src/modules/messages/routes.ts` (line 88 area)
    - **Owner**: backend agent
    - **Details**: add `nonce` to the arguments passed to `messageService.createMessage(...)`. This is a 1-line change. The pub/sub publish site on line 108 already forwards `nonce` to the broadcast — leave that untouched

### Phase 4: Cleanup job (Lead-owned, ~1.5 hours)

13. [ ] Implement `apps/gateway/src/jobs/cleanup-old-message-nonces.ts`
    - **Files**: new file
    - **Owner**: Lead (the job goes into `apps/gateway/src/jobs/` which is referenced from `src/index.ts`, a Lead-owned file)
    - **Details**: follows the exact shape of `apps/gateway/src/modules/admin/audit-service.ts:cleanupOldAuditLogs` or `apps/gateway/src/jobs/cleanup-deleted-servers.ts`. Exports `cleanupOldMessageNonces(retentionDays: number)` that:
      1. Rejects `retentionDays < 1` and logs an error
      2. Runs `DELETE FROM message_nonces WHERE created_at < NOW() - INTERVAL '${retentionDays} days'`
      3. Optionally runs a secondary pass to drop orphaned rows (where `message_id` no longer exists in either `messages` or `dm_messages`)
      4. Returns the number of rows deleted
      5. Increments the job metrics counter with label `job="cleanup-old-message-nonces"`
    - **Default retention**: 7 days (constant at top of file: `const DEFAULT_NONCE_RETENTION_DAYS = 7`)

14. [ ] Wire the job into the startup and interval scaffolding
    - **Files**: `apps/gateway/src/index.ts`
    - **Owner**: Lead
    - **Details**: follow the pattern at lines 340-361 for `cleanupOldAuditLogs` — add an import, a startup call, and a `setInterval` that runs daily (24h). Match the existing style exactly, including the metrics injection pattern

15. [ ] Unit + integration tests for the cleanup job
    - **Files**: `apps/gateway/src/jobs/cleanup-old-message-nonces.test.ts`
    - **Owner**: Lead
    - **Details**: inserts a mix of old and new nonce rows, runs the job, asserts only old rows are deleted. Also tests the retention-days validation (0 rejected, negative rejected). Also tests orphan cleanup (a nonce row whose `message_id` no longer exists is dropped)

### Phase 5: Plugin comment upgrade (~10 minutes)

16. [ ] Update the `ensureNonce` doc comment in the OpenClaw plugin
    - **Files**: `openclaw-commune/src/outbound.ts:36-67`
    - **Owner**: realtime agent (plugin is their domain) — or Lead if bundled into the verification pass
    - **Details**: replace the "do NOT ship retry" warning with a note that retry is now safe as of F062, provided the same nonce is reused on retry. Reference F062 in the comment. Keep the comment short — one paragraph max

### Phase 6: Verification + documentation (~1 hour)

17. [ ] Run `pnpm test`, `pnpm lint`, `pnpm tsc --noEmit` across all affected packages
    - **Details**: see "Manual Verification Procedure" below for the integration passes

18. [ ] Run `/feature-review F062` and address any grade-impacting findings
    - **Details**: target ≥ B. Security dimension must not have CRITICAL findings. Data integrity is a core check here

19. [ ] Run `/docs-touched` and update each listed doc
    - **Details**: expected touches: `docs/architecture/data-model/messaging.md` (new table), `docs/architecture/data-model/dm.md` (nonce flow for DMs), `docs/architecture/components/backend.md` (nonce dedup helper + cleanup job), `BACKLOG.md` (mark F062 done), `WHATS_NEW.md` (entry), `docs/features/f061-pre-launch-hardening.md` (cross-reference to F062 as the follow-up that closes the HIGH-1 landmine)

## Test Strategy (TDD)

Tests are the first implementation artifact per the repo convention.

### Test Scaffold Files

| File                                                             | Category                | Owner          |
| ---------------------------------------------------------------- | ----------------------- | -------------- |
| `apps/gateway/src/platform/nonceDedup.test.ts`                   | Functional (unit)       | Lead           |
| `apps/gateway/src/__integration__/f062-nonce-dedup.test.ts`      | Integration, Functional | Lead → backend |
| `apps/gateway/src/jobs/cleanup-old-message-nonces.test.ts`       | Functional, Performance | Lead           |
| `apps/gateway/src/modules/messages/service.test.ts`              | Functional (service)    | backend agent  |
| `apps/gateway/src/modules/dms/service.test.ts` (extend existing) | Functional (service)    | backend agent  |

### Test Categories Applied

- [x] **Functional**: happy path, retry-hit, content mismatch, different scope isolation, orphan cleanup
- [x] **Integration**: end-to-end POST + retry POST against a real Postgres, concurrent-race handling, web optimistic-UI still works
- [x] **Security**: nonce length limit enforced, SQL-injection via nonce not possible (drizzle parameterized), cross-author leak impossible
- [x] **Performance**: nonce lookup is O(index seek), insert is O(1), cleanup scan on 1M synthetic rows completes <100ms

### Key Test Cases

**Functional**:

- [ ] `lookupMessageNonce` returns `{kind: "miss"}` for a fresh (scope, author, nonce)
- [ ] `insertMessageNonce` returns `{kind: "inserted"}` on first insert
- [ ] Concurrent `insertMessageNonce` for the same key: one returns `"inserted"`, the other returns `"raced"`
- [ ] `createMessage(nonce)` with a new nonce: row appears in both `messages` and `message_nonces`
- [ ] `createMessage(nonce)` with an existing nonce: row count stays at 1 in both tables, response is 201 with the original `message.id`
- [ ] `createMessage(nonce)` with an existing nonce but different content: stored row wins, warn log emitted, row count stays at 1
- [ ] `createMessage()` without a nonce: row appears only in `messages`, NOT in `message_nonces`
- [ ] Same flow for `sendDMMessage`

**Integration** (requires running gateway + Postgres):

- [ ] Two POSTs with the same nonce, in sequence, return the same `message.id`
- [ ] Two POSTs with the same nonce, concurrent (via `Promise.all`), both return the same `message.id`
- [ ] POST with nonce, observe pub/sub broadcast contains the nonce (for web optimistic-UI reconciliation)

**Security**:

- [ ] Nonce > 64 chars → 400 via validator (no change to existing validator)
- [ ] User A posts with nonce "abc" → User B posts with nonce "abc" in the same channel → 2 distinct rows, scoped by author_id
- [ ] Nonce with SQL injection-like content `'; DROP TABLE messages; --` → stored as-is, no injection (drizzle parameterized query)

**Performance**:

- [ ] Cleanup scan on 1M synthetic nonce rows (half aged, half fresh) completes in <200ms and deletes exactly the aged rows
- [ ] POST with nonce adds < 2ms median latency vs POST without nonce on the happy path (measured against local Postgres)

### Agent Test Rules

- Agents receive their test file paths and must make pre-written tests pass
- Agents MAY add new tests for discovered edge cases
- Agents must NOT delete, comment out, or `.skip` any pre-written test
- GenUI, artifact, streaming, approval flow code is **forbidden for this feature** — if an agent thinks they need to touch those, escalate to Lead

## Manual Verification Procedure

1. `pnpm dev` — all services healthy per `docker-compose ps`
2. Log in via the web app as `chrometest@test.com`
3. **Web optimistic path unchanged**: open a channel, type a message, observe the optimistic row appear instantly, observe the server's broadcast replace it without a visible flicker
4. **Retry dedup (channel)** via curl:
   ```bash
   CSRF=$(grep csrf_token /tmp/cookies.txt | awk '{print $NF}')
   CHANNEL=77010d73-2583-49d9-a7f5-8cd2c40fff36
   NONCE=f062-manual-test-$(date +%s)
   # First POST
   curl -b /tmp/cookies.txt -X POST "http://localhost:3000/api/v1/channels/$CHANNEL/messages" \
     -H "Content-Type: application/json" -H "x-csrf-token: $CSRF" \
     -H "Origin: http://localhost:5173" \
     -d "{\"content\":\"f062 retry test\",\"nonce\":\"$NONCE\"}"
   # Second POST with same nonce → should return same message.id
   curl -b /tmp/cookies.txt -X POST "http://localhost:3000/api/v1/channels/$CHANNEL/messages" \
     -H "Content-Type: application/json" -H "x-csrf-token: $CSRF" \
     -H "Origin: http://localhost:5173" \
     -d "{\"content\":\"f062 retry test\",\"nonce\":\"$NONCE\"}"
   # Verify in DB
   docker exec commune-postgres psql -U commune -d commune -c \
     "SELECT COUNT(*) FROM messages WHERE content = 'f062 retry test';"
   # Expected: 1
   ```
5. **Content mismatch**: same `$NONCE`, change the content. Confirm the response is still the ORIGINAL row (201 with original content) and the gateway log contains a warn-level "nonce content mismatch" entry with the two hashes
6. **DM retry**: same pattern against a DM conversation
7. **Cleanup job on startup**: verify the structured info log "message nonces cleanup complete" appears on gateway startup with `rowsDeleted: 0`
8. **Cleanup job run**: manually insert 5 nonce rows with `created_at` 10 days ago, call `cleanupOldMessageNonces(7)` from a REPL or a one-off test harness, verify all 5 are deleted and recent rows are untouched

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [ ] `docs/features/f062-message-nonce-idempotency.md` — flip status through 🚧 → ✅
- [ ] `docs/features/f061-pre-launch-hardening.md` — add a cross-reference note that the HIGH-1 landmine is now closed by F062
- [ ] `docs/architecture/data-model/messaging.md` — new `message_nonces` table section
- [ ] `docs/architecture/data-model/dm.md` — note that DM dedup uses the same shared `message_nonces` table with `scope_type="dm"`
- [ ] `docs/architecture/components/backend.md` — add `nonceDedup.ts` helper, mention the cleanup job
- [ ] `BACKLOG.md` — mark F062 ✅ Done
- [ ] `WHATS_NEW.md` — entry: "Message idempotency (F062): retried POSTs now dedupe via a new `message_nonces` table and return the original row on 201. Closes the F061 plugin landmine; future write-path retry work is now safe"
- [ ] `openclaw-commune/src/outbound.ts` — update the `ensureNonce` doc comment (Phase 5)
- [ ] `openclaw-commune/docs/operator-f061-changes.md` — add a note in a new "Follow-ups after F061" section that F062 has shipped and outbound retries can now be safely reintroduced

## Risks & Mitigations

| Risk                                                                              | Impact | Likelihood | Mitigation                                                                                                              |
| --------------------------------------------------------------------------------- | ------ | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| Concurrent-race handling has an edge case that produces two `messages` rows       | H      | L          | Explicit concurrent-race integration test (Phase 3); transaction scope is tight; unique constraint is the ultimate gate |
| Cleanup job scans the entire table at 100M rows and times out                     | M      | L          | `created_at` index; batch DELETE via `LIMIT` + loop if scan exceeds a threshold                                         |
| Content-mismatch warning logs leak PII by including raw content                   | M      | M          | Log only `sha256(content)` hashes, not raw bodies. Reviewed in the Phase 3 code review                                  |
| An agent accidentally edits GenUI / artifact / streaming code                     | H      | L          | Forbidden files list in Agent Test Rules; Phase 0 scaffolding includes a pre-implementation comment                     |
| Migration 0046 collides with another in-flight migration                          | H      | L          | Reserve 0046 immediately via the backlog PR; run `pnpm run validate-migrations`                                         |
| Webhook ingest path silently bypasses the dedup (not a regression, but confusing) | L      | M          | Phase 0 discovery step explicitly inventories insert paths; document in Execution Log                                   |
| TTL default of 7 days is too short and legit retries beyond that fail             | L      | L          | 7 days is far longer than realistic retry windows (minutes); configurable via constant; monitor for 30 days post-ship   |

## Open Questions

- [ ] Should the cleanup job delete orphaned nonces (where `message_id` no longer exists) in the same pass as the TTL scan, or run it on a separate weekly schedule? Default: same pass
- [ ] Do we want a `/api/v1/admin/message-nonces/stats` endpoint for ops visibility? Out of scope for this feature — defer
- [ ] For the concurrent-race path, do we need `SELECT ... FOR UPDATE` to serialize properly, or is the unique constraint sufficient? Unique constraint is sufficient because PostgreSQL serializes at the index insert level. Validate in Phase 2 integration test
- [ ] Should server-side retry logic (e.g. the F061 publish-retry wrapper) be extended to cover the outbound plugin path as a follow-up under F063? Yes — file as a separate ticket after F062 ships

## Review Checklist

Before starting implementation, verify:

- [ ] Approach aligns with feature spec acceptance criteria
- [ ] Migration number 0046 is still the next available
- [ ] Feature ID F062 is reserved in BACKLOG.md
- [ ] Test strategy covers every acceptance criterion
- [ ] Documentation update list is complete
- [ ] No conflicts with existing ADRs
- [ ] "Do not touch GenUI" constraint is documented in Agent Test Rules
- [ ] Phase 0 discovery (insert-path inventory) is scheduled BEFORE Phase 1
- [ ] Cleanup job pattern matches existing `cleanupOldAuditLogs` shape

---

## Execution Log

### Session 1 — 2026-04-13

**Completed (all phases)**:

- Scoping interview with user (scope, conflict reply, content mismatch, TTL approach). User chose separate-table approach with 7-day TTL.
- **Phase 0 discovery**: confirmed 4 insert paths (channels, DMs, thread-create, thread-reply) + webhooks routing through `createMessage`. Expanded scope to include thread replies as a third `scope_type`. Deferred `createThread` first-reply dedup to F063 (bootstrap problem: scope would need to be `(parentMessageId, author, nonce)` before the thread row exists).
- **Phase 1 — schema + migration**: `packages/db/migrations/0046_message_nonce_dedup.sql` created; `packages/db/src/schema.ts` updated with the `messageNonces` drizzle table (using `bigserial`/`uuid`/`varchar`/`timestamp` imports); journal updated; `pnpm validate-migrations` green (47 migrations); migration applied to live dev Postgres and verified via `\d message_nonces`.
- **Phase 2 — platform helper**: `apps/gateway/src/platform/nonceDedup.ts` with `lookupMessageNonce`, `insertMessageNonce`, `assertNonceInsert`, and `NonceRaceError`. Supports an optional `executor` parameter so transactional variants (`assertNonceInsert`) can participate in an outer `db.transaction(...)`. Unit tests via `vi.hoisted()` mock factory covering hit/miss, race detection (both `error.code=23505` and nested `error.cause.code=23505`), cross-scope isolation, and error propagation. 12/12 tests.
- **Phase 3 — service layer (dual-path)**: wired dedup into `modules/messages/service.ts:createMessage`, `modules/dms/service.ts:sendDMMessage`, and `modules/threads/service.ts:replyToThread`. **Dual-path** design: the `if (!nonce)` branch keeps the existing plain-insert code path unchanged (no transaction overhead, existing tests untouched) and the `else` branch wraps insert + `assertNonceInsert` in `db.transaction(...)` with `NonceRaceError` catch + re-lookup for race resolution. Content-mismatch logging uses SHA-256 hashes, never raw payloads. Route change: `messages/routes.ts` now passes `nonce` through to `createMessage` (DM and thread routes already did).
- **Phase 4 — cleanup job**: `apps/gateway/src/jobs/cleanup-old-message-nonces.ts` exports `cleanupOldMessageNonces(retentionDays=7)` and `cleanupOrphanedMessageNonces()` (three polymorphic `NOT EXISTS` sweeps, one per `scope_type`). Rejects `retentionDays < 1`. Job metrics wired. `apps/gateway/src/index.ts` registers the job on the daily `setInterval` scaffold and runs both the TTL sweep and orphan sweep on startup. 11/11 unit tests.
- **Phase 5 — plugin comment upgrade**: `openclaw-commune/src/outbound.ts` `ensureNonce` doc comment rewritten from "do NOT ship retry" (F061 landmine) to a positive contract explaining retries are safe if the same nonce is reused.
- **Phase 6 — verification**: gateway unit tests **912/912 passing** (up from 889 → 901 after Phase 3 mock-alignment fix → 912 after Phase 4 cleanup-job tests). Plugin tests 260/260 unchanged. Typecheck clean on all F062-touched files. **Manual verification against live gateway** (bun `--watch` auto-reloaded): retry with same nonce returned same `message.id` with exactly 1 message row + 1 nonce row in DB; retry with mismatched content returned the stored row (warn logged); no-nonce POSTs still inserted unconditionally with NO nonce row; two concurrent POSTs with the same nonce resolved via the unique-constraint race path to a single row. All four manual scenarios green.

**Learnings**:

- DM service already half-wires the nonce parameter (`dms/service.ts:629`) but ignores it at the DB layer — the parameter plumbing has been waiting for this feature to actually consume it.
- `packages/utils/src/validation.ts:159,410` already validates `nonce: z.string().max(64).optional()` on both channel and DM create schemas — wire contract was in place, only server-side storage was missing.
- **Phase 0 finding**: threads had the same half-wired pattern as DMs. Both `createThread` and `replyInThread` in `modules/threads/service.ts` accepted `nonce`, plumbed it through `publishThreadCreated`/`publishThreadReply` pub/sub events, and inserted to `messages` without storing. Expanded F062 scope to include thread replies under `scope_type="thread"`. `createThread` deferred to F063.
- **Phase 0 finding**: webhooks (`modules/webhooks/ingest-service.ts:146`, `modules/webhooks/service.ts:488`) both route through `createMessage`, so they inherit the dedup automatically.
- **Phase 3 dual-path design**: wrapping the existing `createMessage` body in an unconditional `db.transaction(...)` would have required updating every existing test mock to handle the transaction. The dual-path approach (plain insert when no nonce, transaction when nonce present) kept all 889 pre-existing gateway tests passing without a single mock update and localized the transaction overhead to the opt-in idempotency path.
- **Phase 2 mock hoisting**: vitest hoists `vi.mock` above top-level variables, so a factory that references top-level `selectMock`/`insertMock` constants fails with a cryptic "There was an error when mocking a module" error. Fix: wrap the shared mock state in `vi.hoisted(() => { ... })`. Recorded for future tests that need to share mocks across the factory and the test bodies.
- **Phase 6 mock coupling discovery**: the initial "wrap everything in a transaction" approach broke 3 pre-existing metrics tests in `messages/service.test.ts` and `dms/service.test.ts` because they mock `db.insert(...)` directly and don't know about `db.transaction(...)`. The dual-path fix sidestepped this entirely.

## Completion

When plan is complete:

- [ ] All Phase 0-6 steps checked off
- [ ] All tests passing (`pnpm test`)
- [ ] Lint + typecheck passing (`pnpm lint`, `pnpm tsc --noEmit`)
- [ ] Manual verification procedure executed and logged above
- [ ] Documentation updated (run `/docs-touched`)
- [ ] WHATS_NEW.md entry added
- [ ] `/feature-review F062` grade ≥ B, no CRITICAL findings
- [ ] Plan status changed to "Completed"
- [ ] BACKLOG.md F062 marked ✅ Done
- [ ] OpenClaw plugin `ensureNonce` comment updated
- [ ] F061 spec cross-references F062 as the landmine-closing follow-up
