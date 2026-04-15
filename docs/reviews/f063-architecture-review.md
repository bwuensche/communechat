# F063 Architecture Review — Artifact Editor with Phased Collaboration

**Reviewer**: architect (Phase 2 design review)
**Date**: 2026-04-14
**Status**: Design-only — no implementation changes requested
**Spec**: [docs/features/f063-artifact-editor.md](../features/f063-artifact-editor.md)
**Wireframe**: [docs/designs/F063/wireframe.html](../designs/F063/wireframe.html)
**Companion ADRs**: [ADR-015](../adr/015-f063-editor-library-choice.md), [ADR-016](../adr/016-f063-artifact-version-storage.md)

---

## Summary

F063 turns frozen artifacts into editable, versioned documents with soft-lock collaboration and live read-updates. The feature spec is largely sound: it reuses the existing `PUT /artifacts/:id` route, introduces a focused `artifact_versions` table with a rolling 50-version cap, and defers real-time concurrent editing to a separate Phase B feature (CRDT). Most of the architectural risk is concentrated in **three areas**: (1) lock-state correctness across gateway instances and save-path races, (2) the Redis pub/sub channel naming decision (whether to overload `server:{id}:messages` or split), and (3) making Phase A non-obstructive to Phase B's future CRDT swap.

The recommendations below favor **simplicity and pattern reuse** over novel infrastructure. Every concrete choice keeps Phase A shippable on current primitives (Postgres + Redis + existing broadcast helpers) and leaves the editor component boundary explicit enough that Phase B can slot a Yjs provider in without rewriting the server or re-authoring the store.

## Impact Analysis

- **Services affected**: `apps/gateway` (artifact routes/service, permissions, WS handler, route-security manifest), `apps/web` (ArtifactViewer, new ArtifactEditor, new ArtifactHistoryPanel, artifacts store, new hook), `packages/db` (new table + one permission grant migration), `packages/permissions` (catalog entry), `packages/types` (new entities + WS event types)
- **Data model changes**: Yes — one new table (`artifact_versions`), one new permission bit, one data backfill (v1 snapshot per existing artifact). All additive; no destructive schema changes.
- **Real-time impact**: Yes — three new WS event types (`artifact:lock_acquired`, `artifact:lock_released`, `artifact:updated` with new payload shape). Must decide channel routing carefully — see ARCH-006.
- **Breaking changes**: Yes, mild. `PUT /artifacts/:id` authorization broadens from author-only to `EDIT_ARTIFACTS OR author`; the existing `artifact:updated` WS event payload gains `editorId` and `versionNumber`. Legacy flows continue to work (author fallback preserved), but frontend code subscribed to the old event shape must handle the additional fields.
- **Security surface growth**: Small — one new permission bit, three new routes, one existing route's auth loosened. The widening of the PUT route is the highest-risk change and the one the security reviewer must double-check before implementation.

---

## Findings (per decision)

### [ARCH-001] Editor library choice

- **Severity**: High (frontend architecture + bundle budget)
- **Dimension**: Performance / Type System Integrity / Phase B Readiness
- **Location**: `apps/web/src/components/ai/ArtifactEditor/` (new), `apps/web/package.json`

#### Recommendation

**CodeMirror 6** with `@codemirror/state`, `@codemirror/view`, `@codemirror/lang-markdown`, `@codemirror/lang-json`, `@codemirror/theme-one-dark` (placeholder — theme will be custom against design tokens during Phase 3). Uses lazy-loading via dynamic `import()` so the editor bundle is only pulled when a user clicks Edit.

See [ADR-015](../adr/015-f063-editor-library-choice.md) for the full trade-off matrix.

#### Alternatives considered

1. **Monaco editor** (VS Code's editor, ~2-3 MB minified+gzipped). Great DX, strong TypeScript integration, but the bundle cost is roughly 10× CodeMirror's minimal configuration. Overkill for markdown/plaintext/json editing of documents capped at 5 MB and practically much smaller. Rejected on bundle-size grounds alone.

2. **tiptap / ProseMirror**. Excellent for rich-text (WYSIWYG) but a poor fit for _code-ish_ editing where the user expects raw markdown/JSON with line numbers, gutters, and error highlighting. Also locks us into a schema-based document model that is hostile to plain `text` artifacts. Rejected because the spec explicitly wants a "code editor" affordance and because JSON requires raw-text editing (not structural).

3. **Plain `<textarea>`**. Zero bundle impact, ~50 lines of component code. But: no syntax highlighting, no line numbers, no JSON-error highlighting, poor UX for markdown authoring. The wireframe explicitly shows CodeMirror-style gutters and token coloring. Rejected because the spec's acceptance criteria for inline JSON error highlighting and syntax coloring would force us to build a half-baked editor on top anyway.

4. **Contribute to `highlight.js` + custom contentEditable**. The app already ships highlight.js for `ChatMarkdown`. Reusing it would save bundle size but contentEditable is a notorious cross-browser minefield (IME composition, selection handling, undo stack). Rejected on maintenance grounds.

#### Trade-offs

- **Gain**: proven code editor with minimal bundle footprint (~80-100 KB gzipped for the CM6 subset we need), strong accessibility story, excellent keyboard model, and — critically — a well-understood CRDT integration path via `y-codemirror.next` (Yjs) which is exactly what Phase B will need.
- **Lose**: a new transitive dependency surface. CodeMirror 6 is modular (you import only what you use) and its release discipline has been good, but it's still one more library to track for security advisories and API drift.

#### Risks & mitigations

- **R1**: Theming CodeMirror to match our design tokens requires a CSS-in-JS `EditorView.theme()` call. Agents must not hardcode colors — the theme must read `var(--color-*)` via CSS custom properties. _Mitigation_: Phase 3 designer agent writes the theme; architect reviews it for token usage.
- **R2**: Bundle bloat creep — tempting to add more language modes. _Mitigation_: cap the editor to `plaintext`, `markdown`, `json` modes as per the spec. A sub-ADR is required if we add more.
- **R3**: Accessibility regressions. CM6 ships with reasonable defaults but custom keybindings (e.g. Cmd+S) must not swallow screen-reader shortcuts. _Mitigation_: the editor hook must bind Cmd+S via a guarded handler that only fires when the editor has focus and content is dirty.
- **R4**: React 19 + CodeMirror integration. CM6 is framework-agnostic but requires careful lifecycle handling (create `EditorView` once, destroy on unmount, accept external content resets via `dispatch`). _Mitigation_: isolate lifecycle in `useArtifactEditor` hook; do not re-create the view on every render.

#### Assumptions

- We can lazy-load the editor chunk (Vite code-splits dynamic imports automatically — already used elsewhere in the codebase).
- We will write our own theme instead of using `theme-one-dark`. `theme-one-dark` is listed in the spec as a placeholder; the Phase 3 designer will replace it.

---

### [ARCH-002] Snapshot storage model (full content vs diffs)

- **Severity**: Medium (affects storage budget + restore complexity)
- **Dimension**: Data Model / Performance
- **Location**: Proposed table `artifact_versions` in migration 0047; `packages/db/src/schema.ts`

#### Recommendation

**Full content snapshots** stored in a `text` column on `artifact_versions`. No diffs, no blob encoding, no compression at the DB layer. See [ADR-016](../adr/016-f063-artifact-version-storage.md) for the storage-math justification.

#### Alternatives considered

1. **Text diffs (Myers / unified diff)** against the previous version. Storage-efficient for iterative edits (~80% compression for typical markdown revisions). But: restoring arbitrary versions requires walking and re-applying a chain, corrupting one row corrupts everything downstream, and restore code is now non-trivial (must hold transaction across chain application). Rejected because the 50-cap bounds our worst case anyway, and the operational complexity isn't worth saving ~10 MB per 50-version artifact.

2. **Git-style content-addressable blobs** (hash → content in a separate `artifact_blobs` table, version rows reference hashes). Deduplicates repeated saves. But: adds a new table, adds GC pressure when versions age out (orphaned blobs), adds indirection on reads. Overkill for a 50-row bounded cap. Rejected unless the cap grows beyond ~500 in future iterations.

3. **Compressed column** (Postgres `bytea` with application-level zlib). Saves ~60% storage. But: adds round-trip CPU cost on every read, hides content from full-text search (we already use GIN indexes on `artifacts.title`/`artifacts.summary`), and blocks any future vector-search hook we might want for version history. Rejected — Postgres already compresses TEXT via TOAST, so the compression win is marginal.

#### Trade-offs

- **Gain**: trivial restore logic (INSERT...SELECT content from version row), easy to audit, easy to query, works with existing migrations/backups, and Postgres TOAST already compresses large TEXT out-of-band so the "full snapshot" label overstates actual disk cost.
- **Lose**: naive worst-case of 50 × 5 MB = 250 MB per artifact. In practice this is bounded by (a) the actual content sizes (most markdown docs are < 10 KB), (b) TOAST compression (~40-60% for text), and (c) the 50-version cap. See ADR-016 for the storage-size table.

#### Risks & mitigations

- **R1**: An abuser creates a 5 MB artifact and repeatedly saves (churning versions 1-50). Worst-case 250 MB per artifact, pre-compression. _Mitigation_: existing 5 MB content cap plus the new per-user 2-second save rate limit bounds this. Optional: add a soft alert when an artifact's total version byte-size exceeds 50 MB.
- **R2**: Version list responses could accidentally return content. _Mitigation_: the service layer's `listVersions` must never select `content` — enforced by the Drizzle query's explicit `columns: { ... }` selector. Integration test should assert that the response payload size is small.

#### Assumptions

- P95 artifact content size is around 5-20 KB (markdown docs, JSON configs). No population data available; flagged as a Phase 4 metric to collect after launch.
- The 50-version cap is not going to grow in the near term. If it does, re-evaluate with a compressed-blob + CAS model.

---

### [ARCH-003] Lock state location (Redis vs Postgres vs in-memory)

- **Severity**: Critical (determines correctness under multi-gateway and crash scenarios)
- **Dimension**: Real-Time Architecture / Resilience
- **Location**: Proposed Redis key `artifact:{id}:lock` in `artifact-service.ts`

#### Recommendation

**Redis with TTL, heartbeat-refreshed**, exactly as the spec proposes. No `artifact_locks` DB table. Key schema: `artifact:{id}:lock` storing a JSON blob `{ editorId, acquiredAt, expiresAt }` with TTL set to `EXPIRES_IN_SECONDS = 60`. Heartbeat extends TTL via a Redis Lua script (compare-and-extend atomic operation — see ARCH-005).

#### Alternatives considered

1. **Persistent Postgres `artifact_locks` table** with `lockedBy`, `lockedAt`, `expiresAt` columns. Pros: ACID guarantees, visible in DB backups, queryable history of who held locks when. Cons: adds a new table, polls or jobs needed to clean up expired rows, and crash recovery is worse not better (stale rows persist across gateway crashes until a cleanup job runs or an editor retries). Rejected because the benefit of persistence is illusory — locks are _meant_ to be ephemeral, and a stale DB row blocking a user from editing after the original editor crashed is a UX bug, not a safety property.

2. **Pure in-memory gateway presence map** (`Map<artifactId, Lock>` in the gateway process). Simplest possible. Cons: doesn't survive gateway restart, doesn't work across multi-instance gateways (when we scale horizontally). Rejected because F058 and newer features are explicitly designed to work with multi-gateway deployments, and the first time we run two replicas in prod we'd get split-brain locks.

3. **Redis with persistent key (no TTL)**, relying on the editor to explicitly release. Cons: a crashed tab or a network partition leaves the lock permanently held. _Rejected_ — exactly the failure mode the spec mentions as unacceptable.

#### Trade-offs

- **Gain**: zero new infrastructure, survives gateway restarts (Redis holds state), multi-gateway-safe (Redis is the source of truth), crash recovery is automatic (TTL expiry), operational simplicity (no cleanup jobs, no DB migrations for lock schema).
- **Lose**: Redis is the gatekeeper — if it goes down, nobody can acquire a lock. But Redis is already a critical dependency for the entire pub/sub layer, so this is a pre-existing shared risk, not a new one.

#### Risks & mitigations

- **R1**: Clock skew between gateway instances. TTLs computed server-side via `EXPIRE` use Redis's own clock, not the gateway's, so this is actually _safer_ than using `Date.now()` in the gateway. But the `expiresAt` timestamp returned to the client is `Date.now() + TTL_SECONDS*1000` from whichever gateway handled the request. _Mitigation_: acknowledge clients should treat `expiresAt` as advisory and rely on heartbeat refresh for actual liveness.
- **R2**: Redis memory pressure under many concurrent edits. Each lock is ~200 bytes; 10k concurrent edits = 2 MB. Not a concern at any realistic scale.
- **R3**: Heartbeat race — editor pauses briefly (e.g. GC pause, tab backgrounded), TTL expires, another user grabs the lock. See ARCH-005 for the save-path defense.

#### Assumptions

- Redis is already provisioned with ~100 MB headroom (confirmed by existing usage).
- `getRedis()` singleton returns a working client during cold start (already true per `@commune/utils/redis`).

---

### [ARCH-004] Lock heartbeat transport (WS vs HTTP)

- **Severity**: Medium
- **Dimension**: Real-Time Architecture / Operational Simplicity
- **Location**: `apps/gateway/src/ws/websocket-handler.ts` (lead-owned), `apps/web/src/hooks/useArtifactEditor.ts`

#### Recommendation

**WebSocket**, multiplexed over the existing connection. Introduce a new client → server WS message type `{ type: "artifact:heartbeat", artifactId }` and a server-side handler that refreshes the lock's Redis TTL. The hook sends a heartbeat every 20 seconds (one third of the 60s TTL, giving us three retries before expiry).

#### Alternatives considered

1. **Dedicated HTTP POST every 30s** to `POST /artifacts/:id/lock` (idempotent — the existing spec says re-acquire refreshes TTL). Pros: simpler, no WS message routing, easy to rate-limit via existing per-user limiter. Cons: adds a new HTTP request per open editor per 30s, doesn't leverage the already-open WS connection, and creates an odd situation where the editor is receiving real-time updates over WS but refreshing its own lock via HTTP. Rejected on coherence grounds — the editor is inherently a real-time context, so staying on one connection is cleaner.

2. **Both** (HTTP for fallback, WS for primary). Overengineered for a Phase A feature. If we need HTTP fallback later (for e.g. mobile background scenarios), we can add it without changing the Phase A contract. Rejected as YAGNI.

3. **Piggyback on an existing ping frame**. The WS layer may already ping the client periodically for keepalive. Pros: free. Cons: couples lock liveness to TCP keepalive, which is opaque to application logic — we'd have no way to know _which artifact_ the client thinks it's holding. Rejected.

#### Trade-offs

- **Gain**: one connection, one latency budget, shared auth context, reuses existing WS handler infrastructure.
- **Lose**: a small expansion of the WS message surface; architect must add routing in `websocket-handler.ts` (lead-owned file — one more coordination point).

#### Risks & mitigations

- **R1**: The heartbeat must carry enough auth context to verify the sender is the lock holder. The WS connection already authenticates the user, so `c.userId` is available. _Mitigation_: server-side handler compares `ws.userId` with the lock's `editorId` via a Lua CAS operation before extending.
- **R2**: Heartbeat frequency spam. _Mitigation_: reuse the existing per-connection rate limiter — a 20-second heartbeat is well under any realistic cap.
- **R3**: WS disconnect during a short network blip — the heartbeat stops, TTL expires, the lock is released, the user's save fails with 409. _Mitigation_: (a) 60s TTL gives plenty of buffer for a reconnect, (b) the hook should detect reconnect and re-acquire the lock automatically (this is an edge-case the spec should state explicitly — see _Spec gaps_).

#### Assumptions

- The WS dispatcher already handles typed inbound messages and has a point where we can add a new handler without restructuring. Confirmed by the existence of `message-handlers.ts`, `soundboard-handlers.ts`, etc.

---

### [ARCH-005] Save-path concurrency (lock + optimistic check vs lock only)

- **Severity**: Critical (the core correctness contract)
- **Dimension**: Error Handling / Resilience / Data Model
- **Location**: `apps/gateway/src/modules/agents/artifact-service.ts` — `saveArtifactWithVersion`
- **Status**: ✅ Fully implemented in the 2026-04-15 F063 hardening patch. The initial F063 ship (2026-04-14) had Lua CAS lock + transactional write but shipped without the `baseVersion`/`updatedAt` optimistic tripwire and without `LOCK_EXPIRING` for caller's-own-lock TTL guards. The hardening patch added both, aligned error codes to the spec (`LOCK_HELD`, `VERSION_CONFLICT`, `LOCK_EXPIRING`), and moved broadcast/audit/counter emission post-commit to prevent phantom events on rollback. See `docs/plans/F063-hardening.md` for the full patch scope.

#### Recommendation

**Defense in depth**: (1) on the save endpoint, read the lock via a Lua script that atomically validates "current editor is the caller _and_ the lock is still held" — no race between the check and the write; (2) the same transaction that inserts the version row also checks `artifacts.updatedAt > lastKnownUpdatedAt` (optimistic concurrency) as a _tripwire_ in case the lock system is somehow bypassed; (3) if either fails, return `409 CONFLICT` with a specific error code (`LOCK_LOST` vs `VERSION_CONFLICT`).

Why both? The lock is the primary correctness mechanism, but it's living in Redis while the write is in Postgres — two stores. An `updatedAt` check is cheap insurance against any race between lock expiration and save completion.

#### Alternatives considered

1. **Lock-only, no updatedAt check**. Trusts the lock absolutely. Pros: simpler code path. Cons: if the Redis lock layer has a bug (e.g. a Lua script returns stale data under pipeline stress), two writers could both succeed and clobber each other. Rejected because the cost of an `updatedAt` check is one comparison; the cost of losing a user's edits because of a Redis correctness edge case is high.

2. **Optimistic concurrency only, no lock**. Two saves with the same `updatedAt` precondition: first wins, second gets 409 and has to retry. This is actually how a lot of collaborative-edit systems work. Cons: the spec explicitly asks for a "soft lock" UX ("Boris is editing"), which is the _visible_ part users care about. The lock isn't just a correctness mechanism, it's a _coordination_ mechanism. Rejected because it doesn't give the UX the spec demands.

3. **Transactional `SELECT FOR UPDATE` on `artifacts` during save**. Strong, but: (a) introduces row-level locks that can deadlock if save is slow, (b) doesn't help with the _presence_ aspect (other users can't see who's editing until one tries to save), (c) fights with the Redis lock in a confusing two-lock system. Rejected.

#### Trade-offs

- **Gain**: provable correctness even in the face of Redis bugs; preserves "first writer wins" semantics that are easy to explain to users; the `409 LOCK_LOST` error code gives the frontend something actionable ("your lock expired, please copy your changes and re-enter edit mode").
- **Lose**: an extra `updatedAt` comparison per save. Imperceptible cost.

#### Risks & mitigations

- **R1**: "Lock silently expired between heartbeat and save" is the exact scenario the spec's Open Question #2 asks about. With the Lua script approach, we atomically verify the lock _at save time_, not at lock-acquire time. If it's expired, the CAS fails and we return 409. _Mitigation_: the frontend detects 409 `LOCK_LOST`, offers to copy the in-memory content to clipboard, and refreshes the artifact. User loses no keystrokes.
- **R2**: The frontend's `lastKnownUpdatedAt` may drift if the user held the lock for a long time and the server auto-refreshed the `updatedAt` for some other reason (e.g. another metadata-only path). _Mitigation_: the spec already says "metadata-only updates still work" — those must NOT bump `updatedAt` on the artifact row if a lock is held, OR they must be gated by the lock. Recommend: metadata-only updates also require EDIT*ARTIFACTS and respect the lock. This is a \_spec clarification* — the current spec is ambiguous.

#### Assumptions

- Drizzle supports transactions with `db.transaction(async tx => ...)` — confirmed, already used elsewhere in the codebase.
- Lua scripts can be embedded in the gateway service layer via `ioredis.eval()` — confirmed, the Redis client supports it.

---

### [ARCH-006] Redis pub/sub channel design

- **Severity**: High (affects broadcast fanout cost + channel correctness)
- **Dimension**: Real-Time Architecture / Performance
- **Location**: `apps/gateway/src/platform/pubsub.ts`

#### Recommendation

**Piggyback on the existing `server:{serverId}:messages` channel**. Add `ArtifactLockAcquiredEvent`, `ArtifactLockReleasedEvent`, and an updated `ArtifactUpdatedEvent` (with `editorId`, `versionNumber`) to the `RedisMessageEvent` union. Route via the existing `handleRedisEvent` dispatcher: lock events go through `broadcastToChannel(channelId, serverId, event)` when the artifact has a `channelId`, or `broadcastToServer(serverId, event)` when it's server-scoped.

This matches how F045 already handles `artifact:created`/`artifact:updated`/`artifact:deleted` events today, and it means we don't create a new subscription per artifact (avoids an explosion of Redis subscriptions as artifacts multiply).

#### Alternatives considered

1. **New dedicated channel `server:{serverId}:artifacts`**. Pros: cleaner separation, easier to monitor artifact event rate independently. Cons: doubles the Redis subscription count per gateway (now one per server for messages _and_ one per server for artifacts), and we'd need a parallel subscribe/unsubscribe lifecycle in `connection-manager.ts`. Rejected — the mental model savings aren't worth the extra subscription plumbing, and we can always filter by event-type prefix in monitoring.

2. **Per-artifact channel `artifact:{id}`**. Pros: fine-grained delivery, only users viewing that artifact receive the event. Cons: subscription per open viewer — violates L024 (per-user fan-in pattern). Rejected outright.

3. **Piggyback on a yet-to-exist `channel:{channelId}:events`** channel (channel-scoped). We don't have channel-scoped Redis channels today; introducing one for F063 would be a big architectural change. Rejected — if we ever move to channel-scoped pub/sub it should be a cross-cutting migration, not a one-feature decision.

#### Trade-offs

- **Gain**: single subscription per server (matches L024), reuses the existing dispatch table, broadcast filtering already handles channel-scoped events. The existing artifact events are already on this channel, so the fan-out characteristics are known quantities.
- **Lose**: the `server:{serverId}:messages` channel is now carrying events for messages, roles, voice, presence, channels, audit, threads, DMs (partial), agents, artifacts, and now _artifact edit locks_. The name is a misnomer and has been for a while. Suggest a future ADR to rename it to `server:{serverId}:events`, but that's out of scope for F063.

#### Risks & mitigations

- **R1**: Broadcast fan-out — `broadcastToServer` sends to every user connected to the server. For a 1000-user server, a lock-acquired event becomes 1000 WS sends. But the existing `artifact:created` does the same thing and nobody has complained. _Mitigation_: if necessary, promote artifact-scoped events to use `broadcastToChannel(channelId, serverId, ...)` when the artifact has a `channelId`, which already filters by `VIEW_CHANNELS` + channel overrides. The spec's event shape includes `artifact.channelId`, so the routing logic can make this decision.
- **R2**: Channel overload — adding three more event types to a shared bus makes future migration harder. _Mitigation_: once we _do_ split the bus, it's a find-and-replace; the cost is bounded.
- **R3**: Metadata-only edits broadcasting without a channel — same routing logic applies.

#### Assumptions

- The existing `broadcastToChannel` fast-path (no-override case) still works for artifact events. Confirmed in `connection-manager.ts:416`.

---

### [ARCH-007] Version pruning transaction

- **Severity**: High (data correctness at the cap boundary)
- **Dimension**: Data Model / Performance
- **Location**: `artifact-service.ts` — new `saveArtifactVersion` path

#### Recommendation

**Wrap insert + prune in a single `db.transaction()`**, and use the Lua-validated lock check from ARCH-005 as the outer gate. Concrete shape:

```
acquire lock (Lua CAS: only the holder proceeds)
BEGIN;
  INSERT INTO artifact_versions (...)
    SELECT ... FROM artifacts WHERE id = $1;  -- keeps timestamps in DB (L025)
  UPDATE artifacts SET content = ..., updated_at = NOW() WHERE id = $1 AND updated_at = $lastKnown;
  DELETE FROM artifact_versions
    WHERE id IN (
      SELECT id FROM artifact_versions
      WHERE artifact_id = $1
      ORDER BY version_number DESC
      OFFSET 50
    );
COMMIT;
publish artifact:updated event;
emit audit log entry;
```

The version number is assigned server-side via `(SELECT COALESCE(MAX(version_number), 0) + 1 FROM artifact_versions WHERE artifact_id = $1)` — computed _inside_ the transaction to prevent concurrent assignment of the same number.

#### Alternatives considered

1. **Insert outside transaction, prune outside transaction**. Pros: simpler code. Cons: if the prune fails partway through, the artifact ends up with 51 rows. Over time this drifts the cap. Rejected because correctness at cap boundaries matters.

2. **Deferred prune via a background job**. Pros: keeps the hot path shorter. Cons: adds a job queue (new infra) and creates a window where the cap is effectively 50+N. Rejected as unnecessary — the prune is one DELETE on an indexed column.

3. **Trigger-based auto-prune** (Postgres `AFTER INSERT` trigger). Pros: centralized logic. Cons: triggers are notoriously hard to debug, hide business logic outside the codebase, and complicate migrations. The codebase already avoids triggers as a style choice. Rejected.

#### Trade-offs

- **Gain**: cap is enforced at every boundary; restarting the save in the middle of a prune rolls back cleanly; version numbers are monotonic even under concurrent attempts.
- **Lose**: transaction holds locks briefly on two rows of `artifact_versions` and one row of `artifacts`. Bounded by the size of the write (TEXT insert — ~few ms).

#### Risks & mitigations

- **R1**: The spec's Open Question — "what if the lock TTL expired just before save?" — is already answered by ARCH-005's Lua check. The transaction never starts unless the lock holder is the caller.
- **R2**: Two saves racing under a soft lock — the spec guarantees only the lock holder can save, so there is no race _per artifact_. But a rapid retry loop (e.g. client retries after network blip) could send two saves from the _same user_. _Mitigation_: idempotency via `version_number` uniqueness — the second save would fail with a `UNIQUE` violation on `(artifact_id, version_number)` and the client can decide whether to retry.
- **R3**: L025 — timestamp round-trip losing precision. _Mitigation_: use `INSERT ... SELECT` for the version row so `created_at` is generated in Postgres, not JS. Same pattern as other migrations in this codebase.

---

### [ARCH-008] Rate limiting

- **Severity**: Medium
- **Dimension**: Security Integration / Performance
- **Location**: `apps/gateway/src/platform/redis.ts` — `RATE_LIMITS` constant

#### Recommendation

**Add two new buckets to `RATE_LIMITS`**:

- `artifactSave: { maxAttempts: 30, windowSeconds: 60 }` — 1 save per 2s per user, soft-enforced per-artifact by client UX (button disable), hard-enforced server-side per user/artifact. The bucket key should be `ratelimit:artifactSave:{userId}:{artifactId}` so two users can't interfere with each other's save cadences.
- `artifactLockAcquire: { maxAttempts: 20, windowSeconds: 60 }` — 20 lock acquires per minute per user. Release doesn't need a limit since it's idempotent and only the holder can call it.

Heartbeat does NOT get a separate rate limit; it's bound by the WS connection's existing per-connection rate limiter.

#### Alternatives considered

1. **Reuse an existing bucket** (e.g. `agentSearch` or `messageSearch` at 20/minute). Pros: no new constant. Cons: couples unrelated features, and 20/minute is the wrong budget for saves which should be rarer but bursty. Rejected.

2. **No rate limit at all**. Rely on the client's 2-second debounce. Cons: trivial to bypass with a custom client. Rejected — servers never trust clients for rate control.

3. **Per-artifact global rate limit** (shared across users). Cons: defeats the purpose of collaboration. Rejected.

#### Trade-offs

- **Gain**: bounded save pressure on the version table, protects against runaway retry loops, uses the same rate-limiter primitive already in the codebase.
- **Lose**: one more config entry to track.

---

### [ARCH-009] Audit log emission

- **Severity**: Medium (compliance + consistency with F056)
- **Dimension**: Security Integration / Observability
- **Location**: `apps/gateway/src/modules/admin/audit-service.ts`, `packages/types/src/entities/index.ts` (AuditActionType union)

#### Recommendation

Audit the following events:

| Event                               | Action type (new)  | Target type | Actor             | Changes                                                                                 |
| ----------------------------------- | ------------------ | ----------- | ----------------- | --------------------------------------------------------------------------------------- |
| Successful save with content change | `ARTIFACT_SAVE`    | `artifact`  | caller's `userId` | `{ versionNumber, titleChanged, contentBytesDelta }` — NOT the full content (too large) |
| Restore                             | `ARTIFACT_RESTORE` | `artifact`  | caller's `userId` | `{ restoredFromVersion, newVersionNumber }`                                             |
| Lock acquire                        | _not audited_      | —           | —                 | —                                                                                       |
| Lock release                        | _not audited_      | —           | —                 | —                                                                                       |

**Rationale**: lock events are high-frequency UX coordination primitives, not security events. Auditing them would flood the log table and the relevant UI. Saves and restores are the _durable_ actions that can destroy work.

**Actor resolution for OpenClaw agents**: when an API-token-authed request hits the save path, `c.get("userId")` resolves to the agent's actor ID. The audit log stores `actorId = agentActorId` — exactly the pattern F060 uses for agent governance. The audit log UI already renders agent actors with a "bot" badge.

New entries needed in `AuditActionType` union and `AuditTargetType` union:

```typescript
// AuditActionType
| "ARTIFACT_SAVE"
| "ARTIFACT_RESTORE"

// AuditTargetType
| "artifact"
```

#### Alternatives considered

1. **Audit lock events**. Rejected — high-frequency, low-value.
2. **Store full before/after content in audit changes**. Rejected — explodes audit table; the version table is already the durable record.
3. **Use a separate `artifact_audit` table**. Rejected — the existing `audit_logs` table was designed precisely to be the single canonical log.

#### Trade-offs

- **Gain**: consistent with F056 hardening conventions, searchable via existing audit UI, one place to look for "who edited what".
- **Lose**: augments the `AuditActionType` and `AuditTargetType` unions (breaks nothing; additive).

#### Risks & mitigations

- **R1**: Metadata-only updates (title/summary edit without content change) — should these audit as `ARTIFACT_SAVE`? _Recommendation_: yes, but omit the `contentBytesDelta` field. A metadata edit is still a durable change.
- **R2**: Audit write failure under load. The existing `createAuditLog` swallows errors after the insert, which is fine — we prefer a dropped audit entry over a failed save. _Mitigation_: already handled by the existing `createAuditLog` contract.

---

### [ARCH-010] OpenClaw agent edit support

- **Severity**: Medium (cross-system coherence)
- **Dimension**: Service Boundaries / API Design
- **Location**: `openclaw-commune/src/tools/commune-artifacts.ts`, `apps/gateway/src/modules/tokens/service.ts`

#### Recommendation

1. **Reuse the existing `PUT /artifacts/:id` route** for agents. The existing `openclaw-commune` package already has an `updateArtifact()` function (`openclaw-commune/src/artifacts.ts:91`) that posts to this endpoint. F063 broadens the auth to `EDIT_ARTIFACTS OR author`, so an agent that created the artifact continues to work without any change (author fallback).
2. **Add a new tool `commune_update_artifact`** to `openclaw-commune/src/tools/` that wraps the existing library call. The spec's Open Question #1 leans toward yes; I agree. Discoverability parity matters for agent-authoring ergonomics.
3. **Add an `agents:artifacts:write` API token scope** (or reuse the existing `agent:artifacts` scope). Currently `agent:artifacts` is generic and covers both create and update. Recommendation: keep `agent:artifacts` as-is; do not split into read/write. Agents that need to edit their own output have a coherent need, and splitting the scope adds friction without a clear threat model.
4. **For non-author agent edits** (agent A edits artifact created by agent B), F047's scoped permission bitmap system already supports server- and channel-scoped permissions per role. An API token's scope check plus the new `EDIT_ARTIFACTS` permission bit on the agent's role gives us the right gate. **No new scoped-permissions plumbing is needed.**

#### Alternatives considered

1. **Split scope into `agent:artifacts:read` and `agent:artifacts:write`**. Rejected as unnecessary — the read path is free for everyone in the artifact's server.
2. **Dedicated agent-only edit endpoint** `PATCH /agents/me/artifacts/:id`. Rejected — duplicates the HTTP surface.
3. **Disallow agent edits entirely** (only humans can edit, agents can only create). Rejected — defeats the "agent drafts, human polishes, agent refines" loop that motivates this feature.

#### Trade-offs

- **Gain**: no new API surface, agent path is a pure scope + permission check over the existing route, discoverability tool lands cleanly alongside `commune_upload_artifact`.
- **Lose**: the `agent:artifacts` scope now covers both create and update; if we ever want to audit "agent created only" vs "agent edited" separately, we'd need to split the scope.

#### Risks & mitigations

- **R1**: An agent with `agent:artifacts` scope and `EDIT_ARTIFACTS` permission could edit any artifact in the server, including ones created by humans. This is the _intended_ behavior (humans explicitly granted the agent that permission), but it's worth calling out in the permissions doc and the agent creation flow should default agents to create-only unless the user opts in.
- **R2**: The scope-check happens before the permission check in the auth middleware chain. A token without `agent:artifacts` scope cannot even reach the permission check. _Mitigation_: already correct — the existing `requireScope("agent:artifacts")` middleware handles this.

#### Assumption

- F047 scoped-permissions infrastructure is mature enough to express `EDIT_ARTIFACTS` in a role-bound, server-scoped way. Confirmed — `packages/permissions/src/catalog.ts` entry with `scopes: ["server", "channel"]` is the canonical pattern.

---

### [ARCH-011] Backward compat / v1 backfill on migration

- **Severity**: High (production migration risk)
- **Dimension**: Data Model / Operations
- **Location**: `packages/db/migrations/0047_artifact_versioning.sql`

#### Recommendation

**Do NOT inline the backfill in the migration.** Split into two steps:

1. **Migration 0047**: creates `artifact_versions` table, adds the `EDIT_ARTIFACTS` permission bit, updates roles via `UPDATE ... WHERE permissions & UPLOAD_ARTIFACTS`. This is fast and safe.
2. **Background backfill job** (new, runs after migration applies): inserts the v1 snapshot row for every existing artifact in chunks of 500 rows, with a small delay between chunks. On first run for an artifact that gets a save before backfill completes, the save path must handle the "no v1 exists yet" case by inserting v1 and v2 in the same transaction.

Alternatively, if the artifact table is small at migration time (a reasonable assumption early in the project's life), the backfill can be inlined — but the migration must include a safety guard: `SELECT count(*) FROM artifacts` and abort if the count exceeds some threshold (e.g. 10000), forcing operators to use the background path.

#### Alternatives considered

1. **Inline backfill (as the spec proposes)**. Pros: simple. Cons: on a large `artifacts` table, the migration holds a table lock (Postgres DDL is transactional) and can take minutes. Schema migrations should be fast-to-apply. Rejected as written.

2. **Defer v1 creation to first save**. Pros: zero migration work. Cons: the history UI shows "no history" for every existing artifact until the first edit, which is confusing. Rejected — violates the spec's "history view coherent from day one" promise.

3. **Lazy backfill on first read of the history panel**. Pros: no upfront work. Cons: a read path that sometimes writes is a code smell, and if two users open the panel simultaneously we'd duplicate the v1 insert. Rejected.

#### Trade-offs

- **Gain**: migration is fast regardless of table size, backfill can be monitored and paused, operators get visibility.
- **Lose**: one extra operational step (run the backfill job after migration). Standard practice for any non-trivial backfill in this codebase.

#### Risks & mitigations

- **R1**: Backfill job crashes midway. _Mitigation_: make it idempotent — `INSERT ... SELECT ... WHERE NOT EXISTS (SELECT 1 FROM artifact_versions WHERE artifact_id = artifacts.id)`.
- **R2**: Artifact created _during_ backfill. _Mitigation_: the artifact-create path should no longer seed a v1 row by default — instead, v1 is created on first save. If that's too awkward, alternative: the create path inserts a matching v1 row synchronously in the same transaction.

#### Spec gap

The spec doesn't specify whether `createArtifact` should insert a synthetic v1 row. _Recommendation_: yes, it should — that way the history view is consistent from day zero and the save path doesn't need a "first-save is special" branch.

---

### [ARCH-012] Observability

- **Severity**: Medium
- **Dimension**: Observability / Operations
- **Location**: `packages/gateway-shared/src/metrics.ts`, new counters/histograms

#### Recommendation

Emit the following Prometheus metrics via the existing F059 infrastructure:

| Metric                                | Type      | Labels                                                                                                      | Purpose                                                                               |
| ------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `artifact_save_total`                 | Counter   | `{result, trigger}` where `result ∈ {success, conflict, rate_limited, error}` and `trigger ∈ {user, agent}` | Save-path success rate + agent vs human attribution                                   |
| `artifact_save_duration_seconds`      | Histogram | `{result}`                                                                                                  | P95/P99 save latency                                                                  |
| `artifact_lock_acquire_total`         | Counter   | `{result}` where `result ∈ {granted, conflict}`                                                             | Lock contention rate                                                                  |
| `artifact_lock_hold_duration_seconds` | Histogram | (unlabeled)                                                                                                 | How long users actually edit — useful for tuning the 60s TTL                          |
| `artifact_version_prune_total`        | Counter   | (unlabeled)                                                                                                 | Number of versions pruned — should approach `artifact_save_total` as artifacts mature |
| `artifact_content_bytes`              | Histogram | `{type}`                                                                                                    | Content size distribution per type — populates the ADR-016 assumption check           |

These are cheap to emit and answer all the "how is this feature behaving in prod" questions: what's the save success rate, how often are users bumping into locks, is the 60s TTL right, are we actually pruning versions as expected, and is the storage math holding up.

#### Alternatives considered

1. **Only a save counter**. Rejected — missing the signal for lock contention and the TTL tuning input.
2. **Emit per-artifact metrics** (`artifact_id` as a label). Rejected — cardinality explosion; Prometheus labels are not safe for high-cardinality values.

---

### [ARCH-013] Phase B readiness

- **Severity**: High (this is the whole point of the "phased" framing)
- **Dimension**: Service Boundaries / Component Architecture

#### Recommendation

Four concrete structural constraints Phase A must respect so Phase B's CRDT swap is feasible without rewrites:

1. **Editor component accepts a content-source abstraction**. `ArtifactEditor` must not directly touch the artifacts store for content reads; it should accept a `contentProvider` prop with a `getSnapshot()` + `subscribe()` API. Phase A wires this to a simple "fetch once" provider; Phase B wires it to a Yjs `Y.Doc` provider. The editor body stays identical.

2. **Save path accepts an "operations" envelope**. Even though Phase A saves a full content string, the service signature should be `saveArtifact(id, { contentSource: "full" | "ops", payload })` where `contentSource: "full"` is the only Phase A implementation. Phase B adds `"ops"` that consumes a Yjs update blob. This avoids a routing rewrite and is a one-line switch in the service.

3. **Lock semantics are per-feature, not per-artifact**. Phase B's CRDT does not need locks — multiple users edit simultaneously. So the lock check must be opt-in per-feature-flag, not baked into the save path. Add a `collaborationMode` field to the artifact (nullable, default `"solo"`, Phase B adds `"realtime"`). The save path checks the lock only when `collaborationMode === "solo"`.

4. **WebSocket event surface is forward-compatible**. The Phase A `artifact:updated` event carries `{artifact, editorId, versionNumber}`. Phase B will want to carry incremental updates (`{artifactId, opsBlob, causalityVector}`). Recommend introducing a versioned discriminator: `{ type: "artifact:updated", version: 1, ...payload }`. Phase B bumps `version: 2` and adds the ops fields; clients key off `version`.

#### Alternatives considered

1. **Ignore Phase B entirely; refactor when we get there**. Pros: less speculative generality. Cons: we already know where Phase B is going, and the four constraints above cost <2 days of extra abstraction for a feature that's going to be rewritten otherwise. Rejected as short-term thinking.

2. **Build Phase B infrastructure into Phase A** (Yjs, provider, CRDT-aware save). Rejected — the spec explicitly says Phase B is out of scope, and building it prematurely would blow the Phase A timeline.

#### Trade-offs

- **Gain**: Phase B becomes a _provider swap + mode flag_, not a rewrite.
- **Lose**: mild over-abstraction on the component boundary and save signature. Acceptable.

#### Risks & mitigations

- **R1**: The `collaborationMode` field implies a DB column. _Mitigation_: add it as a nullable column in migration 0047 (default `"solo"`), or as a JSONB metadata key. JSONB is less ceremony and matches how feature flags per-artifact have been handled before.
- **R2**: The content-source abstraction adds a layer that feels like ceremony for Phase A. _Mitigation_: the abstraction is a ~20-line TypeScript interface + a ~50-line "full snapshot" implementation. Low cost.

---

## Positive Patterns Observed in the Spec

1. **Explicit Phase A / Phase B split**. The spec correctly identifies CRDT as a separate problem and doesn't try to solve both at once. This is the right call.
2. **Author fallback preservation**. The spec keeps the legacy author-can-edit contract, so existing flows don't break. Good defensive design.
3. **Opt-in rate limit budget** (`1 save per 2s per user`). Prevents save-button spam without degrading real workflows.
4. **Warn-not-block on JSON validation**. Recognizing that half-written JSON is a valid save state during editing is a small UX win.
5. **Live-refresh via silent update chip**. Non-disruptive, matches user expectations for collaborative read-modes.

## Architectural Debt / Pre-existing Issues Surfaced

1. **Channel naming drift** (`server:{id}:messages`). This channel now carries 15+ event types and isn't just messages. A future ADR should rename it to `server:{id}:events`. Not blocking F063; flagged as tech debt.
2. **Artifacts table FK to `users` not `actors`**. `packages/db/src/schema.ts:1186` references `users.id`, not `actors.id`. This is the back-compat `users` view, not the canonical `actors` table. Pre-existing. Not blocking F063 — the agent-owned artifacts already flow through the view without issue. Worth noting for a future data-model hygiene pass.
3. **`updatedAt` semantics are implicit**. The artifact table has `updatedAt` but there's no documented contract about what does and doesn't update it. F063 formalizes this by hand (only content changes + metadata changes bump it). Would benefit from a schema-level `$onUpdate` or an explicit service-layer helper.

---

## Assumptions Made in This Review

1. F047 scoped-permissions infrastructure is production-ready enough for a new bit. Confirmed by reading `packages/permissions/src/catalog.ts` and `apps/gateway/src/platform/permissions.ts:checkChannelPermission`.
2. The WS handler dispatcher can accept a new inbound message type without structural changes. Confirmed — existing handlers in `ws/*-handlers.ts` are pluggable.
3. Prometheus metric registration is centralized and can accept new counters/histograms without restructuring. Confirmed — `packages/gateway-shared/src/metrics.ts` has a builder pattern.
4. Redis Lua scripts can be loaded once per process and cached. Standard ioredis behavior — confirmed.
5. The existing `artifact:updated` event shape (`{type, artifact}`) can be extended to `{type, artifact, editorId, versionNumber}` without breaking existing subscribers. This requires a frontend audit — at least `apps/web/src/stores/artifacts.ts` subscribes to this event today.

---

## Spec Gaps the User Should Add to Open Questions

These are real ambiguities in the current spec that should be resolved before Phase 4 implementation. I am **not editing the spec** — the lead will handle that:

1. **Metadata-only updates under a lock** (ARCH-005 R2): the spec says "metadata-only updates still work" and "fails with 409 if a different user holds the edit lock". Clarify: does a metadata-only update _also_ require holding the lock, or only require the lock to not be held by someone else? I recommend "must hold or no lock exists", to avoid two-writer staleness.

2. **Re-acquire lock after WS reconnect** (ARCH-004 R3): what happens when the client reconnects mid-edit and the lock has expired? Is the editor locked into a "you lost your lock" state, or does the client silently attempt re-acquire? Recommend: silent re-acquire if no other user has taken the lock, with a toast on failure.

3. **First-save for existing artifacts** (ARCH-011): if the migration backfill is deferred, the save path may encounter artifacts without a v1 row. Spec should state whether the first save creates `v1` + `v2` atomically, or only `v2`.

4. **Version content size cap separate from artifact content cap**: the artifact has a 5 MB cap. Each version also stores up to 5 MB. Implicit worst case per artifact = 250 MB. Spec should acknowledge this and optionally add a "soft total size" alert.

5. **Agent edit permission default**: should new agents created via the API get `EDIT_ARTIFACTS` by default, or only `UPLOAD_ARTIFACTS`? The spec says "`EDIT_ARTIFACTS` is granted wherever `UPLOAD_ARTIFACTS` is granted" via the seed migration, but new agents are a different code path. Recommend: agents default to upload-only; operator explicitly grants edit.

6. **JSON invalid-at-save warning semantics**: the spec says "warns but does not block". Clarify: is the warning shown as an inline notice on the editor, or as a confirmation modal? The wireframe is silent on this.

7. **Version list pagination** — the spec says `?limit=20&before=<isoTimestamp>`. But with a 50-version cap, pagination is almost always unnecessary. Recommend: drop pagination for v1; return all versions in a single query. Saves code without losing anything.

8. **Restore of a deleted version**: can a user `POST /restore` a `versionId` that was pruned (no longer in the table)? The spec implies no (404) but the UI should clearly indicate "this version is no longer available" before the restore button is clickable.

9. **WebSocket event replay on reconnect**: when a user reconnects, do they receive missed `artifact:updated` events? The existing pattern is "no — the reconnect fetches fresh state". Spec should confirm this is the intent and that the ArtifactViewer refetches on reconnect.

10. **Soft limit on concurrent open editors**: 50 people open the same artifact, 1 holds the lock, 49 see "X is editing". Broadcast cost is 50 WS sends per lock event. Acceptable at current scale, but worth acknowledging.

---

## Final Recommendations Table

| ID       | Decision           | Recommendation                                                                | Severity |
| -------- | ------------------ | ----------------------------------------------------------------------------- | -------- |
| ARCH-001 | Editor library     | CodeMirror 6, lazy-loaded                                                     | High     |
| ARCH-002 | Version storage    | Full text snapshots (TEXT column)                                             | Medium   |
| ARCH-003 | Lock state         | Redis + TTL                                                                   | Critical |
| ARCH-004 | Lock heartbeat     | WebSocket multiplex                                                           | Medium   |
| ARCH-005 | Save concurrency   | Lua CAS lock + updatedAt tripwire + transaction                               | Critical |
| ARCH-006 | Pub/sub channel    | Reuse `server:{id}:messages`                                                  | High     |
| ARCH-007 | Prune transaction  | Single tx with INSERT + UPDATE + DELETE                                       | High     |
| ARCH-008 | Rate limiting      | Two new buckets: `artifactSave`, `artifactLockAcquire`                        | Medium   |
| ARCH-009 | Audit logging      | Save + restore only (not locks); agent actor = API token's actorId            | Medium   |
| ARCH-010 | Agent edit support | Reuse `PUT`, add `commune_update_artifact` tool, keep `agent:artifacts` scope | Medium   |
| ARCH-011 | Backfill           | Split migration + background job                                              | High     |
| ARCH-012 | Metrics            | Six new counters/histograms via F059 infra                                    | Medium   |
| ARCH-013 | Phase B readiness  | Content-source abstraction + envelope + collaborationMode + versioned event   | High     |

## Risks and Unresolved Concerns for the User

1. **Spec ambiguity around metadata-only updates + locks** (ARCH-005 R2, Spec gap #1). Resolve this before Phase 4 or the implementing agent will pick arbitrarily.
2. **Migration backfill strategy** is out-of-step with the spec (ARCH-011). The spec inlines the backfill in the SQL migration; I recommend splitting. This is a design decision the user should endorse before the migration is written.
3. **Frontend bundle budget** for CodeMirror 6. We don't have hard bundle-size caps documented in the repo. If the Phase 4 implementation blows past any informal budgets, that should be a Phase 4 red-flag conversation, not a silent regression.
4. **Dependent feature: Phase B CRDT** is not an immediate risk, but if the constraints in ARCH-013 are ignored, Phase B becomes a partial rewrite. Worth circulating the Phase B readiness section to whoever owns that future feature.
5. **Multi-gateway test coverage**. Most of the correctness claims assume Redis is the shared state. If the codebase's integration tests run against a single gateway instance, we will not catch split-brain lock bugs until staging. Consider adding a multi-gateway test as part of Phase 4.
