-- Migration: 0049_f065_agent_categories (F065)
--
-- Extends agent bindings + artifacts to support categories as a first-class
-- scope. See docs/features/f065-agent-category-bindings.md.
--
-- Three changes:
--
-- 1. `agent_bindings.target_type` now accepts 'category' in addition to
--    'channel' / 'thread' / 'dm'. The original CHECK constraint is replaced.
--
-- 2. `artifacts` gains a nullable `category_id` column. An artifact is scoped
--    to exactly one of: server (both null), category, or channel — enforced
--    by a CHECK constraint preventing both `category_id` and `channel_id`
--    from being set simultaneously.
--
-- 3. `category_permission_overrides` is a new table mirroring
--    `channel_permission_overrides`. It lets admins grant/deny the four
--    artifact permission bits (VIEW/UPLOAD/EDIT/MANAGE_ARTIFACTS) at the
--    category level. Categories always inherit from server by default — a
--    row in this table represents an explicit override.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. agent_bindings.target_type — allow 'category'
-- ---------------------------------------------------------------------------

ALTER TABLE agent_bindings
  DROP CONSTRAINT IF EXISTS agent_bindings_target_type_check;

ALTER TABLE agent_bindings
  ADD CONSTRAINT agent_bindings_target_type_check
    CHECK (target_type IN ('channel', 'thread', 'dm', 'category'));

-- ---------------------------------------------------------------------------
-- 2. artifacts.category_id — category scope, mutually exclusive with channel
-- ---------------------------------------------------------------------------

ALTER TABLE artifacts
  ADD COLUMN category_id uuid REFERENCES categories(id) ON DELETE SET NULL;

ALTER TABLE artifacts
  ADD CONSTRAINT artifacts_scope_exclusive
    CHECK (category_id IS NULL OR channel_id IS NULL);

-- Partial index: only index rows that have a category scope set. Keeps the
-- index small because most artifacts will be server- or channel-scoped.
CREATE INDEX idx_artifacts_category
  ON artifacts (category_id, created_at)
  WHERE category_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. category_permission_overrides — parallel to channel_permission_overrides
-- ---------------------------------------------------------------------------

CREATE TABLE category_permission_overrides (
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  role_id     uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  allow       bigint NOT NULL DEFAULT 0,
  deny        bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, role_id)
);

CREATE INDEX idx_category_overrides_category
  ON category_permission_overrides (category_id);

COMMIT;
