# Webhook Tables

Tables for inbound webhooks and delivery logging (F057).

Webhooks allow external services (Prometheus Alertmanager, Grafana, custom HTTP clients) to post messages into channels via authenticated URL endpoints. Each webhook gets its own actor identity.

## webhooks (F057)

Channel-bound webhook endpoints. Each webhook has a hashed token for URL-based authentication and an associated actor for message authorship.

```sql
CREATE TABLE webhooks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id    UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  server_id     UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  actor_id      UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  name          VARCHAR(64) NOT NULL,
  token_hash    VARCHAR(128) NOT NULL,       -- SHA-256 hash of the raw token
  token_prefix  VARCHAR(12) NOT NULL,        -- First 12 chars of raw token (for display)
  webhook_type  VARCHAR(20) NOT NULL DEFAULT 'generic',  -- generic | alertmanager | grafana | github | gitlab
  created_by_id UUID NOT NULL REFERENCES actors(id),
  created_at    TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMP NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMP                    -- Soft delete
);

-- Partial indexes filter on non-deleted webhooks
CREATE INDEX idx_webhooks_server ON webhooks(server_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_webhooks_channel ON webhooks(channel_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_webhooks_token_prefix ON webhooks(token_prefix) WHERE deleted_at IS NULL;
```

### Relationships

- `channel_id` → `channels(id)`: Target channel for posted messages
- `server_id` → `servers(id)`: Parent server (denormalized from channel for query efficiency)
- `actor_id` → `actors(id)`: Webhook actor identity (`actorType: "webhook"`) used as message author
- `created_by_id` → `actors(id)`: Human user who created the webhook

### Security Model

- Raw token shown only once at creation/regeneration
- Token stored as SHA-256 hash; verified via `timingSafeEqual`
- Token prefix stored for UI display (masked remainder)
- Soft delete (`deleted_at`) immediately stops accepting payloads

## webhook_deliveries (F057)

Delivery log for inbound webhook payloads. Tracks success/failure, timing, and truncated request bodies. 7-day retention via daily cleanup job.

```sql
CREATE TABLE webhook_deliveries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id    UUID NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  status        VARCHAR(10) NOT NULL,       -- 'success' | 'error'
  status_code   INTEGER,                    -- HTTP status code returned
  request_body  TEXT,                        -- Truncated to 4KB (WHOOK-002)
  error_message TEXT,                        -- Error description on failure
  message_id    UUID REFERENCES messages(id) ON DELETE SET NULL,
  duration_ms   INTEGER,                    -- Processing time in milliseconds
  created_at    TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id, created_at DESC);
```

### Retention

- Daily cleanup job deletes deliveries older than 7 days
- Runs on gateway startup and every 24 hours thereafter
- Request body truncated to 4KB to limit storage
