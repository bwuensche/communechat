-- F048 Phase 3: Rename users → actors, drop moved columns, create backward-compat view.
-- IMPORTANT: Run validate-actors-consistency.ts BEFORE applying this migration.
-- Rollback: see comments at each step.

-- =============================================================================
-- 1) Rename table (preserves ALL foreign keys, indexes, constraints)
-- =============================================================================
ALTER TABLE "users" RENAME TO "actors";

-- Rename primary key constraint
ALTER TABLE "actors" RENAME CONSTRAINT "users_pkey" TO "actors_pkey";

-- Rename user_type → actor_type
ALTER TABLE "actors" RENAME COLUMN "user_type" TO "actor_type";

-- Update CHECK constraint name
ALTER TABLE "actors" DROP CONSTRAINT IF EXISTS "chk_user_type";
ALTER TABLE "actors"
  ADD CONSTRAINT "chk_actor_type"
  CHECK ("actor_type" IN ('human', 'agent'));

-- =============================================================================
-- 2) Drop columns that moved to user_credentials
-- =============================================================================
ALTER TABLE "actors" DROP COLUMN "email";
ALTER TABLE "actors" DROP COLUMN "password_hash";
ALTER TABLE "actors" DROP COLUMN "email_verified";
ALTER TABLE "actors" DROP COLUMN "email_verified_manually";
ALTER TABLE "actors" DROP COLUMN "verification_token";
ALTER TABLE "actors" DROP COLUMN "suspended_at";
ALTER TABLE "actors" DROP COLUMN "suspended_until";
ALTER TABLE "actors" DROP COLUMN "password_reset_required";

-- =============================================================================
-- 3) Drop columns that moved to agents table
-- =============================================================================
ALTER TABLE "actors" DROP COLUMN "owner_id";
ALTER TABLE "actors" DROP COLUMN "agent_meta";

-- =============================================================================
-- 4) Drop indexes that referenced moved columns (they're auto-dropped with columns)
--    But explicitly drop any that might remain
-- =============================================================================
DROP INDEX IF EXISTS "idx_users_email";
DROP INDEX IF EXISTS "idx_users_verification_token";
DROP INDEX IF EXISTS "idx_users_suspended";

-- =============================================================================
-- 5) Update user_credentials and agents FKs to reference actors
--    (They already point to the right physical table since we renamed it,
--     but the constraint names may still reference "users")
-- =============================================================================
-- user_credentials FK already points to the renamed table — no change needed.
-- agents FK already points to the renamed table — no change needed.

-- =============================================================================
-- 6) Create backward-compatible view for any remaining code
-- =============================================================================
CREATE OR REPLACE VIEW "users" AS
SELECT
  a.id, a.username, a.display_name, a.avatar_url, a.status,
  a.custom_status, a.show_activity_status,
  a.actor_type AS user_type,
  a.created_at, a.updated_at,
  c.email, c.password_hash, c.email_verified, c.email_verified_manually,
  c.verification_token, c.suspended_at, c.suspended_until, c.password_reset_required,
  ag.owner_id, ag.agent_meta
FROM actors a
LEFT JOIN user_credentials c ON c.actor_id = a.id
LEFT JOIN agents ag ON ag.actor_id = a.id;
