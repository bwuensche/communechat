# Security Review: F063 — Artifact Editor with Phased Collaboration

**Date**: 2026-04-14
**Reviewer**: security-reviewer agent
**Scope**: Design-phase review — spec + architecture review only; no implementation exists
**Files Reviewed**: `docs/features/f063-artifact-editor.md`, `docs/reviews/f063-architecture-review.md`,
`docs/adr/015-f063-editor-library-choice.md`, `docs/adr/016-f063-artifact-version-storage.md`,
`apps/gateway/src/modules/agents/artifact-routes.ts`,
`apps/gateway/src/modules/agents/artifact-service.ts`,
`apps/gateway/src/platform/permissions.ts`,
`apps/gateway/src/platform/route-security.ts`,
`packages/gateway-shared/src/csrf.ts`

---

## Severity Summary

| Severity  | Count  |
| --------- | ------ |
| Critical  | 0      |
| High      | 4      |
| Medium    | 8      |
| Low       | 4      |
| Info      | 5      |
| **Total** | **21** |

## Shippability Verdict

The design is shippable after the four High findings are addressed. None of the issues are blockers in isolation, but H-001 (channelId scope gap on PUT broadening), H-003 (409 lock-holder identity leak), and H-004 (agent implicit edit on `agent:artifacts` scope) are straightforward spec amendments with no architectural cost. H-002 (version-ID enumeration against removed members) requires one additional server-boundary lookup on the version read paths, which the existing pattern already handles for `GET /artifacts/:id`. The Medium findings are collectively a Phase 4 test coverage and implementation discipline issue — most resolve to "add validation and add rate-limit call", patterns already well-established in this codebase.

---

## High Priority

### [H-001] AuthZ: PUT broadening does not enforce channelId scope on the EDIT_ARTIFACTS check

**Category**: Authorization
**Location**: Spec — API Changes section; current `artifact-routes.ts:130–142` for reference
**ARCH Overlap**: None (gap in the spec)

**What can go wrong**: The spec states `PUT /artifacts/:id` auth becomes `EDIT_ARTIFACTS on the artifact's server (or channel if channelId set) OR original author`. However, looking at the current route implementation (lines 130–142), `updateArtifact` is called with only `(id, userId, body)` — no `serverId` is passed; the service fetches the artifact and performs the author check. The spec's description of the new auth ("on the artifact's server or channel if channelId set") implies the permission check uses the artifact's stored `channelId`. But the spec does not state explicitly that the route handler must:

1. Fetch the artifact first to discover its `serverId` / `channelId`.
2. Call `checkChannelEditArtifacts(userId, artifact.channelId)` when `channelId` is non-null, not `checkEditArtifactsPermission(userId, artifact.serverId)`.

Without this ordering, an implementer might do a server-level `EDIT_ARTIFACTS` check. An attacker in Server A who has `EDIT_ARTIFACTS` at server level but NOT in a restricted channel could edit channel-restricted artifacts by hitting the server-level check and bypassing the channel-level deny. The existing `checkChannelViewArtifacts` and `checkChannelUploadArtifacts` helpers in `permissions.ts` already follow the channel-first pattern (lines 608–638) — the new EDIT check must mirror it.

**Recommendation**: Amend the spec API Changes section to explicitly state:

> Permission check order for `PUT /artifacts/:id`: (1) Fetch artifact by ID; if not found, 404. (2) If `artifact.channelId` is set, call `checkChannelEditArtifacts(userId, artifact.channelId)`; otherwise call `checkEditArtifactsPermission(userId, artifact.serverId)`. Author fallback runs after both checks fail. The `checkChannelEditArtifacts` helper must follow the same `(base & ~deny) | allow` override pattern as `checkChannelViewArtifacts` and `checkChannelUploadArtifacts`.

**Tests to add in Phase 4**:

- User has server-level `EDIT_ARTIFACTS` but a channel deny override; attempts PUT on a channel-scoped artifact → expect 403.
- User has channel-level `EDIT_ARTIFACTS` allow override (above the server baseline); attempts PUT → expect 200.
- Author without `EDIT_ARTIFACTS` on channel-restricted artifact → expect 200 (author fallback).

---

### [H-002] Data Exposure: Version content accessible after permission removal

**Category**: Data Exposure / Authorization
**Location**: Spec — `GET /artifacts/:id/versions/:versionId`; current `artifact-routes.ts:112–126`
**ARCH Overlap**: None

**What can go wrong**: `GET /artifacts/:id/versions/:versionId` returns full content. The spec says auth is `VIEW_ARTIFACTS`. The existing `GET /artifacts/:id` (lines 112–126) correctly fetches the artifact first and checks `VIEW_ARTIFACTS` on `result.value.serverId`. The version endpoint can do the same check against the artifact's server. But there is a subtler gap:

A user who has ever viewed an artifact (and thus seen version IDs from the history list) can note those IDs. If they are subsequently removed from the server (or have `VIEW_ARTIFACTS` revoked via a channel deny override), the spec's wording (`Auth: VIEW_ARTIFACTS`) should mean they are denied on re-request. However, the route design must fetch the _artifact_ to determine its serverId/channelId and then run the channel-scoped check — the version row only stores `artifact_id`, not server or channel context directly. An implementation that checks only server-level `VIEW_ARTIFACTS` (skipping channel override) would allow a user to access channel-restricted version content even if the channel forbids it.

Additionally, version IDs are UUIDs and thus not enumerable, but the spec should state that the version list (`GET /artifacts/:id/versions`) respects the same channel-level `VIEW_ARTIFACTS` check, not just server-level.

**Recommendation**: Amend both `GET /artifacts/:id/versions` and `GET /artifacts/:id/versions/:versionId` in the spec to specify: "Permission check follows artifact's channelId scope — use `checkChannelViewArtifacts` when channelId set, else `checkViewArtifactsPermission`." This mirrors H-001's pattern.

**Tests to add in Phase 4**:

- User with server `VIEW_ARTIFACTS` + channel `VIEW_ARTIFACTS` denied; attempts `GET /artifacts/:id/versions` → expect 403.
- User removed from server entirely; holds a previously fetched version UUID; attempts `GET .../versions/:versionId` → expect 403.
- Cross-server version UUID guess: version ID from server A presented against server B artifact → 404 (not a server-boundary leak since versionId is artifact-scoped, but test ensures no information leak in the 404 response timing).

---

### [H-003] Data Exposure: 409 CONFLICT on lock-held response leaks holder identity to unauthorized callers

**Category**: Data Exposure / Information Leakage
**Location**: Spec — `POST /artifacts/:id/lock` response; `ArtifactEditLock` shape in Interface Contract
**ARCH Overlap**: ARCH-003

**What can go wrong**: When `POST /artifacts/:id/lock` returns 409 because another user holds the lock, the spec says the response contains "held-by info" (implied by the UI requirement: "viewers in edit mode see a disabled editor and a 'Boris is editing' presence badge"). The `ArtifactEditLock` shape includes `editorId`. An attacker who has `EDIT_ARTIFACTS` and can acquire the lock endpoint can thereby discover the identity of another user who is currently editing, regardless of whether that user's profile is visible to the attacker.

More critically: `DELETE /artifacts/:id/lock` is authenticated only as "must be lock holder" (not `EDIT_ARTIFACTS`). Any authenticated user with the artifact's ID could attempt to acquire the lock and read the 409 to enumerate the editorId. For public servers, this leaks the identity of editors of any artifact.

**Recommendation**: The 409 response should only include the `editorId` if the requesting user has `VIEW_ARTIFACTS` on the artifact (which they need to even open the viewer). Since EDIT check has already passed to reach the lock acquisition, `editorId` can be returned safely. However, the spec should explicitly state: "the 409 response includes `editorId` only if the caller has VIEW_ARTIFACTS." Additionally, consider whether `editorId` alone is sufficient and whether the display name should be fetched client-side (via the actors endpoint) rather than included in the lock response, to avoid leaking join metadata.

For the `DELETE /artifacts/:id/lock` endpoint: add an explicit statement that non-lock-holders receive a generic 403, not a response that reveals who holds the lock.

**Tests to add in Phase 4**:

- User A holds lock; User B (with `EDIT_ARTIFACTS` but view-only) attempts lock acquire → 409 with editorId present.
- User C (with neither VIEW nor EDIT on the channel) attempts lock acquire on channel-restricted artifact → 403, no editorId in body.
- User B attempts DELETE on lock held by User A → 403 with generic message, no identity leakage.

---

### [H-004] AuthN/Scope: `agent:artifacts` scope implicitly grants edit rights without explicit operator consent

**Category**: Privilege Escalation / Agent Auth
**Location**: Spec — ARCH-010; `apps/gateway/src/modules/tokens/service.ts:20`
**ARCH Overlap**: ARCH-010

**What can go wrong**: The architecture review (ARCH-010) recommends keeping `agent:artifacts` as a single scope covering both create and update. Currently `agent:artifacts` is described in `service.ts:20` as a valid scope. When F063 broadens `PUT /artifacts/:id` to accept `EDIT_ARTIFACTS OR author`, an agent whose token has `agent:artifacts` scope AND whose role has been granted `EDIT_ARTIFACTS` (which the migration grants wherever `UPLOAD_ARTIFACTS` exists) can now edit any artifact in the server — including artifacts created by humans.

The architect acknowledges this in ARCH-010 R1 but frames it as "intended behavior". The security concern is that **this is a permission expansion that existing token-holders receive silently** when migration 0047 runs. An agent token that was created before F063 and scoped to `agent:artifacts` for upload purposes will, after migration, be able to edit human-authored artifacts if the agent's role had `UPLOAD_ARTIFACTS`. Operators who created agents for create-only purposes may not realize the migration expanded their capabilities.

**Recommendation**: Add an explicit spec note under Data Changes: "The migration UPDATE grants `EDIT_ARTIFACTS` to all roles having `UPLOAD_ARTIFACTS`. Agent roles are included. Operators should audit agent API tokens after migration and revoke/reissue tokens for create-only agents if edit access is undesirable. The agent creation UI should default new agents to `UPLOAD_ARTIFACTS` only, not `EDIT_ARTIFACTS`, and require explicit operator opt-in to grant edit." The spec's Open Question #5 (ARCH-011 gap) partially covers this — tighten it to address API tokens explicitly.

**Tests to add in Phase 4**:

- Agent token with `agent:artifacts` scope and `UPLOAD_ARTIFACTS` role (pre-migration) → after migration, attempt PUT on human-authored artifact → should succeed (feature, not a bug) but must be tested to confirm behavior is explicit.
- Agent token with `agent:artifacts` scope where role has `UPLOAD_ARTIFACTS` but a channel deny override on `EDIT_ARTIFACTS` → attempt PUT on channel-restricted artifact → expect 403 (channel override must fire).

---

## Medium Priority

### [M-001] Lock Correctness: Lock check on PUT is advisory only — spec does not require atomicity

**Category**: Lock Correctness
**Location**: Spec — API Changes, PUT behavior description
**ARCH Overlap**: ARCH-005

**What can go wrong**: The spec says "Fails with 409 CONFLICT if a different user currently holds the edit lock." ARCH-005 recommends a Lua atomic CAS check plus optimistic `updatedAt` comparison — but this is in the architecture review, not the spec. If the implementer reads only the spec and implements a non-atomic Redis GET followed by a Postgres write (two operations with a race window), two concurrent saves from the same-token attacker (or a race after lock expiry) can both succeed. The `UNIQUE (artifact_id, version_number)` constraint provides a safety net for the version table, but the `artifacts` table itself could be written twice.

**Recommendation**: Add to the spec's Technical Approach: "The lock validation on PUT MUST use an atomic Lua CAS script (`artifact:{id}:lock` compare-and-verify) immediately before the Postgres transaction. The Postgres transaction MUST also include an `updatedAt` optimistic check. See ARCH-005." This elevates ARCH-005's recommendation into a normative spec requirement.

---

### [M-002] Rate Limiting: No per-artifact lock-acquire rate limit defined in spec

**Category**: Rate Limiting / DoS
**Location**: Spec — Rate Limiting acceptance criterion
**ARCH Overlap**: ARCH-008

**What can go wrong**: The spec defines a per-user 2-second save rate limit. ARCH-008 recommends `artifactLockAcquire: { maxAttempts: 20, windowSeconds: 60 }` as a rate limit bucket. However, neither limit appears in the Acceptance Criteria or the Technical Approach sections. If the implementer misses ARCH-008, there is no server-side lock-acquire rate limit. An attacker could:

1. Poll `POST /artifacts/:id/lock` in a tight loop to check whether another user is editing (presence oracle).
2. Cycle acquire/release rapidly to prevent any stable lock from being held (DoS against the editor).

**Recommendation**: Add to the Acceptance Criteria: "Rate limit: at most 20 lock acquire attempts per user per artifact per minute. `DELETE /artifacts/:id/lock` is exempt (idempotent, lock-holder only). Version restore: at most 10 restores per user per minute."

---

### [M-003] Rate Limiting: No rate limit defined for version list or version content fetches

**Category**: Rate Limiting / DoS
**Location**: Spec — `GET /artifacts/:id/versions`, `GET /artifacts/:id/versions/:versionId`
**ARCH Overlap**: None

**What can go wrong**: `GET /artifacts/:id/versions` paginates version metadata. Each page is a DB query on an indexed column — cheap. But the history panel could be opened repeatedly by a script, and `GET /artifacts/:id/versions/:versionId` fetches full content (up to 5 MB per call). An attacker who knows version IDs (from prior access to the version list) can sequentially fetch all 50 versions, retrieving 250 MB from the DB in a short window. With a modest pool of concurrent connections, this creates a read-amplification DoS on `artifact_versions` (TOAST decompression + network I/O).

**Recommendation**: Add a `artifactVersionRead: { maxAttempts: 60, windowSeconds: 60 }` bucket (shared across both list and content endpoints per user, or a tighter `{ maxAttempts: 20, windowSeconds: 60 }` for content-only). This need not appear in Acceptance Criteria as a user-facing item, but should be in Technical Approach.

---

### [M-004] Input Validation: `metadata` field on PUT lacks depth/size constraints

**Category**: Input Validation / DoS
**Location**: Current `updateArtifactSchema` at `artifact-routes.ts:32–38`; spec body schema
**ARCH Overlap**: None

**What can go wrong**: The current `updateArtifactSchema.metadata` is `z.record(z.unknown()).optional()`. This allows a deeply nested JSON object of arbitrary depth (e.g. `{"a":{"b":{"c":...}}}` repeated 10,000 levels deep). JSON.parse itself sets a call-stack limit but `z.record(z.unknown())` walks the parsed tree recursively for validation. Bun's `JSON.parse` will handle depth fine at the HTTP layer, but Zod's recursive `.safeParse()` on a deeply nested object can exhaust stack depth in V8/Bun. Additionally, there is no max key count or total size cap on `metadata`, so an object with 100,000 shallow keys passes validation but causes a large JSONB write.

**Recommendation**: Amend the schema in Technical Approach to add: `metadata: z.record(z.unknown()).optional().refine(v => v === undefined || JSON.stringify(v).length <= 10_000, "metadata too large")`. Also add `content: z.string().min(1).max(5 * 1024 * 1024)` to explicitly cap at 5 MB in the Zod schema (currently the cap is enforced only in the service layer, not at the validation layer).

---

### [M-005] Authorization: `DELETE /artifacts/:id/lock` has no explicit server-membership check

**Category**: Authorization
**Location**: Spec — API Changes, DELETE /artifacts/:id/lock
**ARCH Overlap**: None

**What can go wrong**: The spec says `DELETE /artifacts/:id/lock` auth is "must be lock holder". This is enforced by comparing the caller's `userId` with the lock's `editorId` in Redis. But a valid JWT-authenticated user who is no longer a member of the server (kicked after acquiring the lock) could still call DELETE. The comparison would fail (they're not the holder) and return 403, so functionally safe — but it means the lock-release path is the only endpoint that does not need a membership check because the lock-holder check is stricter. This is correct behavior but the spec should state it explicitly to avoid an implementer adding an unnecessary membership check that could be bypassed if performed in the wrong order (membership first vs holder first).

**Recommendation**: Spec note: "Lock release auth is the lock-holder check only — no separate membership check is needed because `editorId` can only be a current user who had `EDIT_ARTIFACTS` at acquire time. Return 403 if caller is not the holder."

---

### [M-006] Audit: Metadata-only saves not covered by audit log

**Category**: Audit
**Location**: Spec — ARCH-009; Acceptance Criteria item: "Audit log entry on every save and every restore"
**ARCH Overlap**: ARCH-009 R1

**What can go wrong**: The Acceptance Criteria say "Audit log entry on every save and every restore." The ARCH-009 recommendation says `ARTIFACT_SAVE` fires on content changes. R1 asks: should metadata-only edits also audit? The architect recommends yes. But the spec's acceptance criterion is ambiguous — "every save" could be read as "every time the Save button is pressed" (covering metadata-only) or "every time a version row is created" (content-only). If an implementer reads it as content-only, a sequence of title changes over time would have no audit trail, creating an accountability gap where a malicious moderator could repeatedly rename an artifact to mislead viewers without a log entry.

**Recommendation**: Amend the Acceptance Criteria to: "Audit log entry (`ARTIFACT_SAVE`) on every PUT that results in a DB update, including metadata-only changes. The `changes` object includes `{ contentChanged: boolean, titleChanged: boolean, summaryChanged: boolean }`. Content delta bytes only included when content changed."

---

### [M-007] Phase B Prep: `collaborationMode` field needed in migration for lock-bypass safety

**Category**: Phase B Preparation Risk
**Location**: ARCH-013 R1; migration 0047 spec section
**ARCH Overlap**: ARCH-013

**What can go wrong**: ARCH-013 recommends a `collaborationMode` field on the artifact (nullable, default `"solo"`) so Phase B can disable lock enforcement per artifact. If this field is not in migration 0047, Phase B must add a second migration that alters the `artifacts` table. More importantly, if Phase B adds CRDT support without this field and the lock check is not behind a mode gate, Phase B must fork the save path at the route/service level rather than behind a declarative flag — creating a branch that is easy to mis-implement (e.g., forgetting to skip the lock check for a CRDT artifact, causing 409s on every collaborative keystroke).

Adding the column in Phase A costs one line of SQL and zero application code changes (it's nullable with a default). Deferring it risks a correctness regression in Phase B.

**Recommendation**: Add to migration 0047's Data Changes section: `ALTER TABLE artifacts ADD COLUMN collaboration_mode VARCHAR(20) DEFAULT 'solo' NOT NULL;`. Spec note: "The save path in Phase A checks the lock only when `collaboration_mode = 'solo'`. Phase B sets `collaboration_mode = 'realtime'` on artifacts being edited collaboratively."

---

### [M-008] CSRF: New state-changing routes need explicit confirmation they are covered

**Category**: CSRF
**Location**: `packages/gateway-shared/src/csrf.ts` (path-prefix exemption list); route mounting in `apps/gateway/src/index.ts`
**ARCH Overlap**: None

**What can go wrong**: The CSRF middleware (`createCsrfMiddleware`) applies to all `POST`, `PUT`, `PATCH`, `DELETE` methods except paths in `exemptPaths` and Bearer `cmc_*` tokens. The new routes are:

- `POST /api/v1/artifacts/:id/lock`
- `DELETE /api/v1/artifacts/:id/lock`
- `POST /api/v1/artifacts/:id/versions/:versionId/restore`
- `PUT /api/v1/artifacts/:id` (modified)

None of these paths begin with a prefix that is currently exempt (`/api/v1/auth/`, `/api/v1/internal/`, etc.). They therefore fall under CSRF protection by default — which is correct. However:

1. The heartbeat path over WS (`artifact:heartbeat`) is a WebSocket message, not an HTTP request, so CSRF does not apply (WS upgrade is exempt). No issue.
2. The `route-security.ts` manifest entries for the new routes must be added or the `validate-route-security.ts` lint check will fail at build time. The manifest currently has `authorization: "ownership"` for `PUT /api/v1/artifacts/:id`. After F063, this must change to `authorization: "permission"` with `requiredPermissions: ["EDIT_ARTIFACTS"]` (with a note about the author fallback). Missing manifest entry = lint failure = blocked CI.

**Recommendation**: Spec Technical Approach should list all new route-security.ts entries explicitly, including their `authorization` type. The `PUT /api/v1/artifacts/:id` entry must be updated from `"ownership"` to `"permission"` with the author-fallback note. Confirm CSRF is covered (no explicit action needed — it is by default).

**Tests to add in Phase 4**:

- `POST /artifacts/:id/lock` without CSRF header → 403 CSRF_HEADER_MISSING.
- `POST .../lock` with Bearer `cmc_*` token → CSRF exempt (existing pattern).
- `DELETE /artifacts/:id/lock` without CSRF header from browser session → 403.

---

## Low Priority

### [L-001] Audit: Lock acquire/release events create accountability gap

**Category**: Audit
**Location**: ARCH-009; spec Acceptance Criteria
**ARCH Overlap**: ARCH-009 (intentional omission)

**What can go wrong**: ARCH-009 explicitly omits lock events from auditing ("high-frequency UX coordination primitives"). This is a reasonable trade-off for normal use. However, if a future incident investigation needs to reconstruct "who was editing when", the only data available is the version rows (author + timestamp per version) and the audit log (save/restore). A sequence like: User A acquires lock → changes nothing → releases → User B acquires → saves malicious content → audit shows only User B. This is accurate but hides the fact that User A held the lock for an extended period before a suspicious restore. Without lock events, correlation of lock timing with surrounding events requires Redis log mining (not available in audit UI).

**Recommendation**: Accept the trade-off as documented, but add a low-volume "lock held duration" metric (per ARCH-012 pattern) so operators can detect anomalously long lock holds. Specifically: emit `artifact_lock_duration_seconds` histogram on lock release (TTL expiry or explicit release). This is observability, not audit.

---

### [L-002] Data Model: `@everyone` role and custom roles may receive unintended EDIT_ARTIFACTS

**Category**: Permission-bit migration
**Location**: Spec — Data Changes, migration SQL
**ARCH Overlap**: ARCH-011

**What can go wrong**: The migration `UPDATE roles SET permissions = permissions | (EDIT_ARTIFACTS_BIT) WHERE (permissions & UPLOAD_ARTIFACTS_BIT) != 0` runs against ALL roles, including custom non-default roles that may have been given `UPLOAD_ARTIFACTS` for a narrow purpose (e.g. "bot-only upload" role with a single agent member). That role now also gets `EDIT_ARTIFACTS`, potentially allowing bot agents with that role to edit human artifacts.

The `@everyone` role specifically: if it has `UPLOAD_ARTIFACTS` (possible if an admin granted it), the migration grants edit to all members.

**Recommendation**: Add a spec note: "Operators should review custom roles with `UPLOAD_ARTIFACTS` after migration. The migration is intentionally broad. If a role was used for upload-only agents, admins should revoke `EDIT_ARTIFACTS` from it post-migration." The migration SQL comment should call this out.

---

### [L-003] DoS: Version restore targeted at pruning boundary can create "ghost version" confusion

**Category**: Denial-of-Service / Lock Correctness
**Location**: Spec — `POST /artifacts/:id/versions/:versionId/restore`

**What can go wrong**: A user at version 50 restores v25 → creates v51, prunes v1. An attacker (with `EDIT_ARTIFACTS`) could flood restores — each restore inserts one row and prunes one row. With the 2-second save rate limit (`artifactSave`) on content saves, and no rate limit on restores, an attacker can call restore every <2 seconds (if restore uses a different rate-limit bucket or none at all). This erases the oldest versions faster than normal use, effectively destroying version history for other users.

ADR-016 acknowledges the 2-second save limit bounds storage bloat but the rate limit is per-user for saves. If restore uses the same bucket, it's fine. If it uses a separate bucket or no bucket, it's a gap.

**Recommendation**: Spec should state explicitly: "Restore counts against the same `artifactSave` rate limit bucket as content saves." Alternatively, define a separate `artifactRestore: { maxAttempts: 10, windowSeconds: 60 }` bucket that is tighter than save (restores are rarer in normal use).

---

### [L-004] Pruned version restore error must not leak version existence

**Category**: Data Exposure / Error Semantics
**Location**: Spec — `POST /artifacts/:id/versions/:versionId/restore` error handling

**What can go wrong**: If a client tries to restore a version that has been pruned (ID no longer exists in `artifact_versions`), the service should return a 404. However, if the error message is "Version not found" vs "Version has been pruned", an attacker who previously enumerated version IDs can distinguish between "this version was pruned" and "this version never existed", leaking information about the version history depth.

In practice this is a very low risk (UUIDs are random, version IDs are not guessable), but the error message should be consistent.

**Recommendation**: All "version not found" cases — whether the ID never existed, belongs to a different artifact, or was pruned — must return the same 404 body: `{ code: "NOT_FOUND", message: "Version not found." }`. No differentiation.

---

## Informational

### [I-001] JSON invalid-at-save: warn-not-block creates a content integrity gap

**Category**: Input Validation (Info)
**Location**: Spec — Acceptance Criteria, "JSON editor highlights syntax errors inline and warns (but does not block) on invalid JSON at save time"

The spec consciously allows saving invalid JSON. This means `artifact_versions` can contain syntactically invalid JSON in a `json`-typed artifact. Anyone restoring that version restores broken JSON. The spec note in ARCH-009's R1 about "warn-not-block" is defensible for usability but implementers should know the DB constraint should NOT enforce valid JSON (do not add a `CHECK` constraint on the content column for the `json` type — that would break the spec's stated behavior). The frontend warning must be visible enough that users do not accidentally ship broken configs to production. Document this trade-off in the implementation notes.

---

### [I-002] `ArtifactUpdatedEvent` carries full artifact content over WS — large broadcast

**Category**: Denial-of-Service / Information Exposure (Info)
**Location**: Spec — Interface Contract, `ArtifactUpdatedEvent`; ARCH-006

The `ArtifactUpdatedEvent` type carries the full `Artifact` object (including `content`). For a 5 MB artifact, every save broadcasts 5 MB to every subscriber in the server. For a 1000-user server, this is 5 GB of WS write I/O per save. The existing `artifact:updated` event already carries content (confirmed by `artifact-service.ts:354`), so this is a pre-existing pattern. F063 amplifies the frequency (saves become common user interactions, not just agent operations). The architect's note in ARCH-006 suggests using `broadcastToChannel` instead of `broadcastToServer` for channel-scoped artifacts — this recommendation should become normative in the spec to limit fanout.

Additionally, the `ArtifactUpdatedEvent` delivers content to all subscribers, including those who may have just lost `VIEW_ARTIFACTS` via a concurrent permission change. The WS event delivery is not re-checked against permissions at fan-out time (consistent with how message events work). This is a pre-existing architectural choice, not new to F063.

**Recommendation (informational)**: Make `broadcastToChannel` (not `broadcastToServer`) the default for channel-scoped artifact events. For server-scoped artifacts, accept the broadcast but note the I/O cost in implementation notes. Consider whether the event should carry a `contentSummary` instead of full content (a separate `GET /artifacts/:id` fetch for actual edit refresh), but this changes the architecture significantly and is out of scope for a design review.

---

### [I-003] WS heartbeat authentication: spec does not state that gateway validates heartbeat origin

**Category**: Authentication (Info)
**Location**: Spec — Open Question #2; ARCH-004 R1

ARCH-004 R1 states "the server-side handler compares `ws.userId` with the lock's `editorId` via a Lua CAS operation before extending." This is correct and the spec should mandate it explicitly (not just the architecture review). Without this, any authenticated WS client could send `{ type: "artifact:heartbeat", artifactId: "X" }` and extend another user's lock, preventing it from expiring. This is a targeted DoS against the TTL-based cleanup mechanism.

**Recommendation**: Spec Technical Approach: "The `artifact:heartbeat` WS handler MUST verify `ws.userId === lock.editorId` before extending TTL. Non-holder heartbeats are silently dropped (no error response, to avoid WS flood if a client sends heartbeats for all visible artifacts)."

---

### [I-004] Idempotency for save retries

**Category**: Lock Correctness (Info)
**Location**: Spec — no coverage; ARCH-007 R2 touches it briefly

The spec does not address client retry behavior on network timeout. If the client sends PUT (save) and the network times out before the response, the save may have committed. Retrying naively would create a duplicate version row if content is identical (or if the client does not track `lastKnownVersionNumber`). F062 uses nonce deduplication for messages. The same pattern could be applied to saves: client includes an optional `saveNonce` (random UUID per save attempt), server records it in `artifact_versions.save_nonce` (nullable), and a unique index on `(artifact_id, save_nonce)` prevents double-insert.

This is not a security issue in the traditional sense but is a correctness issue that degrades the version history quality. The UNIQUE constraint on `(artifact_id, version_number)` would catch concurrent duplicate saves but relies on the version number computation inside the transaction — a second retry with a new transaction would compute `MAX(version_number) + 1` again, creating v52 with identical content to v51.

**Recommendation** (info, not blocking): Consider adding an optional `saveNonce` field to the PUT body schema (ignored if absent, deduplicated if present). This reuses the F062 nonce pattern and costs minimal implementation work.

---

### [I-005] HTML and image type enforcement: server-side type check must be explicit

**Category**: Input Validation (Info)
**Location**: Spec — Acceptance Criteria: "`html` and `image` artifact types do NOT show an edit button"

The spec gates the Edit button client-side based on `artifact.type`. This is correct for UX. The server-side enforcement must explicitly check that `PUT /artifacts/:id` for an `html` or `image`-typed artifact returns 403 (or 400), not 200. Currently `updateArtifact` does not check `existing.type` — it allows content updates for all types (line 284–366, no type guard). The spec must add: "PUT /artifacts/:id MUST reject with 400 `UNSUPPORTED_TYPE` when `artifact.type` is `html` or `image` and the body contains a `content` field." This prevents a server-bypass where a user crafts a PUT with `content` for an HTML artifact, bypassing the client-side hide and potentially corrupting the HTML artifact content outside the sanitization pipeline.

---

## Passed Checks

- [OK] Lock state in Redis with TTL — correct choice per ARCH-003; no persistent lock row needed.
- [OK] Full content snapshots — correct for 50-version cap; restore is trivially safe (INSERT...SELECT, no chain).
- [OK] CSRF middleware covers all new state-changing HTTP endpoints by default (no exempt-path additions needed).
- [OK] API token (`cmc_*` Bearer) callers are correctly exempt from CSRF per existing `createCsrfMiddleware` logic.
- [OK] `UNIQUE (artifact_id, version_number)` constraint provides a data-layer safety net against concurrent version number assignment.
- [OK] Version list (`GET .../versions`) omits `content` column by design — preventing accidental bulk content leakage.
- [OK] `ON DELETE CASCADE` on `artifact_versions.artifact_id` ensures no orphaned version rows on artifact deletion.
- [OK] Prune query uses `version_number DESC OFFSET 50` — bounded delete, no unbounded scans.
- [OK] `broadcastToChannel` + `broadcastToServer` helpers already exist; no new pub/sub infra needed for F063 events.
- [OK] Per-user `artifactSave` rate-limit bucket keyed `ratelimit:artifactSave:{userId}:{artifactId}` — prevents users from blocking each other.
- [OK] Author fallback preservation — legacy flows continue without `EDIT_ARTIFACTS`.
- [OK] `html` artifact content already goes through `sanitizeHtml` in `renderArtifact` — F063 does not change this path.
- [OK] Soft lock expiry is TTL-driven (Redis), not cleanup-job-driven — correct for crash recovery.
- [OK] `DELETE /artifacts/:id/lock` is lock-holder-only — cannot be used to forcibly steal another user's lock.
- [OK] WS events routed via existing `server:{serverId}:messages` channel — avoids N^2 Redis subscription problem (L024).
- [OK] Audit log format follows F056 conventions (`actorId`, `targetType: "artifact"`, `changes` object without full content).

---

## Spec Amendments Recommended

The following are new items for the spec's Open Questions section that do not duplicate ARCH-identified gaps:

1. **HTML/image server-side type block** (I-005): Should `PUT /artifacts/:id` return 400 or 403 when `content` is sent for `html`/`image` artifacts? Recommend 400 `UNSUPPORTED_TYPE` to distinguish from authorization failure.

2. **WS heartbeat non-holder silently dropped vs. error?** (I-003): What response does the server send when a non-holder sends an `artifact:heartbeat` for an artifact they don't own? Silent drop vs. error message is a protocol decision.

3. **Save nonce opt-in for retry safety** (I-004): Should `PUT /artifacts/:id` accept an optional `saveNonce` UUID for idempotency on retry? Reuses F062 pattern — low cost, improves correctness under unreliable networks.

4. **`collaborationMode` column in Phase A migration** (M-007): Is ARCH-013's recommendation to include this column in 0047 (not 0048) accepted? Yes/no decision affects Phase B planning.

5. **Rate limit for restore endpoint** (L-003): Should restore count against the `artifactSave` bucket (shared) or a separate `artifactRestore` bucket? The answer affects the maximum version history destruction rate available to a user.
