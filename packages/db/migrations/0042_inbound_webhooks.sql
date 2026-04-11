-- F057: Inbound Webhooks
-- Adds webhooks table (channel-bound webhook endpoints) and webhook_deliveries (delivery log)

CREATE TABLE webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  name VARCHAR(64) NOT NULL,
  token_hash VARCHAR(128) NOT NULL,
  token_prefix VARCHAR(12) NOT NULL,
  webhook_type VARCHAR(20) NOT NULL DEFAULT 'generic',
  created_by_id UUID NOT NULL REFERENCES actors(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMP
);

CREATE INDEX idx_webhooks_server ON webhooks(server_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_webhooks_channel ON webhooks(channel_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_webhooks_token_prefix ON webhooks(token_prefix) WHERE deleted_at IS NULL;

CREATE TABLE webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id UUID NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  status VARCHAR(10) NOT NULL,
  status_code INTEGER,
  request_body TEXT,
  error_message TEXT,
  message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  duration_ms INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id, created_at DESC);
