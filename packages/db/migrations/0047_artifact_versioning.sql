-- Migration: 0047_artifact_versioning (F063)
--
-- Adds artifact versioning + soft-lock collaboration infrastructure for the
-- F063 Artifact Editor. See docs/features/f063-artifact-editor.md.
--
-- Three changes:
--
-- 1. New `artifact_versions` table for version snapshots (full content per
--    version). Rolling retention cap (default 50) is a server-level setting
--    (`servers.settings.artifactRetentionCap`) enforced at save time; the
--    oldest version is pruned on insert once the cap is hit. The unique
--    constraint on `(artifact_id, version_number)` catches concurrent-insert
--    races at the DB layer. A partial unique index on `(artifact_id, save_nonce)`
--    provides F062-style save idempotency for unreliable-network retries.
--
-- 2. New `collaboration_mode` column on `artifacts` (default 'solo'). Phase A
--    always treats it as 'solo'; Phase B will flip specific artifacts to
--    'realtime' to bypass the lock check for CRDT-backed editing. Adding
--    this column now (rather than deferring to a future migration) avoids a
--    fragile save-path fork during the Phase B rollout. See ARCH-013 in
--    docs/reviews/f063-architecture-review.md.
--
-- 3. Grants EDIT_ARTIFACTS (bit 28) to every role that already holds
--    UPLOAD_ARTIFACTS (bit 23). See docs/features/f063-artifact-editor.md
--    Decisions section ("Default EDIT_ARTIFACTS grant for new agents").
--
-- *** OPERATOR AUDIT REQUIRED (security L-002, H-004) ***
--    The grant in step 3 is intentionally broad. It touches ALL roles with
--    UPLOAD_ARTIFACTS, including:
--      - Custom roles created for specific agent-only upload workflows
--      - `@everyone` roles that explicitly hold UPLOAD_ARTIFACTS
--      - Agent API tokens whose roles have UPLOAD_ARTIFACTS
--    After this migration runs, operators MUST audit agent API tokens and
--    non-default roles. Revoke or re-issue tokens for "create-only" agents
--    where silent acquisition of edit rights is undesirable. The agent
--    creation UI defaults new agents to UPLOAD_ARTIFACTS only; explicit
--    opt-in is required for EDIT_ARTIFACTS.
--
-- The v1 snapshot backfill for pre-existing artifacts is NOT inlined in this
-- migration (ARCH-011). On large `artifacts` tables it would hold a write
-- lock for the duration and risk blocking saves. Instead:
--   (a) this migration creates an empty `artifact_versions` table,
--   (b) the `createArtifact` service seeds v1 synchronously for every new
--       artifact from day one,
--   (c) a background job (tracked as a follow-up) backfills v1 for artifacts
--       that predate the migration, batched and rate-limited.
-- Pre-existing artifacts without a v1 render with an empty history panel
-- ("No previous versions") until the backfill completes — acceptable for a
-- Phase A launch.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. artifact_versions — full-snapshot version history
-- ---------------------------------------------------------------------------

CREATE TABLE artifact_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id     uuid NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  version_number  integer NOT NULL,
  content         text NOT NULL,
  title           varchar(255) NOT NULL,
  summary         varchar(500),
  editor_id       uuid NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  -- F063 / security I-004: optional client nonce for save-retry idempotency.
  -- Partial unique index below only enforces uniqueness when the nonce is set.
  save_nonce      uuid,
  created_at      timestamptz NOT NULL DEFAULT NOW()
);

-- Hot path: list versions for an artifact, newest first.
CREATE INDEX idx_artifact_versions_artifact_created
  ON artifact_versions (artifact_id, created_at DESC);

-- Catch concurrent-insert races at the DB layer — there can only ever be
-- one row per (artifact_id, version_number), even under a lock-TTL race.
CREATE UNIQUE INDEX artifact_versions_unique_number
  ON artifact_versions (artifact_id, version_number);

-- F062-style nonce dedup — only enforced when the client supplied a nonce.
-- Partial unique index permits multiple NULL rows for non-idempotent saves.
CREATE UNIQUE INDEX artifact_versions_unique_save_nonce
  ON artifact_versions (artifact_id, save_nonce)
  WHERE save_nonce IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. artifacts.collaboration_mode — per-artifact lock-mode flag (ARCH-013)
-- ---------------------------------------------------------------------------

ALTER TABLE artifacts
  ADD COLUMN collaboration_mode varchar(20) NOT NULL DEFAULT 'solo';

-- ---------------------------------------------------------------------------
-- 3. Grant EDIT_ARTIFACTS (bit 28) to every role with UPLOAD_ARTIFACTS (bit 23)
-- ---------------------------------------------------------------------------
--
-- OPERATOR AUDIT REQUIRED after this runs — see the header comment above.
-- This grant is intentionally broad; custom roles, @everyone with upload, and
-- agent-bound roles all receive EDIT_ARTIFACTS silently. Audit tokens and
-- re-issue any that should remain create-only.

UPDATE roles
   SET permissions = permissions | (1::bigint << 28)
 WHERE (permissions & (1::bigint << 23)) != 0;

COMMIT;
