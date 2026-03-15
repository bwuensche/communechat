-- F051: Channel-scoped artifacts with user uploads and permissions
-- 1. FTS indexes for artifact search (title + summary)
CREATE INDEX IF NOT EXISTS "idx_artifacts_title_fts"
  ON "artifacts" USING gin(to_tsvector('english', "title"));
CREATE INDEX IF NOT EXISTS "idx_artifacts_summary_fts"
  ON "artifacts" USING gin(to_tsvector('english', COALESCE("summary", '')));

-- 2. Grant VIEW_ARTIFACTS to all default roles (bit 22)
UPDATE roles SET permissions = permissions | (1::bigint << 22)
  WHERE is_default = true;
