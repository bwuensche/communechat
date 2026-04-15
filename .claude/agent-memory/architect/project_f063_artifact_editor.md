---
name: F063 Artifact Editor — Phase 2 Design Decisions
description: Key architectural decisions made during F063 Phase 2 review (editor library, version storage, lock state, concurrency, Phase B readiness constraints)
type: project
---

F063 adds an in-place editor to the existing ArtifactViewer. Phase A = solo edit + live read-updates + soft lock; Phase B (separate future feature) = CRDT-backed real-time editing.

**Why:** user explicitly scoped F063 as Phase A only, with Phase B deferred to its own feature. Design decisions for Phase A must not paint us into a corner for the Phase B CRDT swap.

**How to apply:** when future F063-adjacent work (Phase B, inline comments, templates, etc.) lands, consult `docs/reviews/f063-architecture-review.md` and the two ADRs below. The Phase B readiness constraints (ARCH-013) are the key survivability check.

Key decisions (Phase 2 review, 2026-04-14):

- **Editor lib**: CodeMirror 6 (lazy-loaded). Rejected Monaco (bundle), tiptap (wrong UX), textarea (missing features). ADR-015.
- **Version storage**: full text snapshots in `artifact_versions.content TEXT`, rely on Postgres TOAST compression, 50-version cap. Rejected diffs/CAS/bytea for operational complexity. ADR-016.
- **Lock state**: Redis `artifact:{id}:lock` with 60s TTL, heartbeat extends via Lua CAS. No DB lock table.
- **Lock heartbeat transport**: WebSocket multiplex (new `artifact:heartbeat` inbound message type), not HTTP poll.
- **Save concurrency**: defense in depth — Lua CAS on the lock + `updatedAt` optimistic tripwire + single DB transaction. Returns `409 LOCK_LOST` vs `409 VERSION_CONFLICT`.
- **Pub/sub channel**: reuse existing `server:{serverId}:messages` channel (don't split). Three new event types added to the union.
- **Version pruning**: single transaction with INSERT + UPDATE + OFFSET-50 DELETE.
- **Rate limits**: new buckets `artifactSave` (30/min per user+artifact), `artifactLockAcquire` (20/min per user).
- **Audit log**: save + restore audited; lock events NOT audited. New action types `ARTIFACT_SAVE`, `ARTIFACT_RESTORE`; new target type `artifact`.
- **Agent edits**: reuse existing `PUT /artifacts/:id` (author fallback preserved), add `commune_update_artifact` OpenClaw tool, keep single `agent:artifacts` scope.
- **Migration**: split — migration creates table + permission bit; backfill is a separate job. Inlining the v1 snapshot backfill in the migration is unsafe for large tables.
- **Observability**: six new Prometheus metrics (save counter + latency, lock acquire counter, lock hold duration, prune counter, content bytes histogram).

**Phase B readiness constraints (ARCH-013)** — Phase A MUST preserve these or Phase B becomes a rewrite:

1. `ArtifactEditor` takes a content-source abstraction (`contentProvider`), not a direct store dep
2. Save signature accepts `{contentSource: "full" | "ops", payload}` envelope, Phase A only implements "full"
3. Lock check is opt-in per `collaborationMode` (solo = lock; realtime = no lock) — store as JSONB metadata key
4. WS events include a `version: 1` discriminator so Phase B can add fields without breaking Phase A clients

**Known unresolved spec ambiguities** (flagged for the lead):

- Metadata-only updates under a lock — must holder still hold it, or is "no lock held" sufficient?
- Re-acquire lock after WS reconnect semantics
- First-save v1/v2 handling if backfill is deferred
- Agent default permissions (upload-only vs upload+edit)
- Whether pagination is needed for a 50-row version list (recommend: no)

**Files:**

- Review: `docs/reviews/f063-architecture-review.md`
- ADR-015: `docs/adr/015-f063-editor-library-choice.md`
- ADR-016: `docs/adr/016-f063-artifact-version-storage.md`
- Feature spec: `docs/features/f063-artifact-editor.md`
- Wireframe: `docs/designs/F063/wireframe.html`
