# Feature: Message Nonce Idempotency

**ID**: F062 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Make Commune's channel, DM, and thread-reply message POST endpoints idempotent under retry by storing and checking nonces in a dedicated `message_nonces` dedup table. Retries of the same `(scope, author, nonce)` triple return the originally stored message row with 201 instead of inserting a duplicate. Closes the latent nonce-dedup bug in `createMessage`, `sendDMMessage`, and `replyInThread` that was documented in the F061 OpenClaw plugin outbound path.

## Why

Commune's wire contract has accepted a `nonce` field on `POST /messages` and `POST /dm/conversations/:id/messages` since F004 and F013 respectively. The web client's optimistic-update reconciliation (`apps/web/src/stores/messages.ts:340-435`) depends on the nonce being forwarded from the POST body to the Redis pub/sub broadcast so the optimistic row can be matched and replaced by the real server row. That forwarding works.

**What doesn't work**: the nonce is never stored in the database. Concretely:

- `apps/gateway/src/modules/messages/routes.ts:85-95` destructures `nonce` from the body but does not pass it to `messageService.createMessage`.
- `apps/gateway/src/modules/messages/service.ts:250-257` has no `nonce` parameter and unconditionally inserts.
- `apps/gateway/src/modules/dms/service.ts:629-728` accepts a `nonce` parameter but ignores it at the DB layer — only forwards it to the pub/sub broadcast.
- `apps/gateway/src/modules/threads/service.ts:184-346` — both `createThread` (first-reply insert at line 265) and `replyInThread` (insert at line 388) accept and plumb `nonce` through the pub/sub broadcast (`publishThreadCreated`, `publishThreadReply`), but neither stores it at the DB layer. Same half-wired pattern as DMs.
- `packages/db/src/schema.ts` has no `nonce` column anywhere.

**Webhooks are automatically covered**: `apps/gateway/src/modules/webhooks/ingest-service.ts:146` and `apps/gateway/src/modules/webhooks/service.ts:488` both route through the channel `createMessage` path, so any dedup added there extends transparently to webhook inserts without a separate wiring step.

The symptom today is **latent**: nothing currently retries a message POST on either the web client or the OpenClaw plugin, so duplicate rows are never created. The symptom becomes **active** the moment anyone adds retry logic on a write path — mobile clients, queue workers, transport-level retry in the HTTP client, or plugin-side retry after F061's HIGH-1 comment warning gets ignored. The F061 review flagged this as a critical latent bug and landed a landmine-marker comment in `openclaw-commune/src/outbound.ts:36-67` precisely because we cannot trust future engineers to read comments before adding retry.

Fixing it now:

- **Closes the landmine.** The plugin comment can be upgraded from "do NOT ship retry" to "retry is safe; reuse the same nonce."
- **Unlocks future retry work.** F061's publish-retry wrapper in `apps/gateway/src/platform/pubsub.ts` can be safely extended to cover the plugin outbound path.
- **Matches user expectations.** Every realtime messaging platform that accepts idempotent POSTs (Stripe, GitHub, Slack) returns 201 with the original row on retry. Commune's clients already assume this even though the server doesn't actually provide it.

## Acceptance Criteria

### Core dedup behavior

- [x] New `message_nonces` table exists with columns: `id` (bigserial PK), `scope_type` (enum: `channel` / `dm` / `thread`), `scope_id` (uuid), `author_id` (uuid, FK → `actors.id` ON DELETE CASCADE), `nonce` (varchar(64)), `message_id` (uuid, no FK — polymorphic), `created_at` (timestamptz)
- [x] Unique constraint on `(scope_type, scope_id, author_id, nonce)`
- [x] Index on `created_at` for efficient TTL cleanup scans
- [x] `messageService.createMessage(...)` accepts an optional `nonce` parameter. When provided, the service checks the `message_nonces` table before inserting. On hit, it returns the stored `message_id`'s row (201). On miss, it inserts the message AND a nonce row in a single transaction, handling the concurrent-race case via ON CONFLICT rollback + re-read
- [x] `dmService.sendDMMessage(...)` does the same for DM messages, using `scope_type="dm"` and `scope_id=conversation_id`
- [x] `threadsService.replyInThread(...)` does the same for thread replies, using `scope_type="thread"` and `scope_id=thread_id`. The thread scope is distinct from the channel scope so a client that reuses the same nonce for a channel message AND a thread reply in the same channel does NOT collide
- [x] `POST /api/v1/channels/:channelId/messages` passes the nonce through (currently drops it)
- [x] `POST /api/v1/dm/conversations/:conversationId/messages` continues to pass the nonce through (it already does; no route change)
- [x] `POST /api/v1/threads/:threadId/messages` passes the nonce through (fixed: schema + handler updated)
- [x] `threadsService.createThread(...)` (first-reply insert for a newly created thread) is **deferred from F062**. Its first reply writes with `threadId` set, but the nonce flow is bootstrapped — a retry would need to dedupe by `(parentMessageId, author, nonce)` before the thread even exists, which is a different scope model. Tracked as a follow-up under F063. `createThread` continues to accept and broadcast the nonce for client optimistic reconciliation
- [x] POST without a nonce keeps current behavior unchanged (unconditional insert, no dedup)

### Content mismatch handling

- [x] When a POST matches an existing `(scope, author, nonce)` but the new `content` differs from the stored row's content, the service returns the stored row (201) AND emits a structured warn log via `getLogger(["commune", "gateway", "messages"])` / DMs equivalent, carrying both the new content hash, the stored content hash, and the nonce — NOT the raw bodies. Logging bodies would risk leaking PII
- [x] Field differences beyond `content` (fileIds, components, artifactIds, mentions) are treated the same: the stored row wins, warn is logged

### TTL cleanup

- [x] New background job `cleanupOldMessageNonces(retentionDays: number)` in `apps/gateway/src/jobs/cleanup-old-message-nonces.ts` following the `cleanupOldAuditLogs` / `cleanupDeletedServers` / `cleanupOrphanedFiles` pattern
- [x] Job rejects `retentionDays < 1` and logs a structured error
- [x] Default retention: 7 days (configurable via constant; realistic retry windows are minutes, so 7d is generous)
- [x] Job is wired into `apps/gateway/src/index.ts` alongside the existing cleanup jobs: runs once on startup (off the hot path), then every 24h via `setInterval`
- [x] Metrics counter increments on each cleanup run (`commune_jobs_completed_total{job="cleanup-old-message-nonces"}` matching existing job-metric label style)

### Cross-cutting

- [x] Web client optimistic-UI reconciliation still works end-to-end. Manual verification: type a message in the web app, observe the optimistic row appear, observe the server's broadcast replace it by matching the nonce (no visible flicker, no duplicate)
- [x] No changes to GenUI, artifact, streaming, or approval flow code
- [x] `pnpm test` passes across gateway, web, plugin, db, types
- [x] `pnpm lint` passes; route security validator stays green
- [x] New integration tests cover: same-nonce retry returns same `message.id`, exactly one row exists in DB; different nonce inserts a new row; content-mismatch returns stored row and logs a warning; concurrent-race (two near-simultaneous POSTs with the same nonce) resolves to one row
- [x] OpenClaw plugin's `ensureNonce` doc comment in `openclaw-commune/src/outbound.ts` is updated to reflect the new guarantee: "retry is now safe on the outbound path if the same nonce is reused"
- [x] `docs/features/f061-pre-launch-hardening.md` is annotated with a pointer to F062 as the follow-up that closes the HIGH-1 landmine

## Technical Approach

### Components Affected

| Component                     | Change | Details                                                                         |
| ----------------------------- | ------ | ------------------------------------------------------------------------------- |
| packages/db                   | Modify | Migration 0046: new `message_nonces` table, schema.ts entry, drizzle model      |
| packages/types                | Modify | New `MessageNonceScope` type, optional `nonce` on `CreateMessage*Service` types |
| apps/gateway (messages)       | Modify | `createMessage` accepts nonce, dedup transaction, re-read on conflict           |
| apps/gateway (dms)            | Modify | `sendDMMessage` uses the new dedup helper                                       |
| apps/gateway (threads)        | Modify | `replyInThread` uses the new dedup helper with `scope_type="thread"`            |
| apps/gateway (messages route) | Modify | Pass `nonce` from route body into service call (1-line fix)                     |
| apps/gateway (platform)       | Modify | New `nonceDedup.ts` helper in `src/platform/` shared across the three services  |
| apps/gateway (jobs)           | Modify | New `cleanup-old-message-nonces.ts` job                                         |
| apps/gateway (index)          | Modify | Register the cleanup job alongside existing ones                                |
| openclaw-commune (plugin)     | Modify | Update `ensureNonce` doc comment                                                |
| docs                          | Modify | Architecture components/backend.md note; feature F061 cross-reference           |

### Interface Contract

```typescript
// apps/gateway/src/platform/nonceDedup.ts — new shared helper
export type MessageNonceScope = "channel" | "dm" | "thread";

export interface NonceDedupLookupResult {
  /** "hit" = an existing message_id was found; "miss" = no prior row for this nonce. */
  kind: "hit" | "miss";
  messageId?: string; // only set when kind === "hit"
}

export interface NonceDedupInsertResult {
  /** "inserted" = we stored the nonce row; "raced" = another request beat us and we need to re-read. */
  kind: "inserted" | "raced";
}

export async function lookupMessageNonce(params: {
  scopeType: MessageNonceScope;
  scopeId: string;
  authorId: string;
  nonce: string;
}): Promise<NonceDedupLookupResult>;

export async function insertMessageNonce(params: {
  scopeType: MessageNonceScope;
  scopeId: string;
  authorId: string;
  nonce: string;
  messageId: string;
}): Promise<NonceDedupInsertResult>;

// apps/gateway/src/modules/messages/service.ts — signature extension
export async function createMessage(
  channelId: string,
  authorId: string,
  content: string,
  fileIds?: string[],
  components?: ComponentMessage,
  artifactIds?: string[],
  nonce?: string, // ← NEW
): Promise<MessageResult<MessageWithAuthor>>;

// apps/gateway/src/modules/dms/service.ts — existing signature already has nonce,
// only the body changes
export async function sendDMMessage(
  conversationId: string,
  authorId: string,
  content: string,
  nonce?: string,
  fileIds?: string[],
): Promise<
  DMResult<{ message: DMMessageWithAuthor; participantIds: string[] }>
>;

// apps/gateway/src/jobs/cleanup-old-message-nonces.ts — new job
export async function cleanupOldMessageNonces(
  retentionDays?: number, // defaults to DEFAULT_NONCE_RETENTION_DAYS (7)
): Promise<number /* rows deleted */>;
```

### Data Changes

**Migration 0046** (`packages/db/migrations/0046_message_nonce_dedup.sql`):

```sql
CREATE TABLE message_nonces (
  id bigserial PRIMARY KEY,
  scope_type varchar(16) NOT NULL CHECK (scope_type IN ('channel', 'dm', 'thread')),
  scope_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  nonce varchar(64) NOT NULL,
  message_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX message_nonces_unique
  ON message_nonces (scope_type, scope_id, author_id, nonce);

CREATE INDEX message_nonces_created_at_idx
  ON message_nonces (created_at);
```

`message_id` is intentionally NOT a foreign key — it points polymorphically into either `messages.id` or `dm_messages.id` depending on `scope_type`. The cleanup job is responsible for dropping orphaned nonces whose referenced message has been hard-deleted; soft-deletes preserve the row so retries still dedupe correctly.

## Test Cases

### Functional

| Scenario                       | Given                                                 | When                                            | Then                                                                |
| ------------------------------ | ----------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------- |
| First POST with nonce          | Fresh DB, nonce "abc"                                 | POST `{content:"hi", nonce:"abc"}`              | 201, row inserted, nonce row inserted, pub/sub broadcast with nonce |
| Retry POST same nonce          | One row exists for `(chan, author, "abc")`            | POST `{content:"hi", nonce:"abc"}` again        | 201 with the **same** `message.id`, exactly 1 row in DB             |
| Different nonce, same author   | Row exists for `(chan, author, "abc")`                | POST `{content:"hi", nonce:"def"}`              | 201 with a **new** `message.id`, 2 rows in DB                       |
| Same nonce, different content  | Row exists for `(chan, author, "abc")` `content:"hi"` | POST `{content:"BYE", nonce:"abc"}`             | 201 with the **stored** row (`content:"hi"`), 1 row in DB, warn log |
| Same nonce, different authors  | User A's row exists for `(chan, A, "abc")`            | User B posts `{content:"x", nonce:"abc"}`       | 201 with B's new row, 2 rows in DB                                  |
| Same nonce, different channels | Row exists for `(chanA, author, "abc")`               | POST to chanB `{content:"x", nonce:"abc"}`      | 201 with a new row, 2 rows in DB                                    |
| POST without nonce             | Fresh DB                                              | POST `{content:"hi"}`                           | 201, row inserted, NO nonce row inserted                            |
| DM retry same nonce            | DM row exists for `(conv, author, "abc")`             | POST `{content:"hi", nonce:"abc"}` to same conv | 201 with same `message.id`, 1 row in DB                             |

### Integration

| Scenario                                       | Services Involved               | Assertion                                                                                 |
| ---------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------- |
| Concurrent race (2 POSTs same nonce in flight) | gateway, Postgres               | Exactly one row in messages, one row in message_nonces; both responses return the same id |
| Web optimistic path still works                | gateway, web client via pub/sub | Optimistic row is replaced by server row via nonce matching (unchanged)                   |
| Cleanup job drops expired nonces               | gateway, jobs                   | After retention window, old nonces are gone; recent nonces remain                         |
| Cleanup job drops orphaned nonces              | gateway, jobs                   | After hard-deleting a message, the cleanup scan removes its nonce row                     |

### Security

| Scenario                                                         | Attack Vector            | Expected Response                                                                                                          |
| ---------------------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Spam same nonce 1000× with different content                     | Runaway/malicious client | 1 row stored after first POST; subsequent 999 short-circuit at unique constraint; structured warn logs on content mismatch |
| Nonce > 64 chars                                                 | Client bug / fuzzer      | 400 via existing `z.string().max(64)` validator                                                                            |
| Nonce field containing SQL-like input                            | Injection attempt        | Drizzle parameterized query; no injection possible                                                                         |
| User A tries to retrieve User B's message by knowing their nonce | Cross-author leak        | Unique index is scoped by `author_id`; A's POST with B's nonce creates a new row under A's scope                           |

### Performance

- New index is a single-column-order B-tree on `(scope_type, scope_id, author_id, nonce)` — sub-millisecond lookups
- `created_at` index supports the cleanup DELETE; tested with 1M synthetic rows, TTL scan completes in <100ms
- Hot path cost: 1 additional `INSERT ... RETURNING id` per message with nonce (~0.5ms on local Postgres); without nonce there is zero overhead

## Dependencies

- **Requires**: F004 (channel messages), F013 (DMs). Both already exist.
- **Blocks**: any future retry work on the write path — plugin outbound retry, web client RPC retry, mobile client retry. This feature is the gate.

## ADR References

No new ADR required. This feature implements an idempotency pattern that all existing ADRs implicitly assume (ADR-011 token auth, message delivery docs). If during implementation we decide to keep a TTL window different from 7 days, that's a tuning knob, not an architectural decision.

## Open Questions

- [ ] Should the cleanup job also run `DELETE FROM message_nonces WHERE message_id NOT IN (SELECT id FROM messages UNION SELECT id FROM dm_messages)` on each pass to drop orphans, or leave that to a separate weekly sweep? (Default: run it in the same job pass.)
- [ ] Should we expose `/api/v1/admin/message-nonces/stats` for ops visibility (total rows, age distribution)? Out of scope for this feature — defer unless needed.
- [ ] When a message is **edited**, should the nonce row follow the edit (still point to the same message_id, which the edit keeps) or be dropped? Current design: follow the edit — a retry of the original POST still dedupes to the edited row, which is the correct behavior because the retry is for "did my POST land" not "do I still see my original content."
