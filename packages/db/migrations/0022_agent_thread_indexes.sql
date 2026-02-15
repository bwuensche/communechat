-- F043: Agent-Centric Thread & Reply API
-- New indexes and updated_at column for agent thread discovery

-- D1: Index for "threads created by user X" (agent's own threads)
CREATE INDEX idx_threads_creator ON threads(creator_id);

-- D2: Index for "threads with activity since timestamp" in a channel
-- Supports cursor pagination and activity queries
CREATE INDEX idx_threads_channel_activity
  ON threads(channel_id, last_reply_at DESC, id DESC);

-- D3: Covering index for thread replies by author (agent participation)
-- Supports: "threads where I have replied" queries
CREATE INDEX idx_messages_author_thread
  ON messages(author_id, thread_id)
  WHERE thread_id IS NOT NULL;

-- D4: Add updated_at column for delta sync
ALTER TABLE threads ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT NOW();

-- D5: Index for delta sync queries
CREATE INDEX idx_threads_updated ON threads(updated_at DESC);

-- Backfill existing threads: set updated_at to most recent activity
UPDATE threads SET updated_at = COALESCE(last_reply_at, created_at);
