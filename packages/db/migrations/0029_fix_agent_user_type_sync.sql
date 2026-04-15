-- F045 fix: Remove is_bot column (replaced by user_type), fix FK/constraints, add utility triggers
--
-- The is_bot boolean was added in 0017 for the bot framework. Migration 0024 added user_type
-- as a richer discriminator (human/bot/agent) but kept is_bot, creating a dual-column problem.
-- This migration completes the transition: backfill any drifted rows, then drop is_bot.

-- =============================================================================
-- 1. Backfill any records that drifted between migration 0024 and now
-- =============================================================================
-- Bots created by bot-service after 0024 had is_bot=true but user_type='human' (the default).
UPDATE users SET user_type = 'bot' WHERE is_bot = true AND user_type = 'human';

-- =============================================================================
-- 2. Drop the is_bot column — user_type is now the sole discriminator
-- =============================================================================
ALTER TABLE users DROP COLUMN is_bot;

-- =============================================================================
-- 3. Fix owner_id FK to CASCADE on owner deletion
-- =============================================================================
-- Without this, deleting a human user who owns agents/bots fails with FK violation.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_owner_id_fkey;
ALTER TABLE users ADD CONSTRAINT users_owner_id_fkey
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

-- =============================================================================
-- 4. Fix api_tokens.created_at to NOT NULL (consistent with all other tables)
-- =============================================================================
UPDATE api_tokens SET created_at = NOW() WHERE created_at IS NULL;
ALTER TABLE api_tokens ALTER COLUMN created_at SET NOT NULL;

-- =============================================================================
-- 5. Pruning function for activity_events (called via scheduled job)
-- =============================================================================
-- Migration 0027 comment promised "auto-prune after 30 days" but had no mechanism.
-- Usage: SELECT prune_activity_events();        -- default 30 days
--        SELECT prune_activity_events(7);       -- custom retention
CREATE OR REPLACE FUNCTION prune_activity_events(retention_days INTEGER DEFAULT 30)
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM activity_events
  WHERE created_at < NOW() - make_interval(days => retention_days);
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- 6. Auto-update updated_at trigger for artifacts table
-- =============================================================================
-- PostgreSQL has no ON UPDATE CURRENT_TIMESTAMP like MySQL.
-- Without this trigger, direct SQL updates would leave stale updated_at values.
--
-- F063 hardening (2026-04-15): `NOW()` has microsecond precision but every
-- layer above (JS Date, ISO-string round-trips, client baseVersion cache)
-- only has millisecond precision. Truncating to milliseconds here keeps all
-- four layers in exact lockstep so optimistic concurrency on
-- `WHERE updated_at = baseVersion` matches deterministically. See
-- LEARNINGS.md L035 for the full story. This is not about losing precision
-- that anyone observes — user-facing timestamps round to ms anyway — it is
-- about making the round-trip lossless.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := date_trunc('milliseconds', NOW());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_artifacts_updated_at
  BEFORE UPDATE ON artifacts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
