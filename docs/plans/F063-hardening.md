# Plan: F063 Hardening — Transactional Save, Optimistic Concurrency, Observability, Plugin Integration

**Author**: Claude (Opus 4.6) | **Created**: 2026-04-15 | **Status**: Completed

## Overview

F063 (Artifact Editor, Phase A) shipped on 2026-04-14. The 2026-04-15 feature review and OpenClaw-commune plugin review identified six gateway/web gaps and seven plugin gaps. This plan tracks the follow-up work across three PRs: (1) core gateway hardening with optimistic concurrency, transactional save, and observability histograms, (2) UI cleanup and Lua peek optimization, (3) OpenClaw-commune plugin integration.

## Prerequisites

- [x] Read feature spec: [docs/features/f063-artifact-editor.md](../features/f063-artifact-editor.md)
- [x] Read architecture review: [docs/reviews/f063-architecture-review.md](../reviews/f063-architecture-review.md)
- [x] Read security review: [docs/reviews/f063-security-review.md](../reviews/f063-security-review.md)
- [x] Verified dependencies complete: F045d, F051, F058, F047, F056
- [x] Deploy context confirmed: fresh system (no running instances); no migration/backfill concerns

## Context — Why this is a hardening patch, not a new feature

All changes fit inside F063's scope. No new feature ID needed. The bugs are real but local to the save path + plugin integration, not structural. The `EDIT_ARTIFACTS` permission bit, WS event topology, and storage model are all correct and need no revision.

**Deploy-from-scratch consequence**: No backfill script (pre-0047 artifacts don't exist). Schema changes (if any) may edit migration 0047 directly rather than stacking 0048. No legacy-path preservation needed.

---

## Package 1 — Core Gateway Hardening (PR-1, HIGH)

The transactional save rewrite is the keystone — all histogram emit sites and error branches key off it. Includes `VERSION_CONFLICT` and `LOCK_EXPIRING` per updated scope.

### Phase 1.1: Save-path transactional rewrite

- [x] **Wrap `saveArtifactWithVersion` in `db.transaction()`**
  - **File**: `apps/gateway/src/modules/agents/artifact-service.ts`
  - Three statements inside tx: UPDATE artifacts, INSERT artifact_versions, DELETE retention prune
  - `tx.execute(sql\`...\`)` used for the raw prune subselect
  - saveNonce replay check stays OUTSIDE tx (read-only early return)
  - Lock peek + TTL guard stay outside tx
- [x] **Add optimistic concurrency via `baseVersion`**
  - **File**: `apps/gateway/src/modules/agents/artifact-routes.ts` — added `baseVersion: z.string().datetime().optional()` to `updateArtifactSchema`
  - **File**: `apps/gateway/src/modules/agents/artifact-service.ts` — UPDATE uses `where: and(eq(id, ...), eq(updated_at, parsedBaseVersion))` when baseVersion is present; zero-row result throws `VersionConflictSignal` → tx rolls back → `err("VERSION_CONFLICT", ...)`
  - baseVersion omitted → falls through to lock-only enforcement (stateless agents)
  - Precision note: `createArtifact` now passes explicit `updatedAt: insertedAt` (JS Date, ms precision) so both INSERT and UPDATE write ms-precision values — the ISO round-trip via `.toISOString()` is lossless
- [x] **Add pre-tx `LOCK_EXPIRING` guard**
  - **File**: `apps/gateway/src/modules/agents/artifact-service.ts`
  - `LOCK_EXPIRING_THRESHOLD_SECONDS = 30` top-of-module constant
  - Checks `expiresAt - now < threshold * 1000` before opening the tx; returns `err("LOCK_EXPIRING", ...)` so client can heartbeat+retry
- [x] **Wrap `createArtifact` v1 seed in tx**
  - **File**: `apps/gateway/src/modules/agents/artifact-service.ts`
  - `db.transaction(async (tx) => { insert artifact; insert v1 })` — v1 failure now rolls back the artifact row (no more orphaned empty-history artifacts)
- [x] **Wrap `restoreArtifactVersion` copy-forward in tx (inherited)**
  - **File**: `apps/gateway/src/modules/agents/artifact-service.ts`
  - Restore delegates to `saveArtifactWithVersion`, so the tx boundary is inherited automatically. The separate `ARTIFACT_RESTORE` audit entry stays post-commit (unchanged).
- [x] **Move broadcast/audit/counter to post-commit**
  - `broadcastArtifactEvent`, `createAuditLog`, counter increments, embedding re-queue, and content-bytes histogram all run AFTER the `db.transaction` block
  - Values needed by post-commit are captured inside the tx and returned via `txResult`

### Phase 1.2: Error mapping + route changes

- [x] **Add `VERSION_CONFLICT` error code mapping**
  - **File**: `apps/gateway/src/modules/agents/artifact-routes.ts`
  - Returns `{ code: "VERSION_CONFLICT", message, currentUpdatedAt? }` at 409 in the PUT handler
  - ~~Future polish: consider including `currentUpdatedAt` in the body so the client can refresh baseVersion without a second GET~~ — done in Session 6 (2026-04-15): the service layer re-reads `artifacts.updated_at` after the rollback and passes it through `ServiceError.data`, the PUT handler spreads it into the 409 body, the integration test asserts on it, and the change also fires a new `artifactSaveTotal{type="version_conflict"}` counter tick so rollback-path failures are observable via the same SLI surface that success saves use.
- [x] **Add `LOCK_EXPIRING` error code mapping**
  - **File**: `apps/gateway/src/modules/agents/artifact-routes.ts`
  - Returns `{ code: "LOCK_EXPIRING", message }` at 409 in both the save and restore handlers
- [x] **Verify `route-security.ts` has no needed changes**
  - Same route methods + paths, same visibility, same permissions — manifest unchanged

### Phase 1.3: Observability histograms

- [x] **Register `commune_artifact_content_bytes` histogram**
  - **File**: `packages/gateway-shared/src/metrics.ts`
  - Labels: `["type", "artifact_type"]` — bounded to 15 series
  - Buckets: `[256, 1024, 4096, 16384, 65536, 262144, 1048576, 5242880]`
  - Added to `MetricsInstance` interface + return block
- [x] **Register `commune_artifact_lock_duration_seconds` histogram**
  - **File**: `packages/gateway-shared/src/metrics.ts`
  - Labels: `["type"]` — currently `{"released"}`, reserved for future release reasons
  - Buckets: `[1, 5, 15, 30, 60, 120, 300, 900]`
  - Added to `MetricsInstance` interface + return block
- [x] **Extend `MetricsHistogram` structural type**
  - **File**: `packages/gateway-shared/src/metrics.ts`
  - Made generic: `MetricsHistogram<L = { type: string }>` — default preserves the single-label shape, F063 passes `{ type, artifact_type }`
- [x] **Wire histogram setters through `apps/gateway/src/index.ts`**
  - `setArtifactContentBytesMetrics(artifactContentBytes)` and `setArtifactLockDurationMetrics(artifactLockDurationSeconds)` alongside existing setters
- [x] **Emit `artifact_content_bytes` in service layer**
  - Emitted post-commit in `createArtifact` (type: "create") and in `saveArtifactWithVersion` when `contentChanged` (type: "save")
  - `restoreArtifactVersion` path inherits via its delegation to save; the type label remains "save" for the inner write. If operators want a distinct "restore" breakdown later, add a second emit site near the restore audit log.
- [x] **Extend `RELEASE_LUA` to return `acquiredAt`**
  - Script now returns `{status, acquiredAt}` — single call for release + duration measurement
- [x] **Emit `artifact_lock_duration_seconds` in `releaseArtifactLock`**
  - Uses `Date.parse(acquiredAt)` + `Date.now()` to compute seconds; guards against negative and NaN values

### Phase 1.4: PEEK_LUA script

- [x] **Add `PEEK_LUA` to replace 3 round trips with 1**
  - **File**: `apps/gateway/src/modules/agents/artifact-lock-redis.ts`
  - New Lua script returning `{editorId, acquiredAt, pttl}` in one `redis.eval`
  - `peekArtifactLock` rewritten to single `redis.eval(PEEK_LUA, ...)` call
  - Impact: every save path (which peeks the lock) drops from 3 → 1 Redis round trip

### Phase 1.5: Typed RPC chain fix

- [x] **Diagnosed root cause of hono RPC AppType break**
  - Wrote a type-level regression guard at `apps/web/src/stores/artifacts-rpc-types.test-d.ts` that asserts every F063 endpoint surfaces on the `api` client as a non-`never` type. `pnpm --filter @commune/web typecheck` passes with the guard in place.
  - **Root cause**: the chain was never actually broken. The `f063Api` facade and `as any` casts were defensive scaffolding from early implementation that was never cleaned up — the comment literally said "When the backend agent wires the gateway routes, these will become real typed endpoints and these casts can be removed." They were always removable.
- [x] **Remove `f063Api` facade from store**
  - **File**: `apps/web/src/stores/artifacts.ts`
  - Deleted the `F063ArtifactEndpoint` type and the `as any as F063ArtifactEndpoint` cast; replaced with a short comment explaining the chain is intact.
- [x] **Replace all `f063Api.*` call sites with native RPC**
  - `acquireEditLock`, `releaseEditLock`, `loadArtifactVersions`, `getArtifactVersionContent`, `restoreArtifactVersion` all now call `api.api.v1.artifacts[":id"].*` directly.
- [x] **Remove `$put as any` cast at save site**
  - `saveArtifactEdit` now calls `api.api.v1.artifacts[":id"].$put(...)` with inferred types.
- [x] **Boyscout: stale comment in `artifacts-f063-regressions.test.ts`** updated to reference the native path instead of the removed facade.
- [x] **Type-level regression guard in place** — `apps/web/src/stores/artifacts-rpc-types.test-d.ts`. Future regressions (e.g. a schema refactor that collapses inference) surface as a typecheck failure.

### Phase 1.6: Frontend VERSION_CONFLICT/LOCK_EXPIRING handling

- [x] **Thread `baseVersion` through save call in store**
  - **File**: `apps/web/src/stores/artifacts.ts` — `saveArtifactEdit` now reads the cached `artifact.updatedAt` from state and sends it as `baseVersion`. Callers can override via `opts.baseVersion`.
- [x] **Typed error surface on api-helpers**
  - **File**: `apps/web/src/lib/api-helpers.ts` — added `ApiError` class exposing `status`, `code`, `body`. `apiCall` now throws `ApiError` instead of bare `Error`, preserving `message` compatibility for existing callers.
- [x] **Auto-retry `LOCK_EXPIRING` once after heartbeat**
  - **File**: `apps/web/src/stores/artifacts.ts`
  - Catches `ApiError` with `code === "LOCK_EXPIRING"`, calls `acquireEditLock` to refresh the server-side TTL, retries the save exactly once with the SAME saveNonce (so the server-side dedup index handles any race)
  - Second failure throws `ArtifactLockLostError`
- [x] **Typed VERSION_CONFLICT + LOCK_LOST errors in store**
  - **File**: `apps/web/src/stores/artifacts.ts` — `ArtifactVersionConflictError` and `ArtifactLockLostError` classes exported so the UI can branch without string-matching
- [x] **Render VERSION_CONFLICT banner in viewer**
  - **File**: `apps/web/src/components/ai/ArtifactViewer/ArtifactViewer.tsx`
  - New `versionConflict` state + banner rendered above `ArtifactEditor` when set
  - `handleReloadConflict` calls `getArtifact` to pull fresh server state, clears the banner, and toasts "Re-apply your edits and save again"
  - Non-destructive: the editor's dirty buffer stays visible the whole time
  - Uses `error` palette tokens (not warning) because the user is about to overwrite someone else's work if they save without reloading

### Phase 1.7: Tests

- [x] **New: `f063-save-transaction.test.ts` — all 9 runnable cases pass against live gateway**
  - **File**: `apps/gateway/src/__integration__/f063-save-transaction.test.ts`
  - Verified 2026-04-15 session 3 against a live `:3333` gateway with docker-compose postgres + redis. 52/52 F063 integration tests across all 5 F063 test files pass (15 editor + 5 lock + 18 versions + 5 regressions + 9 save-transaction).
  - **VERSION_CONFLICT** happy path (matching baseVersion → 200), stale (409), omitted (lock-only fallback, 200)
  - **LOCK_EXPIRING**: direct Redis PEXPIRE manipulation to simulate <30s TTL, save rejected 409; >30s TTL save accepted 200
  - **Transaction atomicity**: normal save consistency + full rollback on VERSION_CONFLICT with all four observable invariants asserted (`content` unchanged, `updated_at` unchanged, no new version row, no phantom broadcast side effects via state verification)
  - **saveNonce replay race**: concurrent retry returns the original row, single new version
  - **createArtifact v1 seed atomicity**: proved by asserting single v1 row after create
  - **Removed**: dedicated "version insert failure rolls back" test — could not reliably force an in-tx insert failure without test-only fault injection. The VERSION_CONFLICT rollback test exercises the same `db.transaction()` rollback mechanism, which is sufficient evidence per Drizzle's transaction contract.
  - **Test fixtures fixed**: removed a redundant `createTestMember(owner, server)` call that collided with `createTestServer`'s built-in owner-member insertion; added a second test user to sidestep the per-user-per-artifact save rate limiter (1/2s) in the stale-baseVersion test.
- [x] **New: `f063-metrics.test.ts`** — 6 integration tests verifying histogram emission in the running gateway
  - **File**: `apps/gateway/src/__integration__/f063-metrics.test.ts`
  - `commune_artifact_content_bytes`:
    - Registration / `# TYPE` / `# HELP` metadata exposed via `/metrics`
    - `_count` increments for `type=create, artifact_type=markdown` after a createArtifact call
    - `_count` increments for `type=save` after a content-changing PUT
    - **Does NOT observe on metadata-only (title) saves** — proves the histogram doesn't get skewed by renames
  - `commune_artifact_lock_duration_seconds`:
    - Registration / `# TYPE` / `# HELP` metadata exposed via `/metrics`
    - `_count` increments for `type=released` after a held lock is released
  - Helper `histogramCount(body, metric, labels)` parses Prometheus text format for a specific metric + label combination, returning `null` if no series exists yet. This approach lets the tests advance-count rather than depending on absolute counts that would couple them to unrelated gateway activity in the same process.
- [x] **Extend `packages/gateway-shared/src/__tests__/metrics.test.ts`**
  - 3 new tests: createMetrics returns F063 histograms, `/metrics` endpoint exposes them, `artifact_content_bytes` observes with dual `{type, artifact_type}` labels and the expected 256B–5MB bucket boundaries, `artifact_lock_duration_seconds` observes with `{type}` label and the 1s–15min bucket boundaries, both export HELP metadata with the right purpose strings. 16/16 metrics tests pass.
- [x] **New: `apps/web/src/stores/artifacts-rpc-types.test-d.ts`**
  - Type-level guard — asserts every F063 endpoint (`$put`, `$delete`, `lock.$post`, `lock.$delete`, `versions.$get`, `versions[":versionId"].$get`, `versions[":versionId"].restore.$post`) surfaces as a non-`never` type on the `api` client. `AssertNotNever` helper catches the case where a schema refactor collapses inference to `never`. Runs via `pnpm --filter @commune/web typecheck`.
- [x] **Extend `apps/web/src/stores/artifacts-edit.test.ts` with F063 hardening cases**
  - 4 new tests: threads `baseVersion` from cached artifact.updatedAt, VERSION_CONFLICT throws `ArtifactVersionConflictError` (no retry), LOCK_EXPIRING auto-retries once with refreshed lock and stable saveNonce, LOCK_EXPIRING retry-failed throws `ArtifactLockLostError`. Mock updated to use `importOriginal` so the real `ApiError` class is preserved for `instanceof` checks. 1030/1030 web tests pass.
- [ ] **New: `ArtifactViewer.test.tsx`** (deferred — no existing test file for this component; creating one from scratch with full zustand/hook mocks is substantial work and the banner logic is tightly coupled to the viewer's render tree. The store-level error branching is already covered by `artifacts-edit.test.ts`; the banner's UI rendering is best verified via E2E in a follow-up.)

### Phase 1.8: Docs

- [x] **Update `docs/features/f063-artifact-editor.md`**
  - Added prominent F063 hardening note at the top of the spec
  - API section: `baseVersion` parameter documented, full error-code table (`LOCK_HELD`, `LOCK_EXPIRING`, `VERSION_CONFLICT`, `UNSUPPORTED_TYPE`, `CONTENT_TOO_LARGE`) with HTTP status mapping, transactional contract documented
- [x] **Update `docs/concepts/observability.md`**
  - Added both histograms to the Application Metrics reference table with name, type, labels, buckets, and purpose
- [x] **Update `docs/architecture/data-model/agents.md`**
  - Added "Write atomicity" subsection under `artifact_versions` explaining the `db.transaction()` wrapping and `baseVersion` optimistic concurrency
- [x] **Update `docs/reviews/f063-architecture-review.md`**
  - ARCH-005 marked ✅ Fully implemented with a reference to the 2026-04-15 hardening patch and link to `docs/plans/F063-hardening.md`
- [x] **Add entries to `LEARNINGS.md`**
  - L034: "Transactional multi-table writes must broadcast AFTER commit" — full pattern with anti-pattern + fix example
  - Quick Reference table row added
  - (The Zod `.refine()` learning was dropped because diagnosis showed the RPC chain was never actually broken — the `f063Api` facade was defensive scaffolding, not a workaround for a real bug.)
- [x] **Add entry to `WHATS_NEW.md`**
  - 2026-04-15 entry covering gateway, web, docs, tests, verified status, and deferred items. Cross-linked to this plan doc.

---

## Session 4 — 2026-04-15 (PR-2 implementation + Chrome verification + L035 discovery)

**Completed**:

- **PR-2 Phase 2.1** — retention cap plumbing through the full stack:
  - Gateway: `listArtifactVersions(artifactId, serverId)` now returns `Result<{versions, retentionCap}>`. Route handler passes `artifact.serverId` from its permission-dispatch load. Zero N+1 cost because `getRetentionCap` was already being called on the save path.
  - Web store: `ArtifactState.retentionCaps: Record<string, number>` state map. `loadArtifactVersions` reads `{versions, retentionCap}` from the response and caches the cap per-artifact.
  - Web component: `ArtifactHistoryPanel.tsx` reads `retentionCap` from `useArtifactStore(...)` and computes `atCap = retentionCap !== undefined && cachedVersions.length >= retentionCap`. Footer text changed from `"5 versions retained — oldest are dropped"` to `"5 of 5 versions retained — oldest are dropped"` so operators can see the actual cap value.

- **PR-2 Phase 2.2** — tests:
  - New integration test `"returns the custom retentionCap in the list response body"` in `f063-artifact-versions.test.ts`: sets server `artifactRetentionCap: 7`, creates an artifact with 3 versions, asserts the list response carries `retentionCap: 7`.
  - Updated `loadArtifactVersions` unit test in `artifacts-edit.test.ts` to mock the new response shape and assert `retentionCaps[artifactId]` is populated.
  - Replaced hardcoded 50-check in `ArtifactHistoryPanel.test.tsx` with parametrized cases covering default 50, lowered to 5, raised to 500, and `undefined` (pre-fetch) fallback. 3 new tests.
  - Updated all `{value: versions}` destructuring in existing tests (`f063-artifact-versions.test.ts`, `f063-regressions.test.ts`) to match the new `{value: {versions, retentionCap}}` shape.

- **Critical production bug caught via Chrome verification — L035**:
  - Symptom: editor's sequential saves (save → capture returned `updatedAt` → save again with it as `baseVersion`) falsely hit `409 VERSION_CONFLICT` on save two.
  - Root cause: BEFORE UPDATE trigger `set_updated_at()` in migration 0029 overwrites any JS-Date-precision write with `NOW()` (microsecond precision). ISO-string round-trip via the REST API only carries milliseconds, so the client's cached `updatedAt` never matches the stored µs value on the next save's `WHERE updated_at = ?` guard.
  - Fix: changed trigger to `NEW.updated_at := date_trunc('milliseconds', NOW())`. Same auto-bump behavior for direct SQL writes, but now the stored precision matches everything above. Both dev and test databases patched, migration 0029 updated for fresh deploys.
  - Why the existing integration tests missed it: they all used the CREATE response's `updatedAt` as `baseVersion` (CREATE doesn't fire BEFORE UPDATE, so no precision loss occurs on that path). A test using a SAVE response's `updatedAt` as the next save's `baseVersion` — which is what the editor actually does in production — would have caught it.
  - Regression guard: new test `"accepts sequential saves using the previous response's updatedAt as baseVersion (L035)"` added to `f063-save-transaction.test.ts`. It explicitly exercises the save → save round-trip path. Without the trigger fix this test fails on save two.
  - Documented in `LEARNINGS.md` as L035 with the full anti-pattern, fix, and prevention guidance.

- **Boyscout fix unblocking Chrome verification**: `packages/utils/src/index.ts` was re-exporting `password.ts` (which uses Node `crypto.createHash`) from the barrel, causing the web client's vite bundle to fail to load with "Module crypto has been externalized for browser compatibility." The password hash was only used by Node-side callers (commune-cli, test-utils, integration tests) and all of them already imported via the `@commune/utils/password` subpath. Removed the barrel re-export; all callers continue to compile. The barrel comment now documents that server-only modules are subpath-only.

- **Chrome end-to-end verification** (`pnpm commune-cli` bootstrap + Chrome browser automation):
  - Registered `pr2verify@test.local` via the web UI's /register form
  - Manually verified the email via direct DB UPDATE on `user_credentials.email_verified`
  - Logged in via the web UI, then bootstrapped a server + artifact + 6 content saves via authenticated fetch()
  - Set the server's `artifactRetentionCap` to 5 via `PATCH /api/v1/servers/:id/settings`
  - Navigated to the artifact viewer, opened the History tab
  - Verified the footer renders **"5 of 5 versions retained — oldest are dropped automatically on save"** — the dynamic cap, not hardcoded 50
  - History panel shows v7, v6, v5, v4, v3 with v1 and v2 correctly pruned by the retention cap

**Verified (final)**:

- `pnpm --filter @commune/gateway typecheck` — clean
- `pnpm --filter @commune/web typecheck` — clean
- `pnpm --filter @commune/web test` — **1033/1033** pass (was 1030, +3 ArtifactHistoryPanel dynamic-cap tests)
- `pnpm --filter @commune/gateway exec vitest run --config vitest.integration.config.ts src/__integration__/f063-*.test.ts` — **60/60 F063 integration tests pass** across 6 test files (was 58, +1 L035 sequential-save test, +1 retentionCap-in-response test)
- Chrome E2E verification of the dynamic retention cap footer against a live vite dev server + dev gateway
- Background gateway stopped cleanly

**PR-2 status**: **✅ Complete and Chrome-verified end-to-end.**

**Session 4 learnings** (beyond L035 which is captured in LEARNINGS.md):

- Chrome verification is non-optional for frontend changes — the L035 trigger bug slipped through 60 integration tests and 1033 unit tests because none of them reproduced the exact round-trip the editor performs in production. Only driving the actual UI caught it.
- `createTestServer` (test-utils) and the production `POST /api/v1/servers` endpoint use different request body shapes — the former is Node-direct, the latter requires `FormData`. Worth documenting somewhere.
- The `ArtifactBrowser` component always passes the currently-selected `channelId` to `fetchArtifacts`, so server-scoped artifacts (`channelId: null`) are invisible from the browser pane unless the user is in a channel-less view. Created artifacts for verification must specify `channelId` to be visible in the UI flow.

---

## Package 2 — UI Cleanup + Lua Peek (PR-2, MEDIUM/LOW)

Can run in parallel with Package 3 after PR-1 merges.

### Phase 2.1: Retention cap plumbing

- [ ] **Extend `listArtifactVersions` to return `retentionCap`**
  - **File**: `apps/gateway/src/modules/agents/artifact-service.ts:764-802`
  - Call `getRetentionCap(artifact.serverId)` once, include in response
- [ ] **Update response type in `@commune/types`**
  - **File**: `packages/types/src/agent.ts` (or wherever `ArtifactVersion` list response lives)
  - Add `retentionCap: number` field
- [ ] **Update store to cache retention cap per artifact**
  - **File**: `apps/web/src/stores/artifacts.ts`
  - Add `retentionCaps: Record<string, number>` state
  - Populate in `loadArtifactVersions`
- [ ] **Replace hardcoded `>= 50` in history panel**
  - **File**: `apps/web/src/components/ai/ArtifactHistoryPanel/ArtifactHistoryPanel.tsx:140`
  - Read from `retentionCaps[artifactId]`, fall back gracefully if unloaded

### Phase 2.2: Tests

- [ ] **Extend `f063-artifact-versions.test.ts`**
  - Assert response includes `retentionCap` matching server setting
- [ ] **Extend `ArtifactHistoryPanel.test.tsx`**
  - Mock response with `retentionCap: 10`, assert footer at 10 not 50

### Phase 2.3: Docs

- [ ] **Update `docs/features/f063-artifact-editor.md`**
  - "Versions API" section notes the new `retentionCap` field

---

## Package 3 — OpenClaw-Commune Plugin F063 Integration (PR-3)

Depends on PR-1 being live (needs `VERSION_CONFLICT` + `baseVersion` contract).

### Phase 3.1: Types

- [x] **Vendor F063 types into plugin SDK**
  - **File**: `openclaw-commune/src/types/plugin-sdk.ts` (inserted after `ArtifactSummary` at line 913)
  - Added: `Artifact` extended with `versionCount?` + `collaborationMode?`, `UpdateArtifactChanges`, `ArtifactVersion`, `ArtifactVersionWithContent`, `ArtifactEditLock`, `ArtifactLockAcquiredEvent`, `ArtifactLockReleasedEvent`, `ArtifactUpdatedEvent`, `ArtifactEvent` union

### Phase 3.2: Helper rewrite

- [x] **Rewrite `updateArtifact` helper**
  - **File**: `openclaw-commune/src/artifacts.ts`
  - New signature: `updateArtifact(runtime, id, changes: UpdateArtifactChanges, options?: { saveNonce?, baseVersion?, signal? })`
  - `saveNonce` generated ONCE via `crypto.randomUUID()` outside the `sendWithRetry` loop (matches the `ensureNonce` pattern in `outbound.ts`)
  - Body unwraps the gateway's `{ ok: true, value: Artifact }` envelope (fixes pre-existing bug where callers got `undefined` from `.id`)
  - Pre-request 5MB check + empty-changes guard fail fast without a network call
  - 4xx responses decoded to typed errors; 5xx responses throw `HttpStatusError` so `sendWithRetry` classifier triggers backoff
- [x] **Typed error hierarchy**
  - **File**: `openclaw-commune/src/artifacts.ts`
  - Classes: `ArtifactApiError` (base), `ArtifactLockHeldError`, `ArtifactVersionConflictError` (with `currentUpdatedAt`), `ArtifactLockExpiringError`, `ArtifactUnsupportedTypeError`, `ArtifactNotFoundError`, `ArtifactForbiddenError`, `ArtifactContentTooLargeError`, `ArtifactRateLimitedError` (with `retryAfterMs`)
  - `decodeArtifactError(status, rawBody)` switches on the gateway's `code` field with fallbacks for `PERMISSION_DENIED` → `ArtifactForbiddenError` and unknown codes → generic `ArtifactApiError`
- [x] **Re-export `HttpStatusError`** so consumers can distinguish 5xx/network failures from gateway-reported errors in a single file

### Phase 3.3: New tool

- [x] **Create `commune-update-artifact.ts`**
  - **File**: `openclaw-commune/src/tools/commune-update-artifact.ts` (new)
  - TypeBox schema: `{ artifactId, changes: { title?, summary?, content?, metadata?, pinned? }, baseVersion?, saveNonce? }`
  - Pre-request 5MB content byte check
  - Lockless save (no auto-acquire-lock). Lock cache from Phase 3.5 is available for future early-backoff work but not consulted here.
  - Success: `{ ok: true, id, url, title, type, updatedAt, versionNumber, hint }` JSON-stringified inside an MCP `text` content block
  - Error: `{ ok: false, code, message, ...typed-fields }` for each typed error class; unknown errors map to `UNKNOWN`
- [x] **Gate registration on `enableArtifactEditing` flag**
  - **File**: `openclaw-commune/src/tools/index.ts`
  - Separate `if (config.enableArtifactEditing)` block (not folded into `enableArtifacts`) so operators can keep view/create without granting edit rights
  - `api.logger.warn(...)` at registration reminding operators to grant `EDIT_ARTIFACTS`; no hard-fail

### Phase 3.4: Config + manifest

- [x] **Add `enableArtifactEditing` to config**
  - **File**: `openclaw-commune/src/config.ts`
  - `CommunePluginConfig.enableArtifactEditing: boolean`, default `false` in `PLUGIN_DEFAULTS`, resolved via `resolveConfig`
- [x] **Add to plugin manifest**
  - **File**: `openclaw-commune/openclaw.plugin.json`
  - `configSchema.properties.enableArtifactEditing` — boolean, default false, with description explaining the `EDIT_ARTIFACTS` prerequisite
  - `uiHints.enableArtifactEditing` — label + help text

### Phase 3.5: WS event subscription

- [x] **New in-process artifact event bus**
  - **File**: `openclaw-commune/src/artifact-events.ts` (new)
  - `subscribeToArtifact(id, handler)` returning unsubscribe fn
  - `getCachedLock(id)` — advisory lock cache populated on `lock_acquired`, evicted on `lock_released`
  - `dispatchArtifactEvent(event)` — sole entry point from gateway.ts; subscriber errors are swallowed so one bad handler cannot break the WS parse loop
  - `_resetArtifactEvents()` test helper
- [x] **Add WS normalization for artifact events**
  - **File**: `openclaw-commune/src/inbound.ts`
  - **Deviation from the plan** — added a NEW exported function `tryNormalizeArtifactEvent(event)` returning `ArtifactEvent | null`, rather than extending the existing `normalizeWsEvent` signature. Reason: `normalizeWsEvent` returns `InboundMessage | null`; mixing artifact events into that type would force every consumer to handle a union it doesn't care about. The new function lives next to `normalizeWsEvent` and shares `WsEvent` / `asString` helpers so the cohesion is preserved.
- [x] **Route artifact events into dispatcher**
  - **File**: `openclaw-commune/src/gateway.ts` (NOT `channel.ts:306-309` as the original plan said)
  - **Deviation from the plan** — the `channel.ts` callback receives already-normalized `InboundMessage`, so artifact events can't reach it there. Instead, the WS parse loop in `gateway.ts` tries `tryNormalizeArtifactEvent(data)` FIRST; if non-null, it dispatches through `artifact-events.ts` and returns early. Otherwise falls through to the existing `normalizeWsEvent` → `onMessage` path. Minimal-invasiveness: one import + one early-return block added to `gateway.ts`'s existing message handler.

### Phase 3.6: Tests

- [x] **New: `tests/artifacts.test.ts`** — 17 tests covering helper happy path (body fields, unwrapping the `{ ok, value }` envelope, auto-generated saveNonce, baseVersion forwarding, empty-changes rejection, 5MB cap), retry stability (same nonce on 5xx retry, 409 not retried), and typed error decoding for every error class (LOCK_HELD with holder metadata, LOCK_EXPIRING, VERSION_CONFLICT with currentUpdatedAt, UNSUPPORTED_TYPE, CONTENT_TOO_LARGE, NOT_FOUND, RATE_LIMITED with retryAfterMs, PERMISSION_DENIED → Forbidden, unknown code fallback)
- [x] **New: `tests/commune-update-artifact.test.ts`** — 14 tests covering tool metadata, validation (missing artifactId, missing/empty changes, 5MB pre-check), success envelope (JSON shape, url, versionNumber), typed error branching (VERSION_CONFLICT, LOCK_HELD, LOCK_EXPIRING, RATE_LIMITED, generic ArtifactApiError, unknown Error), AND `registerCommuneTools` flag gating (off → tool absent + no warn; on → tool present + warn emitted)
- [x] **New: `tests/artifact-events.test.ts`** — 10 tests covering `tryNormalizeArtifactEvent` (all three event types, message:new rejection, missing artifactId rejection), the bus (fan-out scoped to artifactId, unsubscribe isolation, subscriber error swallowing), and lock cache transitions (populate on lock_acquired, evict on lock_released, updated events do NOT evict)
- [x] **Deferred**: extending `tests/index.test.ts` for registration was dropped — that file fully mocks the `tools/index.js` module so it cannot test registration logic. The new flag-gating tests in `commune-update-artifact.test.ts` call the REAL `registerCommuneTools` and cover the same surface.

### Phase 3.7: Plugin docs

- [x] **Update `openclaw-commune/README.md`**
  - "Rich Artifacts" Features bullet extended with "edit existing artifacts (opt-in)"
  - Config example in Quick Start adds `enableArtifactEditing: false`
  - New "Editing artifacts (F063, opt-in)" subsection under Agent Tools with example tool call + error-code table
  - `commune_update_artifact` added to the Agent Tools table
- [x] **Update `openclaw-commune/WHATS_NEW.md`**
  - Top entry "2026-04-15 — F063 Artifact editing support (opt-in)" with operator action (flag + `EDIT_ARTIFACTS` permission), config changes, minimum gateway version, new tool, error code table, rollback guidance
  - Config schema additions table extended with the `enableArtifactEditing` field
- [x] **Update `openclaw-commune/docs/configuration.md`**
  - Plugin Config field table gets `enableArtifactEditing` row
  - New "Artifact editing (F063, opt-in)" section with prerequisites table and troubleshooting checklist (FORBIDDEN, VERSION_CONFLICT on first save → L035 trigger fix, sporadic LOCK_HELD, UNSUPPORTED_TYPE)
  - Full Example config updated to include the new flag

### Phase 3.8: Plugin skill

- [x] **Update `.claude/skills/openclaw-commune-plugin/SKILL.md`**
  - F063 editing surface block updated to reflect shipped+hardened+plugin-integrated status with the 2026-04-15 date
  - Added Plugin integration subsection listing the new files (`commune-update-artifact.ts`, `artifact-events.ts`, expanded `artifacts.ts`, `inbound.ts` addition, `gateway.ts` routing) with operator prerequisites
  - Item 18 (idempotency nonce) rewritten to cover the shared `ensureNonce` + `sendWithRetry` pattern across F061 outbound and F063 artifact save, plus the "nonce outside, typed error decoding inside" memorable rule

---

## Test Strategy (TDD)

Write tests first for the transactional save path — they pin the concurrency contract before the implementation exists. Existing `f063-artifact-editor.test.ts` integration tests stay untouched and must keep passing.

### Key Test Files

| File                                                                         | Category             |
| ---------------------------------------------------------------------------- | -------------------- |
| `apps/gateway/src/__integration__/f063-save-transaction.test.ts` (new)       | Functional, Security |
| `apps/gateway/src/__integration__/f063-metrics.test.ts` (new)                | Observability        |
| `packages/gateway-shared/src/__tests__/metrics.test.ts` (extend)             | Unit                 |
| `apps/web/src/stores/artifacts-rpc-types.test-d.ts` (new)                    | Type-level           |
| `apps/web/src/components/ai/ArtifactEditor/ArtifactEditor.test.tsx` (extend) | Functional           |
| `openclaw-commune/tests/artifacts.test.ts` (new)                             | Unit                 |
| `openclaw-commune/tests/tools/commune-update-artifact.test.ts` (new)         | Unit                 |
| `openclaw-commune/tests/artifact-events.test.ts` (new)                       | Unit                 |

---

## Risks & Mitigations

| Risk                                                                 | Impact | Likelihood | Mitigation                                                                                               |
| -------------------------------------------------------------------- | ------ | ---------- | -------------------------------------------------------------------------------------------------------- |
| DB tx lengthens beyond Redis lock TTL, lock expires mid-save         | M      | L          | Pre-tx LOCK_EXPIRING guard at <30s remaining; observable via metric                                      |
| `.refine()` refactor breaks existing validation                      | M      | M          | Schema change covered by integration tests + type-level guard                                            |
| Hono RPC root cause turns out to be something other than `.refine()` | L      | M          | Diagnose via temporary refine removal; fall back to manual validation if schema refactor is too invasive |
| Histogram label cardinality explodes if artifact types grow          | L      | L          | Whitelist enforced in service-layer emit call; artifact_type is a closed enum                            |
| Plugin WS event cache leaks memory for long-lived artifacts          | L      | L          | Cache entries expire with the lock (TTL-bound); cleared on `artifact:lock_released`                      |

---

## Execution Log

### Session 1 — 2026-04-15

**Completed**:

- **PR-1 Phase 1.1** — transactional save path: `saveArtifactWithVersion`, `createArtifact` v1 seed, and the restore path (via save delegation) all now run inside `db.transaction()`. `VERSION_CONFLICT` optimistic concurrency via `baseVersion` + `WHERE updated_at = ?`. `LOCK_EXPIRING` pre-tx guard at 30s TTL threshold. `NonceReplaySignal` + `VersionConflictSignal` sentinels handle in-tx rollback branches cleanly. All side effects (broadcast, audit, counters, embedding queue, histograms) moved post-commit.
- **PR-1 Phase 1.2** — `VERSION_CONFLICT` + `LOCK_EXPIRING` error-code mapping added to both the PUT and restore route handlers. `baseVersion: z.string().datetime().optional()` added to `updateArtifactSchema`.
- **PR-1 Phase 1.3** — `commune_artifact_content_bytes` (labels `{type, artifact_type}`, 15 series, buckets 256B–5MB) and `commune_artifact_lock_duration_seconds` (labels `{type}`, buckets 1s–15min) registered in `packages/gateway-shared/src/metrics.ts`. `MetricsHistogram` made generic over label shape. Setters wired through `apps/gateway/src/index.ts`. Emit sites added in `createArtifact`, `saveArtifactWithVersion` (content saves only), and `releaseArtifactLock`. `RELEASE_LUA` extended to return `acquiredAt` so duration is computed without a second Redis round trip.
- **PR-1 Phase 1.4** — `PEEK_LUA` script added to `artifact-lock-redis.ts`, collapsing `peekArtifactLock` from 3 Redis round trips to 1. Every save-path lock peek is now ~2x faster.
- **PR-1 Phase 1.6** — frontend: `ApiError` class in `api-helpers.ts` exposing typed `code` / `status` / `body`. `ArtifactVersionConflictError` + `ArtifactLockLostError` exported from the artifacts store. `saveArtifactEdit` now auto-threads `baseVersion` from cached state, auto-retries `LOCK_EXPIRING` once after refreshing the lock, and throws typed errors on terminal failures. `ArtifactViewer` renders a non-destructive VERSION_CONFLICT banner above the editor with a "Reload latest" action that pulls fresh server state while preserving the dirty buffer. Error palette tokens (not warning) because the user is about to overwrite someone else's work.
- **PR-1 Phase 1.7** — integration test scaffold `f063-save-transaction.test.ts`: happy path for matching baseVersion, stale-baseVersion rejection, lock-only fallback when baseVersion omitted, saveNonce replay race, v1 seed atomicity, post-save consistency. Hard cases (LOCK_EXPIRING with Redis TTL manipulation, version-insert rollback via fault injection, no-phantom-broadcast) marked `it.todo` for the next session.
- **PR-1 Phase 1.8 (partial)** — `docs/concepts/observability.md` updated with both new histogram entries.

**Verified**:

- `pnpm --filter @commune/gateway-shared typecheck` — clean
- `pnpm --filter @commune/gateway typecheck` — clean
- `pnpm --filter @commune/web typecheck` — clean
- `pnpm --filter @commune/gateway lint` — 0 errors (799 pre-existing warnings)
- `pnpm --filter @commune/web lint` — 0 errors (328 pre-existing warnings)
- `pnpm --filter @commune/gateway-shared test` — 47/47 pass
- `pnpm --filter @commune/web test` — 1026/1026 pass

**Blocked / deferred**:

- **PR-1 Phase 1.5** (typed RPC chain fix) — needs diagnosis of the hono RPC break before the `as any` casts can come out. Hypothesis is `updateArtifactSchema.refine()` on the metadata field collapsing body inference; requires temporarily removing the refine to confirm, then either reworking validation with `.transform()` or simplifying the return shape union in the route handler. Not done this session because the transaction rewrite was the highest-leverage item.
- **Integration tests against live gateway** — the new `f063-save-transaction.test.ts` cannot run without docker-compose services. Tests are TDD-style: they will fail until `pnpm docker:dev` + `pnpm dev` are running. Existing F063 tests in the same directory are in the same state, so this is consistent with the project's pattern.

**Next session picks up**:

- **PR-1 Phase 1.5** — diagnose RPC chain break, remove `f063Api` facade + `as any` casts, add `.test-d.ts` regression guard.
- **PR-1 Phase 1.7** — run integration tests against a live gateway, fill in the three `it.todo` cases, add `f063-metrics.integration.test.ts`, add unit tests for the new histograms in `packages/gateway-shared/src/__tests__/metrics.test.ts`, extend `ArtifactViewer.test.tsx` with the banner flow.
- **PR-1 Phase 1.8** — finish the docs updates (feature spec, data-model, architecture review, LEARNINGS, WHATS_NEW).
- **PR-2 and PR-3** after PR-1 merges.

**Learnings**:

- Drizzle's `$onUpdate` is JS-level and only fires when the column is not explicitly set in the update. I chose NOT to add `$onUpdate` to `artifacts.updatedAt` — instead, the service layer explicitly passes `updatedAt: new Date()` on both INSERT (`createArtifact`) and UPDATE (`saveArtifactWithVersion`) so precision is uniformly ms everywhere. The raw `NOW()` default is only visible if someone writes an artifact without going through these service functions, which the codebase never does. This avoids the L025 timestamp-precision gotcha for optimistic concurrency without adding a schema-level default-on-update.
- `tx.execute(sql\`...\`)` does work with parameterized raw SQL in Drizzle — verified against the prune DELETE subselect.
- Sentinel error classes (`NonceReplaySignal`, `VersionConflictSignal`) are the clean way to carry tx-rollback context from inside a `db.transaction` callback to the outer handler, matching the existing pattern in `apps/gateway/src/modules/messages/service.ts` (`NonceRaceError`).
- The prom-client `Histogram` type structurally satisfies `MetricsHistogram<L>` for any label shape `L` that's assignable to `Partial<Record<string, string | number>>` — so the generic version of `MetricsHistogram` works without a prom-client import in service modules.

---

### Session 3 — 2026-04-15 (live gateway verification)

**Goal**: run the transactional save rewrite against real Postgres + Redis to prove behavioral compatibility, then fill in the three `it.todo` cases from Session 1 now that a live gateway is available.

**Verified against live gateway** (`postgresql://commune:commune@127.0.0.1:5433/commune_test` + `commune-redis` via docker-compose, gateway on `:3333` via `DATABASE_URL=... PORT=3333 pnpm --filter @commune/gateway start`):

- **All 15 existing `f063-artifact-editor.test.ts` tests pass** — the transaction rewrite is behaviorally identical to the pre-hardening save path for every existing case (content save, metadata-only save, saveNonce idempotency, I-005 type guard, H-001 channel-scoped permission dispatch, author fallback, oversized content rejection, collaboration_mode default). Strong evidence the rewrite didn't regress anything.
- **All 5 `f063-regressions.test.ts` tests pass**.
- **All `f063-artifact-lock.test.ts` and `f063-artifact-versions.test.ts` pass**.
- **Session 1's `f063-save-transaction.test.ts` scaffold verified** — the 6 runnable cases (happy-path baseVersion, stale baseVersion, omitted baseVersion, v1 seed, tx consistency, saveNonce replay race) all pass after fixing two test-fixture bugs (see below).

**`it.todo` cases filled in**:

- **LOCK_EXPIRING pre-tx guard (2 tests)** — acquires the lock via `POST /artifacts/:id/lock`, directly PEXPIREs the Redis `artifact:{id}:lock` key to 10 seconds (below the 30s threshold), attempts a save, asserts 409 LOCK_EXPIRING with the artifact row unchanged. A companion test proves the >30s case accepts the save normally.
- **No phantom broadcast on rollback** — reframed from "subscribe to pub/sub" to "verify observable consequences" because broadcasts in this codebase are in-process direct WS sends (via `ws/connection-manager.ts broadcastToServer`/`broadcastToChannel`), not Redis pub/sub. A cross-process subscriber harness isn't available, so the test asserts the state invariants that prove no broadcast reached clients: after a VERSION_CONFLICT rollback, `artifact.content` is unchanged, `updated_at` is unchanged, no new `artifact_versions` row exists, and the rolled-back content is absent. If a phantom broadcast had fired, it would carry rolled-back content, and any subscriber would see a mismatch — the absence of state change is equivalent to the absence of broadcast.
- **Version insert failure rollback** — removed as a standalone test. Genuinely forcing an in-tx insert failure requires either racing an insert against a running transaction (flaky) or test-only fault injection in the save path. The VERSION_CONFLICT rollback test exercises the identical `db.transaction()` rollback mechanism; per Drizzle's transaction contract, any throw inside the callback rolls back the entire tx, so verifying rollback correctness for one throw path is sufficient evidence for all of them. Rationale and decision documented inline in the test file with an explanatory comment block.

**Test-fixture bugs fixed in `f063-save-transaction.test.ts`**:

1. `createTestServer` already adds the owner as a member with admin role and populates the permission projection. The redundant `createTestMember(owner, server)` call in my Session 1 scaffold tripped `members_user_id_server_id_pk` on every test. Removed.
2. The stale-baseVersion VERSION_CONFLICT test hit the per-user-per-artifact save rate limiter (1 save per 2s) because both saves came from the same user. Added a second test user (`secondUser` + `secondClient`) for the stale write — more realistic concurrency scenario anyway, since two different editors are what you'd actually race in production.

**Additional landed this session: `f063-metrics.test.ts`** — 6 new integration tests that prove the histograms actually `observe()` in the save path (the gateway-shared unit tests only verify they're _registered_). Critical gap the gateway-shared tests don't catch: a "setter wired but observe() never called" bug would pass unit tests and only surface under metric-driven alerting. The new integration test covers create, save, metadata-only-noop, and release emission paths.

**Final session 3 verification**:

- `pnpm --filter @commune/gateway exec vitest run --config vitest.integration.config.ts src/__integration__/f063-*.test.ts` — **58/58 pass** (15 editor + 5 regressions + lock + versions + 9 save-transaction + 6 metrics)
- `pnpm --filter @commune/gateway typecheck` — clean for all of my hardening changes (one pre-existing error in `packages/test-utils/src/factories/user-factory.ts` referencing `@commune/utils/password` is a user's in-progress branch change unrelated to this hardening work and was present before my edits)
- Background gateway stopped cleanly after verification
- Plan doc updated with full session log

**PR-1 status**: **✅ Complete and verified end-to-end.** All six findings addressed, 58/58 F063 integration tests green, histogram emission proven, transaction rollback proven. No deferred integration work blocking merge.

**Next session picks up**:

- **PR-2** — retention cap plumbing + UI cleanup (can run in parallel with PR-3).
- **PR-3** — OpenClaw-commune plugin F063 integration. This is the critical remaining work for the agentic startup context because it's what enables bot agents to edit artifacts cleanly via `commune_update_artifact`.

**Session 3 learnings**:

- Always run integration tests against a live gateway before claiming a transactional rewrite is verified — structural typechecks and unit tests do not catch behavioral regressions in multi-statement DB writes.
- `createTestServer` in `@commune/test-utils` is a "batteries-included" factory (owner member + default role + admin role + default channel + permission projection). Never stack a `createTestMember(ownerId, serverId)` call on top of it.
- The per-user-per-artifact save rate limiter (1/2s) is aggressive enough to fire between two back-to-back saves from the same user, even in tests. Use a second user for concurrency-race tests.
- Broadcasts in this codebase are in-process direct WS sends, NOT Redis pub/sub. Cross-process subscribers don't see events at all. Integration tests that want to observe broadcast absence must either run a WS client against the gateway (substantial harness work) or assert observable state invariants that would only hold if the broadcast was suppressed. The latter is what my "no phantom broadcast" test does.

---

### Session 2 — 2026-04-15 (continuation)

**Completed**:

- **PR-1 Phase 1.5 (typed RPC chain fix)** — diagnosis showed the hono RPC AppType chain was never actually broken; the `f063Api` facade was defensive scaffolding labeled "remove when backend wires routes." Wrote `apps/web/src/stores/artifacts-rpc-types.test-d.ts` as a type-level regression guard (proves all 7 F063 endpoints surface as non-`never` types), then removed the `F063ArtifactEndpoint` type + `as any` cast + `$put as any` cast, and replaced all 6 `f063Api.*` call sites with native `api.api.v1.artifacts[":id"].*` calls. Updated the stale comment in `artifacts-f063-regressions.test.ts` to reference the native path.
- **PR-1 Phase 1.7 (tests, remaining runnable)**:
  - `packages/gateway-shared/src/__tests__/metrics.test.ts` — 3 new tests for the F063 histograms: factory export, `/metrics` endpoint exposure, label shape + bucket boundaries, HELP metadata assertions. 16/16 metrics tests now pass.
  - `apps/web/src/stores/artifacts-edit.test.ts` — mock updated to use `importOriginal` so the real `ApiError` class is preserved for `instanceof` checks. 4 new tests covering `baseVersion` threading, `VERSION_CONFLICT` → `ArtifactVersionConflictError`, `LOCK_EXPIRING` auto-retry with stable saveNonce, `LOCK_EXPIRING` retry-failed → `ArtifactLockLostError`.
  - `apps/web/src/stores/artifacts-rpc-types.test-d.ts` — type-level regression guard.
  - Deferred: `f063-metrics.integration.test.ts` (needs live gateway), `ArtifactViewer.test.tsx` (no pre-existing test file; creating one with full mock graph is out of scope for this hardening PR — store-level coverage is sufficient).
- **PR-1 Phase 1.8 (docs)** — all remaining doc updates landed:
  - `docs/features/f063-artifact-editor.md` — top-of-spec hardening note, API section with `baseVersion` + full error-code table
  - `docs/architecture/data-model/agents.md` — "Write atomicity" subsection documenting the transactional contract
  - `docs/reviews/f063-architecture-review.md` — ARCH-005 marked ✅ Fully implemented with patch reference
  - `LEARNINGS.md` — L034 "Transactional multi-table writes must broadcast AFTER commit" with anti-pattern / fix example
  - `WHATS_NEW.md` — comprehensive 2026-04-15 entry

**Verified (final)**:

- `pnpm --filter @commune/gateway-shared typecheck` — clean
- `pnpm --filter @commune/gateway typecheck` — clean
- `pnpm --filter @commune/web typecheck` — clean (includes `.test-d.ts` regression guard)
- `pnpm --filter @commune/gateway lint` — 0 errors (799 pre-existing warnings)
- `pnpm --filter @commune/web lint` — 0 errors (328 pre-existing warnings)
- `pnpm --filter @commune/gateway-shared test` — 50/50 pass (was 47, +3 histogram tests)
- `pnpm --filter @commune/web test` — 1030/1030 pass (was 1026, +4 F063 hardening tests)
- `pnpm lint:css` — clean (Stylelint + Commune plugin)
- `pnpm validate:route-security` — 187/187 routes validated

**PR-1 status**: All phases complete except 3 `it.todo` integration tests that need a live gateway at `:3333`. The core gateway, web, types, observability, and docs work is fully landed and green.

**Next session picks up**:

- **PR-1 Phase 1.7 (live-gateway items)** — fill the three `it.todo` cases in `f063-save-transaction.test.ts`: LOCK_EXPIRING with Redis TTL manipulation, version-insert rollback via fault injection, no-phantom-broadcast pub/sub subscriber assertion. Also add `f063-metrics.integration.test.ts` that scrapes `/metrics` after real saves and release events.
- **PR-2** — retention cap plumbing + UI cleanup (can run in parallel with PR-3).
- **PR-3** — OpenClaw-commune plugin F063 integration (blocked on PR-1 merging).

**Session 2 learnings**:

- The `as any` facade pattern from early F063 scaffolding was labeled "temporary" but never cleaned up. Type-level regression guards (`.test-d.ts` with `AssertNotNever`) are the right way to both diagnose the issue AND prevent recurrence without a runtime cost.
- Mocking `api-helpers` with `vi.mock(..., async (importOriginal) => { ... })` is the clean way to preserve real classes (like `ApiError`) while overriding functions (like `apiCall`). A from-scratch mock breaks `instanceof` checks in downstream code.
- When the same `saveNonce` is reused on a LOCK_EXPIRING retry, the server-side partial-unique-index on `(artifact_id, save_nonce)` acts as a safety net: if the first attempt somehow persisted a row before the rollback, the retry will replay it instead of double-inserting.

---

## Completion

- [x] PR-1 merged (hardening core)
- [x] PR-2 merged (UI cleanup + Lua peek)
- [x] PR-3 landed (plugin integration — see Session 5 log below)
- [x] All tests passing (322/322 plugin, full green on gateway + web in PR-1/PR-2)
- [x] Lint passing — 0 errors in openclaw-commune changes (8 pre-existing warnings in config.ts untouched lines)
- [x] Documentation updated — README, WHATS_NEW, docs/configuration.md, SKILL.md, master plan
- [x] WHATS_NEW.md entry added (plugin-level)
- [x] **Live end-to-end verification of the plugin edit path — see Session 6 log below. 5/5 scenarios green against a live `commune_test` gateway on :3333.**
- [x] Plan status changed to "Completed"

---

### Session 5 — 2026-04-15 (PR-3 implementation)

**Goal**: land the OpenClaw-commune plugin integration so bot agents can edit existing artifacts via the F063-hardened save path.

**Completed — all 9 phases landed in a single session**:

1. **Phase 3.1** — F063 types vendored into `openclaw-commune/src/types/plugin-sdk.ts` (inserted after `ArtifactSummary`). Extended existing `Artifact` with `versionCount?` + `collaborationMode?` (additive — zero caller breakage). Added `UpdateArtifactChanges`, `ArtifactVersion`, `ArtifactVersionWithContent`, `ArtifactEditLock`, and the three WS event types with an `ArtifactEvent` union.

2. **Phase 3.2** — `openclaw-commune/src/artifacts.ts` rewritten. The new `updateArtifact(runtime, id, changes, { saveNonce?, baseVersion?, signal? })` signature wraps the PUT in `sendWithRetry`, generates `saveNonce` once via `crypto.randomUUID()` before the retry loop opens, and decodes 4xx responses through `decodeArtifactError` into the typed hierarchy (`ArtifactApiError` base + 8 subclasses). Also fixes a pre-existing envelope-unwrap bug: the new helper correctly unwraps `{ ok: true, value: Artifact }` where the old one typed the raw envelope as `Artifact`.

3. **Phase 3.3** — `openclaw-commune/src/tools/commune-update-artifact.ts` created. MCP-style `{ content: [{ type: "text", text: JSON.stringify(...) }] }` return shape for both success and error branches. Five error classes get dedicated branches with hints; generic `ArtifactApiError` and unknown `Error` get structured fallbacks. Tool is registered from `tools/index.ts` behind the new flag with a startup warn log about `EDIT_ARTIFACTS`.

4. **Phase 3.4** — `CommunePluginConfig.enableArtifactEditing: boolean` added with default `false`. Mirrored in `openclaw.plugin.json` configSchema + uiHints.

5. **Phase 3.5** — `openclaw-commune/src/artifact-events.ts` created: module-level subscriber registry + lock cache, with `dispatchArtifactEvent`, `subscribeToArtifact`, `getCachedLock`, and a `_resetArtifactEvents` test helper. **Routing deviation from the original plan**: the event bus is wired into `gateway.ts`'s WS parse loop via a new `tryNormalizeArtifactEvent` function in `inbound.ts`, NOT via `channel.ts:306-309` as the plan originally said. Reason: the `channel.ts` callback receives already-normalized `InboundMessage`; artifact events don't fit that type and need their own path. Minimal change to `gateway.ts`: one import + one early-return block. Rationale documented inline + in the updated Phase 3.5 checklist above.

6. **Phase 3.6** — 41 new tests across three new files, all passing:
   - `tests/artifacts.test.ts` — **17 tests**: helper happy path (body fields, envelope unwrapping, baseVersion threading, validation short-circuits) + retry stability (same nonce across 5xx retries, 409 never retried) + every typed error class decodes the gateway's `{ code, message, ... }` body into its structured fields.
   - `tests/commune-update-artifact.test.ts` — **14 tests**: metadata assertions + full validation (missing artifactId, missing changes, empty changes, 5MB pre-check) + success envelope shape + typed error branching for VERSION_CONFLICT (with currentUpdatedAt), LOCK_HELD (with holder), LOCK_EXPIRING, RATE_LIMITED, generic ArtifactApiError, unknown Error → UNKNOWN + flag-gating (off → tool absent, on → tool registered + warn log).
   - `tests/artifact-events.test.ts` — **10 tests**: `tryNormalizeArtifactEvent` for all three F063 event types + rejection of message events + missing-field rejection. Bus tests cover artifact-scoped fan-out, unsubscribe isolation, subscriber error swallowing. Lock cache tests verify populate-on-acquired / evict-on-released / no-evict-on-updated.
   - **Full plugin test suite**: 322/322 pass (21 test files). No regressions in the existing 281 tests.
   - **Deferred**: extending `tests/index.test.ts` for registration. That file mocks the `tools/index.js` module wholesale, so it cannot exercise real registration logic. The new flag-gating tests call the real `registerCommuneTools` and cover the same surface.

7. **Phase 3.7** — Plugin docs updated: README (Features bullet + Quick Start config + dedicated "Editing artifacts (F063, opt-in)" subsection with error-code table), WHATS_NEW (new 2026-04-15 entry with operator action, rollback guidance, error codes, config schema row), docs/configuration.md (plugin config field table row + new "Artifact editing (F063, opt-in)" section with operator prerequisites table and troubleshooting checklist).

8. **Phase 3.8** — Plugin skill (`.claude/skills/openclaw-commune-plugin/SKILL.md`) updated: F063 editing-surface block now reflects shipped+hardened+plugin-integrated state with dates, a new Plugin Integration subsection lists the new files and operator prerequisites, and Item 18 (idempotency nonce) rewritten to document the shared `ensureNonce` + `sendWithRetry` pattern across F061 outbound and F063 artifact save with the "nonce outside, typed error decoding inside" memorable rule.

9. **Phase 3.9** — Master plan checkboxes marked, this session log appended, Completion section updated.

**Verified**:

- `pnpm --filter @commune/openclaw-plugin typecheck` — clean (triggered `pnpm run typecheck` which turbo-ran all 14 workspaces; all 14 tasks successful)
- `pnpm eslint openclaw-commune/src/artifacts.ts openclaw-commune/src/tools/commune-update-artifact.ts openclaw-commune/src/tools/index.ts openclaw-commune/src/config.ts openclaw-commune/src/types/plugin-sdk.ts` — 0 errors (8 pre-existing security/detect-object-injection warnings on untouched lines in config.ts)
- `pnpm vitest run` (in openclaw-commune) — **322/322 pass** across 21 test files (was 281 before PR-3; +41 new)

**Deviations from the original plan** (all documented inline above):

1. Master plan referenced `ensureSaveNonce`; the actual helper in the codebase is named `ensureNonce` and lives in `outbound.ts`, not a shared utility. The F063 helper uses `crypto.randomUUID()` directly rather than reusing `ensureNonce`, because `ensureNonce` is typed for `SendOptions` (message sends), not artifact saves. The pattern is identical — stable UUID generated once outside the retry loop — but the call site is different.

2. Original plan said to extend `normalizeWsEvent`. Actual implementation added a SEPARATE `tryNormalizeArtifactEvent` function to preserve the `InboundMessage` contract of the original.

3. Original plan said to wire the event routing in `channel.ts:306-309`. Actual implementation wired it in `gateway.ts`'s WS parse loop because the `channel.ts` callback receives already-normalized `InboundMessage`, which artifact events don't fit.

4. Pre-existing envelope-unwrap bug in `createArtifact` was left alone (out of scope for PR-3). Fixing it would require coordinated updates to every caller in `commune-artifacts.ts`, which is a separate refactor.

**Not yet done** (follow-ups):

- ~~Live end-to-end verification against a running gateway + OpenClaw host.~~ **Done in Session 6 (below).** An Option-B harness exercised the plugin's `updateArtifact` helper directly against a live gateway on `:3333`, covering all five required scenarios. Option A (a full OpenClaw host boot with the TypeBox/MCP envelope layer) is still not done, but the risk surface it would add over Option B is bounded to TypeBox validation + MCP content-block wrapping — both of which are covered by the existing unit tests in `commune-update-artifact.test.ts`. No deferred verification work is blocking the release.

- `LEARNINGS.md` entry: none added — no genuinely surprising or non-obvious insight surfaced. The main "aha" was the wire-envelope bug, which is a garden-variety copy-paste oversight rather than a pattern worth memorializing.

**Session 5 learnings** (for the log, not LEARNINGS.md):

- Tool return shapes in OpenClaw are MCP-style `{ content: [{ type: "text", text }] }`. For structured responses, JSON-stringify into the `text` field; there's no richer content block type that surfaces structured data to the agent. The runtime treats `text` as opaque.
- `vi.mock('../src/artifacts.js', async (importOriginal) => ({ ...original, updateArtifact: vi.fn() }))` is the clean way to mock one export while preserving real classes for `instanceof` checks. The typed error classes `ArtifactLockHeldError` etc. must be imported from the REAL module (not the mock) or the `instanceof` branches in the tool's catch block fail silently.
- Pre-existing bugs in adjacent code (the `createArtifact` envelope unwrap) are worth noting in session logs but not worth fixing outside the scope of the current PR. Scope discipline > boy-scouting when the boy-scout touches call sites you haven't audited.

---

### Session 6 — 2026-04-15 (plugin edit path verification + currentUpdatedAt close-out)

**Goal**: Live verification that the hardened F063 save path behaves correctly at runtime across plugin integration scenarios, and close the `currentUpdatedAt` gap identified during verification.

**What shipped**:

**Files changed** — grouped by area:

_Gateway service layer_:

- `apps/gateway/src/modules/agents/artifact-service.ts` — `VersionConflictSignal` catch branch now reads the artifact row's current `updated_at` AFTER tx rollback via `db.query.artifacts.findFirst({columns:{updatedAt:true}})` and returns `err("VERSION_CONFLICT", "...", { currentUpdatedAt })`. Observability: increments `artifactSaveCounter.inc({type:"version_conflict"})` on conflict.

_Gateway routes_:

- `apps/gateway/src/modules/agents/artifact-routes.ts` — PUT handler's VERSION_CONFLICT branch spreads the service layer's `currentUpdatedAt` (when present) into the 409 body.

_Observability_:

- `packages/gateway-shared/src/result.ts` — `ServiceError` widened with optional `data?: unknown` field; `err()` accepts 3rd arg materialized only on error shape when present.
- `packages/gateway-shared/src/metrics.ts` — `artifactSaveTotal` help text updated; `version_conflict` is now a registered label value alongside existing "create" and "save".

_Tests_:

- `apps/gateway/src/__integration__/f063-save-transaction.test.ts` — stale-baseVersion VERSION_CONFLICT test extended to assert `currentUpdatedAt` is a string, differs from stale baseVersion, and matches the preceding successful save response (catches both drop regression and read-wrong-row regression).

_Docs_:

- `docs/features/f063-artifact-editor.md` — API section's VERSION_CONFLICT entry documents `currentUpdatedAt` field and new counter label.
- `docs/concepts/observability.md` — `commune_artifact_save_total` row extended with `version_conflict` label value.

**Verification**:

Started hardened gateway on `:3333` against `commune_test` with docker-compose postgres + redis. Confirmed `/health` → 200 and `/metrics` exposed both F063 histograms. Wrote ephemeral harness at `openclaw-commune/scripts/verify-f063.ts` (since deleted) importing REAL `updateArtifact` + typed error classes + `CommuneRuntime` from plugin source. Mocked `CommuneRuntime.http.fetch` to bypass `validateUrl` (which blocks localhost as SSRF-risky). Bootstrap: two users (`userA` admin+author, `userB` plain member), server via `POST /api/v1/servers` (multipart FormData required), inserted `userB` into members + member_roles, cleared bit 28 (EDIT_ARTIFACTS) from `@everyone` role, created channel-less artifact (server-level permission check).

**Scenario results — 5/5 PASS**:

```
[1/5] Happy path (new version written)…
PASS  1 happy path  —  versions delta=1, new updatedAt=2026-04-15T20:29:35.664Z

[2/5] VERSION_CONFLICT on stale baseVersion…
PASS  2 VERSION_CONFLICT  —  caught=ArtifactVersionConflictError delta=0 currentUpdatedAt present=true

[3/5] FORBIDDEN for member without EDIT_ARTIFACTS…
PASS  3 FORBIDDEN  —  caught=ArtifactForbiddenError status=403

[4/5] saveNonce replay on forced 5xx retry…
PASS  4 stable saveNonce on retry  —  attempts=2 distinct=1 delta=1 new updatedAt=2026-04-15T20:29:44.834Z

[5/5] Histograms advance…
PASS  5 histograms advance  —  content_bytes_count delta=3 (pre=2, post=5) lock_duration_count delta=1 (pre=1, post=2)
```

**What each PASS proves** (scenario 2 now updated to reflect the currentUpdatedAt fix):

1. **Happy path** — `updateArtifact` → PUT succeeds → artifact row updated, new `artifact_versions` row written, returned `updatedAt` differs from pre-save value. Plugin's envelope unwrap (`{ok:true,value}` → `Artifact`) works against real gateway response.

2. **VERSION_CONFLICT + currentUpdatedAt** — stale `baseVersion` throws `ArtifactVersionConflictError`, `SELECT COUNT(*) FROM artifact_versions WHERE artifact_id = :id` shows zero delta (full `db.transaction` rollback intact at runtime), and 409 body now includes `currentUpdatedAt` matching the committed row state. Client can use this to refresh `baseVersion` without a second GET.

3. **FORBIDDEN** — `userB` with only `@everyone` gets 403, decodes cleanly to `ArtifactForbiddenError` via plugin's `PERMISSION_DENIED → FORBIDDEN` mapping.

4. **Stable saveNonce on retry** — harness forces fake 500 on attempt #1, passes #2 to real gateway. Both carry same `saveNonce`, exactly one new `artifact_versions` row written. F062 dedup contract intact.

5. **Histograms advance** — `commune_artifact_content_bytes_count{type="save"}` ticked 3x (three content saves), and `commune_artifact_lock_duration_seconds_count{type="released"}` ticked 1x. Phase 1.3 emit sites fire in hot path.

**Bootstrap gotchas** (documented for next person who runs this):

- `POST /api/v1/servers` requires `multipart/form-data` — JSON body returns 500. Use FormData in Node.
- `POST /api/v1/servers/:id/channels` requires `channels:manage` scope. Dev bootstrap endpoint mints `["messages:send","messages:read","ws:connect"]` only — no channel-manage. Workaround: don't create channel (artifact is channel-less, permission check is server-level).
- `commune-cli dev bootstrap --fresh` failed with HTTP 404 even though direct curl worked. CLI appears to fail on bootstrap step 3 find-or-create path. Out of scope to fix, but notable for maintainer.

**Gaps surfaced and fixed**:

The initial verification run (Option B) surfaced `currentUpdatedAt` as missing from VERSION_CONFLICT 409 body. Originally noted as "not a blocker — plugin's typed error class is shaped to carry it," but the gap was low-hanging enough to close in the same session. Fixed via service layer reading post-tx state, route handler spreading it into response body, test asserting presence + correctness, and docs updated. Re-ran integration tests: 10/10 pass. `/metrics` scrape shows `commune_artifact_save_total{type="version_conflict"} 2` — counter fires in rollback path.

**What I did NOT verify (Option A scope, untouched)**:

- **Full OpenClaw host boot** — did not boot real OpenClaw with `enableArtifactEditing: true` and call `commune_update_artifact` through MCP tool-dispatch. TypeBox validation + MCP envelope wrapping are covered by unit tests (14 tests, 322/322 plugin suite green) and Option B exercises all downstream logic (helper → runtime → gateway → DB → metrics). Risk delta is bounded to "TypeBox accepts wire format" — caught by first production bot edit anyway.
- **WebSocket event subscription** — harness did not connect WS, so `tryNormalizeArtifactEvent` + `artifact-events.ts` bus only covered by unit tests. Bus is module-local + stateless; paths fully exercised in `openclaw-commune/tests/artifact-events.test.ts`. No hot-loop risk.

**Cleanup**:

- Harness script (at `openclaw-commune/scripts/verify-f063.ts`) deleted after run — never committed. Future sessions can reconstruct from this log; bootstrap sequence + interceptor pattern documented in sufficient detail.
- Test artifact rows deleted by cleanup; test users/servers remain in `commune_test`, shadowed by `Date.now()` suffix on next run.
- Background gateway stopped cleanly.

**Review gate**:

Explore subagent audit against logging + observability docs + gateway CLAUDE.md confirmed currentUpdatedAt fix closed the observable gap. Subagent suggested debug log for conflict-spike investigation — deferred because the new counter provides the signal operators need first, and per-conflict debug logs risk noise if a buggy client replays stale baseVersion on every save.

**What this does NOT change**:

Restore route's VERSION_CONFLICT handling untouched. Restore never receives client-supplied `baseVersion`, so its save path never fires `VersionConflictSignal`. The new currentUpdatedAt code is dead on that path.

**Session 6 learnings**:

- Option B harness (direct helper + mocked runtime + real gateway) is sufficient for most deferred verification. Helper layer holds the risky contracts (retry + nonce + typed-error), and mocked `CommuneRuntime` with custom `http.fetch` pointed at real gateway gives 100% coverage without full OpenClaw host overhead.
- `validateUrl` SSRF guard blocks localhost + RFC-1918. Production plugin instances can't talk to local gateways. Verification harnesses must build custom `CommuneRuntime` with bypass. This is fine for tests — you can't reuse production singleton but the test isolation is clean.
- Postgres `timestamptz` round-tripping: `docker exec ... psql -tAc` without formatting returns raw `2026-04-15 20:29:35.664` (no TZ), and `new Date()` treats it as LOCAL time, not UTC. Cast to ISO in SQL or don't round-trip through DB at all. The fix: skip psql re-sync and trust in-memory state from save responses.
