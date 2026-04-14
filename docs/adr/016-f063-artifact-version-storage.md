# ADR-016: F063 Artifact Editor — Version Storage Model

## Status

Proposed (F063 Phase 2 — design review)

## Context

F063 introduces an edit-with-history model for artifacts. Every save creates a new row in a new `artifact_versions` table, with a rolling retention cap of **50 versions per artifact**. The oldest version is pruned on insert once the cap is hit. Users can view prior versions and **restore** any one of them as a new version (copy-forward, non-destructive).

The open architectural question is **how to represent each version's content**:

- **Full content snapshots** — each version row stores the entire content string
- **Text diffs** — each version stores the change from the previous version (unified diff, Myers, or operational transforms)
- **Content-addressable blobs** — version rows reference a hash; a separate `artifact_blobs` table stores unique content by hash (deduplicates repeat saves)
- **Compressed blobs** — content stored as `bytea` with application-level compression (zlib/brotli)

The choice affects (1) total storage, (2) restore complexity, (3) query complexity, (4) operational/backup ergonomics, and (5) compatibility with Postgres's existing TOAST compression.

### Current Artifact Size Ceiling

- `MAX_CONTENT_SIZE = 5 MB` (enforced in `apps/gateway/src/modules/agents/artifact-service.ts:32` and `openclaw-commune/src/artifacts.ts:14`).
- The `content` column on `artifacts` is already `text`, which Postgres stores out-of-line via TOAST when the row exceeds the 2 KB inline limit. TOAST automatically compresses (LZ algorithm) entries ≥ 2 KB, typically achieving 30–60% compression for natural text.

### Observed / Assumed Size Distribution

We have no empirical data on actual artifact content sizes in production. The following ranges are **assumptions** driven by the feature's intended use:

- Markdown docs (roadmaps, specs, meeting notes): **5 KB – 30 KB** typical, up to ~100 KB occasionally.
- JSON configs (workflow definitions, bot settings): **1 KB – 20 KB** typical.
- Plaintext (logs, transcripts, scratch notes): **2 KB – 50 KB** typical.
- Large documents approaching the 5 MB cap: **rare** (< 1% of saves is our working assumption, to be validated via metrics in ARCH-012).

## Decision

**Store full content snapshots in a `text` column on `artifact_versions`.** No diffs, no content-addressable blobs, no application-level compression. Rely on Postgres TOAST compression for the underlying storage efficiency.

Schema shape (illustrative — implementer may adjust column ordering or types within the conventions set by `packages/db/CLAUDE.md`):

```sql
CREATE TABLE artifact_versions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id    uuid NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  version_number int  NOT NULL,
  content        text NOT NULL,
  title          varchar(255) NOT NULL,
  summary        varchar(500),
  editor_id      uuid NOT NULL REFERENCES actors(id),
  created_at     timestamp NOT NULL DEFAULT NOW(),
  UNIQUE (artifact_id, version_number)
);

CREATE INDEX idx_artifact_versions_artifact_created
  ON artifact_versions(artifact_id, created_at DESC);
```

Key properties:

- Each version captures a full point-in-time snapshot.
- Pruning is a simple `DELETE ... WHERE id IN (SELECT ... OFFSET 50)` at the end of the save transaction.
- Restore is `INSERT ... SELECT content FROM artifact_versions WHERE id = $1` — the new version is authored by the user who clicked restore, with the content of the historical version.
- Version-list responses must explicitly project only metadata columns (`id, artifact_id, version_number, title, summary, editor_id, created_at`) — never `content` — to keep payload sizes bounded.
- Full content is only fetched by `GET /artifacts/:id/versions/:versionId`.

## Storage Math

The key question: does the "full snapshot" model create an unreasonable storage liability under the 50-version cap?

### Worst-Case (Absolute Upper Bound)

- 50 versions × 5 MB (max content size) = **250 MB per artifact, pre-TOAST-compression**.
- Post-TOAST compression (assume 40% savings on typical text): **~150 MB per artifact**.
- 10,000 maxed-out artifacts: **~1.5 TB**. Manageable but attention-getting.

### Expected Case (Assumed Distribution)

Using the assumptions above, the p95 artifact content size is ~30 KB (markdown roadmap class). A mature artifact (50 versions) stores 50 × 30 KB = **1.5 MB raw**, compressed to **~900 KB** after TOAST.

| Artifact profile    | Avg content | 50-version raw | 50-version compressed |
| ------------------- | ----------- | -------------- | --------------------- |
| Small config (JSON) | 5 KB        | 250 KB         | 150 KB                |
| Typical markdown    | 30 KB       | 1.5 MB         | 900 KB                |
| Large markdown      | 100 KB      | 5 MB           | 3 MB                  |
| Long plaintext      | 50 KB       | 2.5 MB         | 1.5 MB                |
| Worst case (5 MB)   | 5 MB        | 250 MB         | 150 MB                |

### At 10,000 Artifacts (Speculative Forward Projection)

If we assume a roughly log-normal distribution of content sizes dominated by the "typical markdown" class:

- Median artifact: **~900 KB after compression across 50 versions**.
- 10,000 mature artifacts: **~9 GB**.
- 100,000 mature artifacts: **~90 GB**.

Storage at this scale fits comfortably within an existing Postgres cluster; this is not a driver for storage externalization.

### Pruning Semantics

Pruning is by `version_number` (not `created_at`), so restoring an old version does NOT revive pruned ancestors. Versions 1–50 → save v51 → v1 is pruned → v2 becomes the oldest. Restoring v3 creates v52 with v3's content; the pruned v1 is not re-materialized.

## Consequences

### Positive

- **Trivial restore path**. `INSERT ... SELECT content FROM ... WHERE id = $1` with a new `version_number` and `editor_id`. One SQL statement, no application logic. Non-destructive by construction.
- **Trivial read path**. The history panel's "View version N" fetch is a single row lookup.
- **No chain dependencies**. Corrupting or deleting any single version row has no cascade effect — every row is self-contained.
- **Storage characteristics are predictable**. `50 × content_size` is a linear, obvious bound. No "what if diff reconstruction takes ages" operational surprises.
- **Leverages Postgres TOAST**. We don't need to build compression infrastructure — Postgres already does it for `text` columns > 2 KB, and the compression algorithm is well-tested.
- **Full-text search stays trivial**. The current `artifacts` table uses `to_tsvector` / GIN indexes; adding search across version history (a future feature) is a direct extension. Diff-based storage would require reconstructing content first.
- **Backup and restore are straightforward**. `pg_dump` + `pg_restore` handle the versions table exactly the same as any other. No out-of-band blob store to coordinate.
- **Drizzle query patterns are boring**. The implementing agent writes queries that look exactly like existing artifact queries. No new mental model.
- **Version deletion on artifact deletion** is free via `ON DELETE CASCADE` — no separate cleanup job for orphaned blobs.

### Negative

- **Worst-case storage is 50× the artifact cap**. A maliciously churning 5-MB artifact can consume ~150 MB (post-compression). Mitigations:
  - The per-user 2-second save rate limit bounds how fast an attacker can churn (max 30 saves/minute × 5 MB = 150 MB/minute pre-compression — but they hit the 50-version cap after ~50 saves).
  - The existing 5 MB content cap caps the per-version size.
  - Observability metric (see ARCH-012) tracks per-artifact total version bytes; operators can alert on outliers.
- **Duplicate content is stored multiple times**. If a user edits a tiny field and saves, the entire content is written again. Diff or CAS storage would deduplicate. We accept the redundancy because the compression ratio from TOAST is good and the 50-version cap bounds the duplication.
- **No visibility into _what changed_ between versions** server-side. The diff is computed client-side in the history panel (or not at all in Phase A). This is a UX concern, not a storage one — see the wireframe which shows "+42 / −18 chars" deltas, but those are client-computed.

### Neutral

- Postgres TOAST compression is transparent — it affects storage but not query semantics or Drizzle query shape.
- Version numbers are monotonic per artifact but not globally unique across artifacts. This is the standard pattern and matches user expectations.
- The 50-cap is a hard-coded constant. If we later want per-server configuration, it's a column on the `servers` or `server_settings` table — a straightforward migration at that point.

## Alternatives Considered

### Alternative 1: Diff-Based Storage (Myers / Unified Diff)

- **Pros**:
  - Much smaller storage for iterative edits. Typical markdown edits change < 10% of content; a diff would store ~1/10 of the full snapshot.
  - Projected 10–15× storage reduction on typical edit patterns.
  - Matches what `git` does internally (though git's pack files are a far more sophisticated version of the concept).
- **Cons**:
  - **Restore complexity**. Restoring version N requires finding the nearest anchor (full snapshot) and replaying all diffs from there to N. Introduces chain dependencies.
  - **Corruption fragility**. A single corrupted row breaks every downstream version.
  - **Reconstruction cost at read time**. The "View version N" request performs a variable amount of work depending on N's distance from the nearest anchor. Unpredictable latency.
  - **Anchor management**. We'd need to periodically insert full snapshots to keep chains short. That's half of an implementation of CAS storage, at which point we should just use CAS.
  - **Restore-after-prune is dangerous**. If pruning removes the anchor of a diff chain, every dependent version is broken. Avoiding this requires tracking dependencies, which is state a simple table should not have.
  - **Full-text search becomes inaccessible** across history without costly reconstruction.
  - **The 50-version cap removes most of the win**. Diff storage pays off when chains are long. A 50-version cap already bounds the worst case to 50 × max_content; diffs reduce a bounded problem, not an unbounded one.
- **Why rejected**: The operational complexity isn't justified by the storage savings at our expected scale. Diffs are the right choice when history is unbounded and typical edits are tiny, not when history is capped at 50 and edit sizes are unknown.

### Alternative 2: Content-Addressable Storage (Git-Style Blobs)

- **Pros**:
  - Deduplicates identical content across versions and across artifacts (two users saving the same config get stored once).
  - Storage-efficient for repeated saves (e.g. save-edit-undo-save produces a single blob on the second save).
  - Clean separation of metadata from content.
- **Cons**:
  - **Adds a new table** (`artifact_content_blobs` with `hash PRIMARY KEY, content text`).
  - **Garbage collection**. When a version row is pruned, the blob may or may not still be referenced. We'd need refcount tracking or a periodic GC job.
  - **Additional join on read**. Every version fetch becomes a JOIN across two tables.
  - **Hash collision handling** (cryptographically unlikely but adds a paranoia check).
  - **Operational complexity far out of proportion** to the storage savings for a 50-version-capped feature.
- **Why rejected**: Overengineering. CAS is the right answer for unbounded version history or very large content (image/video stores). For a 50-version cap on text content under 5 MB, the extra moving parts are pure cost.

### Alternative 3: Compressed `bytea` Column

- **Pros**: Explicit control over compression. Can pick brotli for higher ratios than Postgres's LZ.
- **Cons**:
  - Postgres TOAST already compresses `text` columns, and the extra compression gain from brotli is typically marginal (5–15% over LZ for natural text) at the cost of more CPU per read.
  - `bytea` columns hide content from future full-text search hooks.
  - The application layer has to encode/decode on every read/write, which is boilerplate.
  - Corrupts the "text in, text out" mental model that Drizzle makes easy.
- **Why rejected**: Marginal storage win, significant ergonomic loss. TOAST already does 80% of the job for free.

### Alternative 4: Separate Object Store (MinIO / S3)

- **Pros**: Offloads content from Postgres entirely. Storage scales independently from the database.
- **Cons**:
  - Introduces a second consistency domain (the version row and the blob may get out of sync).
  - Adds a network hop per read.
  - Backup/restore must coordinate two systems.
  - At our expected scale (<100 GB) the DB is the simpler store.
- **Why rejected**: Not appropriate until the storage volume crosses into "database is straining" territory. For Phase A, Postgres handles it comfortably.

### Alternative 5: Hybrid (Recent Versions Full, Old Versions Diffed)

- **Pros**: Keeps the recent-access fast path simple and the cold-path storage-efficient.
- **Cons**: Requires a compaction job and a "format tag" column per row. Doubles the implementation surface.
- **Why rejected**: The complexity doubles the implementation cost to solve a problem we don't have. Revisit if metrics show storage growth is actually an issue.

## Validation Plan (Post-Launch)

The assumptions in the storage math are unverified. After F063 ships, we should:

1. Emit the `artifact_content_bytes` histogram (see ARCH-012 in the F063 architecture review) labeled by `type`.
2. Add an ad-hoc query metric: `SELECT artifact_id, sum(octet_length(content)) FROM artifact_versions GROUP BY artifact_id ORDER BY sum DESC LIMIT 100` to identify outliers.
3. Revisit this ADR if the p95 per-artifact total exceeds ~5 MB or if storage consumption grows faster than linearly with user adoption.

If the validation shows the assumptions were wrong (e.g. p95 is 500 KB, not 30 KB), we may need to revisit:

- Lowering the 50-version cap.
- Adopting diff storage (Alternative 1) retroactively, with a migration.
- Introducing per-server caps on total version bytes.

The point of this ADR is not to claim the numbers are right — it's to document the reasoning and the escape hatches.

## References

- [Feature spec — F063](../features/f063-artifact-editor.md)
- [F063 architecture review](../reviews/f063-architecture-review.md)
- [ADR-010 JSONB Storage for Components](010-genui-jsonb-components.md) — prior decision favoring simplicity over structural richness
- [Postgres TOAST documentation](https://www.postgresql.org/docs/current/storage-toast.html) — the out-of-line compression mechanism we rely on
- [Drizzle schema conventions](../../packages/db/CLAUDE.md)
- [LEARNINGS L025](../../LEARNINGS.md) — INSERT...SELECT to preserve microsecond timestamp precision; relevant to the save-path transaction
