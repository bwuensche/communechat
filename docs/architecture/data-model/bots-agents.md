# Bot Framework & Agent Tables

Tables for the webhook bot framework (F024a), agent memory (F038), and native agent integration (F045).

## Bot Framework Tables (F024a)

### bots

Registered webhook bots per server. Each bot has a real user identity (`userId`) for authoring messages.

```sql
CREATE TABLE bots (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id       UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- bot's user identity
  owner_id        UUID NOT NULL REFERENCES users(id),                    -- who created the bot
  name            VARCHAR(64) NOT NULL,
  avatar_url      TEXT,
  webhook_url     TEXT NOT NULL,
  webhook_secret  VARCHAR(128) NOT NULL,
  description     TEXT,
  enabled         BOOLEAN NOT NULL DEFAULT true,
  config          JSONB NOT NULL,  -- { triggers: { onMention: bool, keywords?: string[] } }
  created_at      TIMESTAMP NOT NULL DEFAULT now(),
  updated_at      TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_bots_server ON bots(server_id);
CREATE UNIQUE INDEX idx_bots_server_name ON bots(server_id, name);
CREATE INDEX idx_bots_user ON bots(user_id);
CREATE INDEX idx_bots_server_enabled ON bots(server_id, enabled);
```

### bot_invocations

Webhook call log for debugging. Records each time a bot's webhook was invoked.

```sql
CREATE TABLE bot_invocations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id              UUID NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  channel_id          UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  trigger_message_id  UUID REFERENCES messages(id) ON DELETE SET NULL,
  response_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  trigger_type        VARCHAR(32) NOT NULL,  -- 'mention' or 'keyword'
  webhook_status      INTEGER,               -- HTTP status code
  webhook_duration_ms INTEGER,
  error               TEXT,
  created_at          TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_bot_invocations_bot_created ON bot_invocations(bot_id, created_at);
```

## Agent Memory (F038)

### agent_memory

Persistent key-value storage per agent user (`users.user_type IN ('bot', 'agent')`). Any user with a non-human `user_type` can use this. Resolution: `userId` -> check `users.user_type` -> direct CRUD on `agent_memory`.

Originally `bot_memory` keyed on `bot_id` (migration 0019); decoupled to `user_id` in migration 0020.

```sql
CREATE TABLE agent_memory (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key             VARCHAR(255) NOT NULL,
  value           JSONB NOT NULL,
  created_at      TIMESTAMP DEFAULT NOW(),
  updated_at      TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, key)
);

CREATE INDEX idx_agent_memory_prefix ON agent_memory (user_id, key varchar_pattern_ops);
CREATE INDEX idx_agent_memory_user_id ON agent_memory (user_id);
```

## Native Agent Integration Tables (F045)

### api_tokens

Hashed API tokens for headless agent authentication. Tokens use `cmc_` prefix with 48 random bytes, stored as SHA-256 hash. Lookup by prefix (first 8 chars), verify by full hash comparison. See [ADR-011](../../adr/011-api-token-auth-design.md).

```sql
CREATE TABLE api_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         VARCHAR(64) NOT NULL,
  token_prefix VARCHAR(12) NOT NULL,           -- First 8 chars of token body for display/lookup
  token_hash   VARCHAR(64) NOT NULL,           -- SHA-256 hash of full token
  scopes       TEXT[] NOT NULL,                -- Permission scopes: 'agent:status', 'agent:artifacts', etc.
  created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  last_used_at TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ                     -- Soft revoke: null = active
);

CREATE INDEX idx_api_tokens_prefix ON api_tokens(token_prefix) WHERE revoked_at IS NULL;
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id);
```

**Relationships**: `user_id` -> `users.id` (the agent user this token authenticates as)

**Notes**:

- Full token shown once at creation, then only prefix is retrievable
- Partial index on `token_prefix WHERE revoked_at IS NULL` for fast lookup excluding revoked tokens
- `scopes` array controls token permissions (e.g., `agent:status`, `agent:artifacts`, `messages:send`)
- `last_used_at` updated fire-and-forget on each successful auth

### activity_events

Per-agent activity feed for tracking agent actions in a server.

```sql
CREATE TABLE activity_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  event_type  VARCHAR(50) NOT NULL,            -- 'message_sent', 'artifact_created', etc.
  description TEXT,
  metadata    JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_activity_events_user_created ON activity_events(user_id, created_at DESC);
CREATE INDEX idx_activity_events_server_created ON activity_events(server_id, created_at DESC);
```

**Relationships**: `user_id` -> `users.id`, `server_id` -> `servers.id`

### artifacts

Rich content produced by agents: code snippets, analysis reports, generated documents.

```sql
CREATE TABLE artifacts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  channel_id  UUID REFERENCES channels(id) ON DELETE SET NULL,
  type        VARCHAR(20) NOT NULL,
  title       VARCHAR(255) NOT NULL,
  summary     VARCHAR(500),
  content     TEXT,
  metadata    JSONB,
  pinned      BOOLEAN DEFAULT FALSE NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_artifacts_author_created ON artifacts(author_id, created_at DESC);
CREATE INDEX idx_artifacts_server_created ON artifacts(server_id, created_at DESC);
CREATE INDEX idx_artifacts_channel_created ON artifacts(channel_id, created_at DESC);
```

**Relationships**: `author_id` -> `users.id`, `server_id` -> `servers.id`, `channel_id` -> `channels.id` (nullable, ON DELETE SET NULL)
