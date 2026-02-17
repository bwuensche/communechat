-- F045d: Artifacts table for agent-produced documents
-- Supports HTML, markdown, JSON, image, and plain text

CREATE TABLE artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES channels(id) ON DELETE SET NULL,
  type VARCHAR(20) NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary VARCHAR(500),
  content TEXT NOT NULL,
  metadata JSONB,
  pinned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_artifacts_author ON artifacts(author_id, created_at);
CREATE INDEX idx_artifacts_server ON artifacts(server_id, created_at);
CREATE INDEX idx_artifacts_channel ON artifacts(channel_id, created_at);
ALTER TABLE artifacts ADD CONSTRAINT chk_artifact_type CHECK (type IN ('html', 'markdown', 'json', 'image', 'text'));
