# Feature: Artifact Editor with Phased Collaboration

**ID**: F063 | **Status**: ✅ Done | **Priority**: P2 | **Size**: L
**Dependencies**: F045d (Artifacts System), F051 (Channel-Scoped Artifacts), F058 (Artifact References), F047 (Scoped Permission Bitmaps)

> **F063 hardening 2026-04-15** — a post-ship patch closed the remaining gaps between the original ARCH-005 design and the initial implementation: the save path is now fully transactional (`db.transaction()` wrapping artifact UPDATE + version INSERT + retention prune), `baseVersion` optimistic-concurrency enforcement is live (`VERSION_CONFLICT` 409), the pre-tx `LOCK_EXPIRING` guard prevents long transactions from outliving their edit lock, and the observability stack gained `commune_artifact_content_bytes` + `commune_artifact_lock_duration_seconds` histograms plus a `PEEK_LUA` optimization that cuts save-path Redis round trips from 3 → 1. Tracking doc: `docs/plans/F063-hardening.md`.

## What

Turns artifacts from frozen snapshots into editable documents. Users with a new `EDIT_ARTIFACTS` permission open an in-place code editor for `text`, `markdown`, and `json` artifacts, save changes as versioned snapshots, and see each other's updates live via WebSocket. A soft-lock presence model prevents two editors from trampling each other in this first phase; a follow-up feature (tracked separately) will upgrade the editor to CRDT-backed concurrent character-level collaboration.

## Why

Artifacts today are read-only after publication. An agent can draft a spec, a user can upload a JSON config, a team can create a markdown doc — but polishing any of them requires a clunky download → external-editor → re-upload loop, and only the original author is allowed to do it. This feature:

- **Closes the agent-draft-to-human-polish loop**: an OpenClaw agent drafts a contract or spec, a human refines it directly inside Commune without leaving the channel
- **Enables team scratchpads and living docs**: channels can hold shared notes, meeting minutes, and specs that evolve over time
- **Powers collaborative config editing**: agents and humans can jointly tune structured JSON config (bot settings, workflow definitions, schema documents) with the same tool
- **Establishes the editor surface** that Phase B (real-time CRDT) will build on — shipping a usable non-collaborative editor first de-risks the harder problem

## Acceptance Criteria

- [x] New `EDIT_ARTIFACTS` permission bit added to the `Artifacts` catalog group with `server` + `channel` scopes, granted by default wherever `UPLOAD_ARTIFACTS` is granted
- [x] Authoring the original artifact still implies edit access (legacy contract preserved)
- [x] `PUT /artifacts/:id` authorization changes from `author-only` to `EDIT_ARTIFACTS OR author` — author-only path is preserved for legacy flows
- [x] Each successful save creates a row in a new `artifact_versions` table capturing content, editor, and timestamp
- [x] Rolling retention: at most `N` versions per artifact where `N` is the server's `artifactRetentionCap` setting (default 50, range 5–500); the oldest is pruned on insert once the cap is hit. The `artifactRetentionCap` setting is added to the F053 server-settings catalog and defaults to 50 for both new and existing servers.
- [x] `GET /artifacts/:id/versions` returns paginated version metadata (no content) for users with `VIEW_ARTIFACTS`
- [x] `GET /artifacts/:id/versions/:versionId` returns a specific version's full content
- [x] `POST /artifacts/:id/versions/:versionId/restore` creates a new version whose content equals the restored version (copy-forward, non-destructive)
- [x] `POST /artifacts/:id/lock` acquires a soft edit lock; returns a lock token and TTL
- [x] `DELETE /artifacts/:id/lock` releases the lock; automatic release on TTL expiry
- [x] WebSocket `artifact:lock_acquired`, `artifact:lock_released`, and `artifact:updated` events broadcast to channel/server subscribers
- [x] Lock state survives brief WS disconnects via heartbeat; stale locks (editor closed tab, crashed) expire within 60s
- [x] `ArtifactViewer` gains an **Edit** button gated by `EDIT_ARTIFACTS`; clicking it attempts to acquire the lock and swaps in an editor
- [x] New `ArtifactEditor` component uses CodeMirror 6 with `plaintext`, `markdown`, and `json` language modes, design-system theme
- [x] Markdown editor offers a side-by-side preview toggle using the existing `ChatMarkdown` renderer
- [x] JSON editor highlights syntax errors inline and warns (but does not block) on invalid JSON at save time
- [x] Explicit **Save** button (also bound to `Cmd/Ctrl+S`); disabled when content is unchanged
- [x] Dirty indicator on the editor; confirmation modal if the user attempts to close with unsaved changes
- [x] Viewers in read mode auto-refresh silently when a save event arrives, with a transient "Updated by {editor}" chip
- [x] Viewers in edit mode who are NOT holding the lock see a disabled editor and a "Boris is editing" presence badge
- [x] History panel (new `ArtifactHistoryPanel` tab in the viewer) lists versions with editor, timestamp, and a **Restore** action
- [x] Audit log entry on every save and every restore (per F056 hardening conventions)
- [x] Rate limit: at most 1 save per artifact per 2 seconds per user (prevents save-button spam without hurting normal use)
- [x] `html` and `image` artifact types do NOT show an edit button — viewer remains read-only for those types
- [x] Existing `PUT /artifacts/:id` title/summary/metadata-only updates still work (do not create a new content version if `content` unchanged)

## Technical Approach

### Components Affected

| Component                                         | Change | Details                                                                                                                                          |
| ------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/db` — migration                         | New    | `0047_artifact_versioning.sql`: add `EDIT_ARTIFACTS` bit + grants, `artifact_versions` table                                                     |
| `packages/db/src/schema.ts`                       | Modify | Add `artifactVersions` table definition with FK to `artifacts`, index on `(artifactId, createdAt desc)`                                          |
| `packages/permissions/catalog.ts`                 | Modify | Add `EDIT_ARTIFACTS` entry in the `Artifacts` group, order 3 (between upload and manage)                                                         |
| `packages/types/entities`                         | Modify | `ArtifactVersion` type, `ArtifactLock` type, extend `Artifact` with optional `versionCount`                                                      |
| `packages/types/websocket`                        | Modify | Add `artifact:lock_acquired`, `artifact:lock_released`, `artifact:updated` event shapes                                                          |
| `apps/gateway/modules/agents/artifact-routes.ts`  | Modify | Re-authorize `PUT /artifacts/:id`, add versions + lock + restore routes                                                                          |
| `apps/gateway/modules/agents/artifact-service.ts` | Modify | Save-with-versioning logic, retention pruning, lock acquisition/release, live broadcast                                                          |
| `apps/gateway/platform/route-security.ts`         | Modify | Register new routes in the policy manifest                                                                                                       |
| `apps/gateway/platform/permissions.ts`            | Modify | Add `checkEditArtifactsPermission` + `checkChannelEditArtifacts` helpers                                                                         |
| `apps/gateway/ws/websocket-handler.ts`            | Modify | Lock heartbeat message type, presence fanout for artifact locks                                                                                  |
| `apps/web/components/ai/ArtifactEditor/`          | New    | CodeMirror-based editor (new dir: component + styles + tests + index.ts barrel)                                                                  |
| `apps/web/components/ai/ArtifactViewer/`          | Modify | Edit button, lock indicator, auto-refresh on `artifact:updated`, history tab                                                                     |
| `apps/web/components/ai/ArtifactHistoryPanel/`    | New    | Version list + restore action                                                                                                                    |
| `apps/web/stores/artifacts.ts`                    | Modify | `editArtifact`, `saveArtifact`, `acquireLock`, `releaseLock`, `loadVersions`, `restoreVersion`                                                   |
| `apps/web/hooks/useArtifactEditor.ts`             | New    | CodeMirror lifecycle, dirty state, Cmd+S shortcut, lock heartbeat                                                                                |
| `apps/web/package.json`                           | Modify | Add CodeMirror 6 deps (@codemirror/state, view, lang-markdown, lang-json, theme-one-dark)                                                        |
| `openclaw-commune/src/tools/`                     | Modify | `commune_update_artifact` tool (optional — agents already use `PUT /artifacts/:id` but may benefit from explicit `editArtifact` with versioning) |

### Interface Contract

```typescript
// packages/types/src/entities.ts (additions)

export interface ArtifactVersion {
  id: string; // uuid of this version row
  artifactId: string;
  versionNumber: number; // 1-based, sequential per artifact
  editorId: string; // actor who saved this version
  title: string; // snapshot of title at save time
  summary: string | null; // snapshot of summary
  createdAt: string; // ISO
  // content is NOT included in list responses; fetched via getVersion
}

export interface ArtifactVersionWithContent extends ArtifactVersion {
  content: string;
}

export interface ArtifactEditLock {
  artifactId: string;
  editorId: string;
  acquiredAt: string;
  expiresAt: string; // lock TTL from server; client refreshes via heartbeat
}

export interface Artifact {
  // ... existing fields
  versionCount?: number; // F063: total versions (capped at 50)
  currentEditLock?: ArtifactEditLock | null; // F063: set when a lock is held
}

// packages/types/src/websocket.ts (additions)

export type ArtifactLockAcquiredEvent = {
  type: "artifact:lock_acquired";
  artifactId: string;
  editorId: string;
  expiresAt: string;
};

export type ArtifactLockReleasedEvent = {
  type: "artifact:lock_released";
  artifactId: string;
  editorId: string;
};

export type ArtifactUpdatedEvent = {
  type: "artifact:updated";
  artifact: Artifact; // post-save content included so live viewers can refresh in place
  editorId: string;
  versionNumber: number;
};
```

### API Changes

```text
PUT /api/v1/artifacts/:id
  Body: { title?, summary?, content?, metadata?, pinned?, saveNonce?, baseVersion? }
  Auth: EDIT_ARTIFACTS on the artifact's server (or channel if channelId set) OR original author
  Behavior:
    - If content changed: creates a new artifact_versions row, prunes if >retentionCap, broadcasts artifact:updated
    - If only metadata changed: updates artifact row, broadcasts artifact:updated (no version row)
    - Emits audit log entry
    - F063 hardening: the UPDATE + version INSERT + retention prune run inside a single
      `db.transaction()`; a failure at any step rolls all three back, and broadcast /
      audit / histograms fire only AFTER commit (phantom-event prevention).
    - `baseVersion` (optional ISO timestamp): if supplied, the UPDATE enforces
      `WHERE updated_at = baseVersion` and returns `409 VERSION_CONFLICT` on mismatch so
      the client can reload without overwriting another editor's work. Stateless agent
      callers may omit it and fall back to lock-only enforcement.
    - `saveNonce` (optional UUID): retry idempotency — reusing the same nonce on a
      retry is safe (reuses the F062 pattern, unique partial index on version table).
    - Error codes:
        LOCK_HELD        — 409, another user holds the edit lock
        LOCK_EXPIRING    — 409, caller's own lock has <30s remaining; client should heartbeat and retry
        VERSION_CONFLICT — 409, stored updated_at no longer matches client-supplied baseVersion.
                            The 409 body carries `currentUpdatedAt` (ISO timestamp) so clients
                            can refresh their cached baseVersion without a second GET. Also
                            ticks `commune_artifact_save_total{type="version_conflict"}` so
                            operators can alert on conflict spikes.
        UNSUPPORTED_TYPE — 400, html/image types reject content edits
        CONTENT_TOO_LARGE — 400, >5 MB content payload

GET /api/v1/artifacts/:id/versions
  Auth: VIEW_ARTIFACTS
  Query: ?limit=20&before=<isoTimestamp>
  Returns: ArtifactVersion[] (no content)

GET /api/v1/artifacts/:id/versions/:versionId
  Auth: VIEW_ARTIFACTS
  Returns: ArtifactVersionWithContent

POST /api/v1/artifacts/:id/versions/:versionId/restore
  Auth: EDIT_ARTIFACTS
  Behavior: Creates a new version whose content equals the restored one; non-destructive
  Returns: Artifact (with new versionCount)

POST /api/v1/artifacts/:id/lock
  Auth: EDIT_ARTIFACTS
  Body: {}
  Returns: ArtifactEditLock
  Behavior:
    - If no current lock: acquire, broadcast artifact:lock_acquired, return lock
    - If current lock held by caller: refresh TTL, return lock
    - If current lock held by someone else: 409 CONFLICT with held-by info

DELETE /api/v1/artifacts/:id/lock
  Auth: must be lock holder
  Behavior: Release lock, broadcast artifact:lock_released
```

### Data Changes

```sql
-- Migration 0047: Artifact versioning + edit permission
BEGIN;

-- 1. New table for version snapshots
CREATE TABLE artifact_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id UUID NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  version_number INT NOT NULL,
  content TEXT NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary VARCHAR(500),
  editor_id UUID NOT NULL REFERENCES actors(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (artifact_id, version_number)
);

CREATE INDEX idx_artifact_versions_artifact_created
  ON artifact_versions(artifact_id, created_at DESC);

-- 2. Add EDIT_ARTIFACTS permission bit (next available bit — implementer picks from catalog order)
-- Grant to every default role that already has UPLOAD_ARTIFACTS
UPDATE roles
SET permissions = permissions | (1::bigint << <EDIT_ARTIFACTS_BIT>)
WHERE (permissions & (1::bigint << <UPLOAD_ARTIFACTS_BIT>)) != 0;

-- 3. Seed an initial v1 snapshot for every existing artifact so history view is coherent from day one
INSERT INTO artifact_versions (artifact_id, version_number, content, title, summary, editor_id, created_at)
SELECT id, 1, content, title, summary, author_id, created_at
FROM artifacts;

COMMIT;
```

**Lock state**: Stored in Redis as `artifact:{id}:lock` with a TTL (default 60s). Heartbeat from the editing client extends the TTL via a WS ping. No new DB table for locks — ephemeral state.

**Pruning job**: Retention trigger runs inside the `saveArtifact` service call after a new version row is inserted. The retention cap `N` is the server's `artifactRetentionCap` setting (default 50, range 5–500) fetched via the F053 server-settings surface — NOT a hard constant in code. Migration 0047 also registers `artifactRetentionCap` in the F053 server-settings catalog with `default: 50`, `min: 5`, `max: 500`, requiring `MANAGE_SERVER` to modify.

```sql
DELETE FROM artifact_versions
WHERE id IN (
  SELECT id FROM artifact_versions
  WHERE artifact_id = $1
  ORDER BY version_number DESC
  OFFSET $2  -- $2 = server.artifactRetentionCap, default 50
);
```

> **Architect deviation (ARCH-011)**: The v1 backfill shown above (`INSERT INTO artifact_versions ... FROM artifacts`) should **not** be inlined in migration 0047 — on a large `artifacts` table it holds a write lock for the duration of the backfill and risks blocking saves during the migration. The recommended shape is: (a) migration 0047 creates the empty `artifact_versions` table and grants `EDIT_ARTIFACTS`, nothing more; (b) the `createArtifact` service path starts seeding `v1` synchronously on every new artifact from day one; (c) a background job backfills `v1` for pre-existing artifacts afterward, batched and rate-limited. See `docs/reviews/f063-architecture-review.md` ARCH-011 for details.

## Test Cases

### Functional

| Scenario                    | Given                                              | When             | Then                                                            |
| --------------------------- | -------------------------------------------------- | ---------------- | --------------------------------------------------------------- |
| Save happy path             | User with EDIT_ARTIFACTS, artifact content differs | Saves            | Version row created, artifact content updated, WS event emitted |
| Metadata-only edit          | User edits only title/summary                      | Saves            | Artifact updated, no new version row                            |
| Save with unchanged content | User clicks Save, content identical                | Saves            | No-op, 200 OK, no version row                                   |
| Invalid JSON warning        | User editing json artifact, types `{ "foo": }`     | Clicks Save      | Warning shown but save proceeds (warn-only per spec)            |
| Retention cap               | Artifact has 50 versions                           | User saves again | New row added, oldest (version 1) row deleted                   |
| Restore                     | User restores version 3 of 50                      | Clicks Restore   | New version 51 created with v3 content, no rows deleted         |
| Edit lock acquire           | No current lock                                    | User clicks Edit | Lock granted, badge shows locally                               |
| Edit lock conflict          | Another user holds lock                            | User clicks Edit | Editor stays read-only, presence badge shows holder             |
| Lock auto-expiry            | User holds lock but idle for 60s (no heartbeat)    | Lock TTL elapses | Lock released, lock_released WS event broadcast                 |
| Dirty close warning         | User has unsaved changes                           | Closes viewer    | Confirmation modal before discard                               |
| Html type is not editable   | User views an html artifact                        | Opens viewer     | No Edit button rendered                                         |
| Cmd+S shortcut              | User focused in editor with dirty content          | Presses Cmd+S    | Save triggered                                                  |

### Integration

| Scenario                    | Services Involved      | Assertion                                                        |
| --------------------------- | ---------------------- | ---------------------------------------------------------------- |
| End-to-end save             | gateway, DB, Redis, WS | Save creates version row, emits WS event, clients reflect update |
| Lock heartbeat              | gateway, Redis, WS     | Redis TTL refreshed on each heartbeat; lock does not expire      |
| Stale lock cleanup          | gateway, Redis, WS     | TTL-expired lock frees automatically, next Edit click succeeds   |
| Cross-channel visibility    | gateway, WS            | Only subscribers of the artifact's channel/server get events     |
| Version list pagination     | gateway, DB            | Cursor-based pagination, single query per page                   |
| Author fallback still works | gateway, DB            | Author without EDIT_ARTIFACTS can still edit their own artifact  |
| Restore path                | gateway, DB, WS        | Restore creates new version, broadcast triggers viewer refresh   |

### Security

| Scenario                   | Attack Vector                                       | Expected Response                          |
| -------------------------- | --------------------------------------------------- | ------------------------------------------ |
| No EDIT_ARTIFACTS          | User with only VIEW attempts PUT                    | 403                                        |
| Non-author, no EDIT        | Edit another user's artifact without perm           | 403                                        |
| Cross-server edit          | User holds EDIT in server A, artifact in B          | 403                                        |
| Lock forgery               | Client sends save with someone else's lock          | 409 CONFLICT                               |
| Oversized content          | Payload >1 MB                                       | 400 (existing body-limit middleware)       |
| Oversized title/summary    | Exceeds existing limits                             | 400 (zod validation)                       |
| Version-content disclosure | Unauthenticated GET /versions/:id                   | 401                                        |
| Cross-artifact restore     | Restore a version belonging to a different artifact | 400                                        |
| Lock spam                  | Rapid acquire/release cycling                       | Rate-limited via existing per-user limiter |

### Performance

| Scenario                             | Structural Assertion                                                     |
| ------------------------------------ | ------------------------------------------------------------------------ |
| Version list for 50-version artifact | Single indexed query, no content columns fetched                         |
| Save-with-prune                      | Exactly 2 queries (insert + prune), inside a transaction                 |
| Lock lookup                          | Redis GET — O(1), no DB query in hot path                                |
| WS broadcast fanout                  | Reuses existing `broadcastToChannel` helper, no per-subscriber DB lookup |
| History panel initial load           | Lazy-loads only when history tab is opened                               |

## Dependencies

- **Requires**:
  - F045d — Artifacts System (storage model)
  - F051 — Channel-Scoped Artifacts (permission infrastructure)
  - F058 — Artifact References in Messages (live refresh of referenced artifacts in message lists)
  - F047 — Scoped Permission Bitmaps (server+channel overrides for the new bit)
  - F056 — Audit System Hardening (audit log entry conventions)
- **Blocks**:
  - F06X (future) — Real-time CRDT collaborative editing (Phase B)
  - F06X (future) — Artifact comments / inline annotations
  - F06X (future) — Artifact templates (seed an artifact from a template)

## ADR References

- [ADR-015: F063 Editor Library Choice](../adr/015-f063-editor-library-choice.md) — CodeMirror 6 over Monaco / tiptap / textarea, lazy-loaded to protect the bundle budget
- [ADR-016: F063 Artifact Version Storage](../adr/016-f063-artifact-version-storage.md) — full TEXT snapshots over diff-based storage, relying on Postgres TOAST compression
- Lock state location (Redis TTL vs Postgres table vs in-memory WS map) — resolved in `docs/reviews/f063-architecture-review.md` under ARCH-003; did not warrant a standalone ADR

## Open Questions

### Resolved during Phase 3

Answered by `docs/reviews/f063-architecture-review.md` and the companion ADRs. Kept here for traceability:

- ✅ **Editor library** → CodeMirror 6, lazy-loaded subset (ADR-015)
- ✅ **Version storage model** → full TEXT snapshots, rely on Postgres TOAST compression (ADR-016)
- ✅ **Lock state location** → Redis `artifact:{id}:lock` with 60s TTL (ARCH-003)
- ✅ **Lock heartbeat transport** → multiplex over the existing WebSocket (ARCH-004)
- ✅ **Save-path concurrency** → Lua CAS on lock + `updatedAt` optimistic check + single DB transaction, distinct `LOCK_LOST` vs `VERSION_CONFLICT` errors (ARCH-005)
- ✅ **Redis pub/sub channel** → piggyback `server:{serverId}:messages`, do not create a dedicated channel (ARCH-006)
- ✅ **OpenClaw `commune_update_artifact` tool** → add it, keeps a single `agent:artifacts` scope (ARCH-010)

### Decisions (clarified pass)

Every item previously marked as an open question has been paired with a concrete decision. Implementers picking up F063 can treat each bullet as normative. Decisions draw on the architect review (`docs/reviews/f063-architecture-review.md`), the design brief (`docs/designs/F063/design-brief.md`), the security review (`docs/reviews/f063-security-review.md`), and the user's Round 1–3 interview preferences. Where a decision changes later during implementation, update this section rather than re-opening a question.

**From the initial spec draft:**

- ✅ **Delete-while-locked UX**: when an artifact is deleted while a lock is held, the editor receives a specific toast ("This artifact was deleted") and falls back to the artifact browser. Silent close is rejected — it would leave the editor confused about why they were kicked out.
- ✅ **Retention cap**: **configurable per server**, default 50, valid range 5–500. Stored via the existing F053 server-settings surface as `artifactRetentionCap` (integer). The pruning logic reads the server setting at save time, not a hard constant. Admins with `MANAGE_SERVER` can change it; new servers inherit the platform-default of 50 from the settings catalog. _(Overridden on clarification pass — initial decision was hard-constant 50, matching Round 3 interview; flipped to per-server after user override request.)_
- ✅ **Phase B coexistence with the lock model**: out of scope for F063; the Phase B feature's own spec will own this decision. F063 prepares for it by adding the `collaboration_mode` column (see M-007 below) so Phase B can gate the lock check per-artifact without a new migration.

**Architect's gaps:**

- ✅ **Metadata-only PUT + lock contract**: a PUT that changes only title/summary/metadata (no `content` change) MUST either hold the lock OR be issued when no lock exists. Prevents User A (holding the lock) from being blindsided by User B's rename. Adopted from ARCH-005 R2.
- ✅ **WS reconnect mid-edit**: on reconnect, the editor silently attempts to re-acquire the lock via `POST /artifacts/:id/lock`. Success → editor continues. Failure (someone else acquired during the gap) → toast "Your editing session ended — reload to continue" and fall back to read mode.
- ✅ **First-save anchor semantics**: `createArtifact` seeds v1 synchronously within the create transaction. The deferred backfill job (ARCH-011) only handles pre-existing artifacts that predate migration 0047, so the first-save ambiguity cannot arise for new artifacts.
- ✅ **Per-artifact version byte soft-alert**: no hard cap in v1. Emit the `artifact_content_bytes` Prometheus histogram (ARCH-012) so operators can detect anomalous growth. Alert thresholds are set during Phase 4 observability wiring, not in spec.
- ✅ **Default `EDIT_ARTIFACTS` grant for new agents**: new OpenClaw agents default to `UPLOAD_ARTIFACTS` only. `EDIT_ARTIFACTS` requires explicit operator opt-in via the agent settings UI. Resolves together with security finding H-004 below.
- ✅ **JSON invalid-at-save warning UX**: three-layer warning (gutter glyph + inline tooltip + save-button sidecar + footer banner); does NOT block save. Reference implementation: `docs/designs/F063/editor-json.html`. Adopted from designer recommendation.
- ✅ **Version list pagination**: dropped. The 50-cap makes pagination unnecessary. `GET /artifacts/:id/versions` returns all (≤50) versions in a single call. Simplifies the client.
- ✅ **Restore of a pruned version**: UI disables the Restore button when the target version is no longer in the fetched list. Server returns `404 { code: "NOT_FOUND", message: "Version not found." }` for ANY missing version (pruned / never existed / cross-artifact), preventing a timing-side-channel disclosure of version history depth. Resolves together with security L-004.
- ✅ **WebSocket event replay on reconnect**: no replay. Reconnecting client refetches state via `GET /artifacts/:id`. Matches the existing F061 message-reconnect pattern.
- ✅ **Broadcast fan-out at scale**: accept at current server sizes. Flagged as a future revisit if artifact-viewer counts become a hotspot. Additionally (per security I-002) prefer `broadcastToChannel` over `broadcastToServer` for channel-scoped artifacts to limit fanout.

**Designer's UX questions:**

- ✅ **`Cmd+E` shortcut**: NOT added in v1. The conflict with Chrome's address-bar `Cmd+E` is non-trivial, and the Edit button is discoverable enough. Cmd+S remains the save shortcut (universal, no conflict). Revisit in a polish pass.
- ✅ **Lock TTL countdown visibility**: shown only when TTL drops below 30s. Keeps the editor uncluttered during normal use; surfaces the countdown precisely when it matters (about to lose the lock).
- ✅ **Ambient "content is changing" shimmer bar** (in read mode while another user holds the lock): yes. Implemented per `docs/designs/F063/lock-contention.html`. Gives a peripheral signal that the content may change, which the header badge alone cannot provide when the user is scrolled away from it.
- ✅ **Restore confirmation modal**: no modal. Restore is non-destructive (copy-forward) — a confirmation would imply danger that isn't there. Inline feedback only; the self-correcting nature means any accidental restore is one click away from being undone.
- ✅ **History tab load strategy**: lazy-load the version list when the History tab is opened; show the count from `versionCount` in the tab label immediately (fetched as part of the initial artifact load, so no extra round trip).
- ✅ **Edit-mode visual tell**: yes — "Editing" pill next to the title AND editor-body gutter visibility. Prevents the easy confusion of clicking away thinking you were still in read mode.
- ✅ **Mobile editor strategy**: editor does NOT open below a 500px viewport. The read-only viewer shows an "Edit on desktop" prompt instead. Avoids holding locks from unreliable mobile sessions that can't heartbeat consistently — the lock holder would block desktop users without even realizing it.

**Security must-fix (normative spec amendments):**

Four High-severity findings from `docs/reviews/f063-security-review.md`. Phase 4 implementation MUST follow each. Severity counts: 0 Critical / 4 High / 8 Medium / 4 Low / 5 Info.

- ✅ **H-001 — channelId scope on broadened PUT**: `PUT /artifacts/:id` fetches the artifact first, then dispatches to `checkChannelEditArtifacts(userId, artifact.channelId)` when `channelId` is set, else to `checkEditArtifactsPermission(userId, artifact.serverId)`. The new `checkChannelEditArtifacts` helper mirrors the existing `checkChannelViewArtifacts` / `checkChannelUploadArtifacts` override pattern `(base & ~deny) | allow`. Author fallback runs only after both permission checks fail. Prevents a user with server-level EDIT from bypassing a channel-level deny override.
- ✅ **H-002 — version content after permission removal**: `GET /artifacts/:id/versions` and `GET /artifacts/:id/versions/:versionId` fetch the parent artifact first, then run the same channel-scoped `checkChannelViewArtifacts` dispatch used by `GET /artifacts/:id`. Closes the gap where a user with a channel-level VIEW deny could re-fetch historical content via a previously-seen version UUID.
- ✅ **H-003 — lock-held identity leak**: the 409 response from `POST /artifacts/:id/lock` includes `editorId` only for callers who have `VIEW_ARTIFACTS` on the artifact (which is already implied by the preceding `EDIT_ARTIFACTS` check, so this holds for the normal 409-after-EDIT-check path). `DELETE /artifacts/:id/lock` returns a generic 403 to non-holders without revealing the holder's identity. Prevents identity enumeration via lock-acquire polling on public/large servers.
- ✅ **H-004 — agent token migration escalation**: Data Changes section carries an explicit operator warning — after migration 0047, operators MUST audit agent tokens and revoke/reissue tokens for create-only agents where edit access is undesirable. New agents default to `UPLOAD_ARTIFACTS` only in the agent creation UI; `EDIT_ARTIFACTS` requires explicit opt-in. Resolves together with the architect "default `EDIT_ARTIFACTS` for new agents" gap above.

**Security — new open questions, now decided:**

- ✅ **I-005 — HTML/image type block**: `PUT /artifacts/:id` returns `400 UNSUPPORTED_TYPE` when `content` is present for an artifact of type `html` or `image`. 400 (not 403) distinguishes type rejection from authorization failure. The existing `updateArtifact` service path has no type guard — one must be added.
- ✅ **I-003 — WS heartbeat non-holder response**: silently dropped. No error frame. Avoids WS flood when a client sends heartbeats for every visible artifact. The server validates `ws.userId === lock.editorId` via the Lua CAS before extending TTL (ARCH-004).
- ✅ **I-004 — saveNonce for retry idempotency**: added. `PUT /artifacts/:id` accepts an optional `saveNonce` UUID in the body. `artifact_versions` carries a nullable `save_nonce UUID` column with a unique index on `(artifact_id, save_nonce)`. Reuses the F062 pattern. Prevents duplicate version rows on unreliable networks at near-zero implementation cost.
- ✅ **M-007 — `collaboration_mode` column in migration 0047**: added in 0047, not deferred. SQL: `ALTER TABLE artifacts ADD COLUMN collaboration_mode VARCHAR(20) NOT NULL DEFAULT 'solo'`. Phase A ignores the column (always treats it as `'solo'`); Phase B flips specific artifacts to `'realtime'` to gate lock enforcement. Saves a Phase B migration and prevents a fragile save-path fork.
- ✅ **L-003 — restore rate-limit bucket**: separate `artifactRestore: { maxAttempts: 10, windowSeconds: 60 }` bucket, tighter than `artifactSave`. Restores are rarer in normal use and a shared bucket would permit history-erase abuse (each restore prunes one version while inserting one — flooding restores erases history faster than flooding saves under the same quota).

**Security implementation-discipline items** — M-001 through M-008, L-001, L-002, L-004 are handled by the backend agent during Phase 4 coding; none require spec amendments. Canonical summary: atomic Lua CAS on save path (M-001), `artifactLockAcquire: {20/min}` bucket (M-002), `artifactVersionRead` bucket with distinct list/content limits (M-003), metadata depth+size Zod constraints and explicit `content.max(5 MB)` at the validation layer (M-004), lock-release auth is holder-only with no separate membership check (M-005), audit every PUT — including metadata-only — with a `changes` object `{ contentChanged, titleChanged, summaryChanged }` (M-006), new `route-security.ts` manifest entries for each added route and `PUT /api/v1/artifacts/:id` updated from `ownership` to `permission` with author fallback noted (M-008), `artifact_lock_duration_seconds` histogram on release (L-001), operator-audit note in migration 0047 comments calling out custom roles and `@everyone` (L-002), single consistent 404 body for all version-not-found paths (L-004). The backend agent implementing Phase 4 MUST read `docs/reviews/f063-security-review.md` and apply each finding during coding.

## Phase B — Out of Scope (Future Feature)

These items are explicitly **not** part of F063 but will build on it:

- Real-time CRDT character-level concurrent editing (Yjs or Automerge)
- Live cursors and selections of other editors
- Operational Transformation across online/offline edits
- Presence-aware typing indicators in the editor viewport
- Conflict-free offline editing + sync on reconnect

Phase A ships a locked, save-triggered model so Phase B can focus purely on the CRDT problem without rewriting auth, versioning, or the editor shell.
