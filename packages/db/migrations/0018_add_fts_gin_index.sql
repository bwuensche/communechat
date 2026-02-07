-- Migration: Add GIN index for full-text search on messages (F038)
--
-- The search service uses to_tsvector('english', content) with plainto_tsquery
-- but no GIN index existed, causing sequential scans on every search.
-- This index makes full-text search performant at scale.

-- Create GIN index for full-text search
-- Note: Cannot use CONCURRENTLY inside a transaction block (which Drizzle migrations use),
-- so we use a regular CREATE INDEX. For a production migration on a large table,
-- consider running CONCURRENTLY outside the migration framework.
CREATE INDEX IF NOT EXISTS "idx_messages_content_fts"
  ON "messages" USING gin(to_tsvector('english', "content"));
