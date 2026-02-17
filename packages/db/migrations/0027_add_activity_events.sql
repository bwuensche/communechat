-- F045c: Activity events table for agent activity feed
-- Append-only log with auto-prune after 30 days

CREATE TABLE activity_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL,
  description TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_activity_events_user ON activity_events(user_id, created_at);
CREATE INDEX idx_activity_events_server ON activity_events(server_id, created_at);
