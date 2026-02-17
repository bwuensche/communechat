# Data Model

Entity definitions and relationships for Commune.

## Entity Relationship Diagram

```
┌─────────────┐       ┌─────────────┐       ┌─────────────┐
│    User     │───────│   Member    │───────│   Server    │
│             │  1:N  │ (join table)│  N:1  │             │
│ - id        │       │ - joinedAt  │       │ - id        │
│ - email     │       │ - nickname  │       │ - name      │
│ - username  │       │             │       │ - ownerId   │
│ - password  │       └──────┬──────┘       └──────┬──────┘
│ - avatar    │              │                     │
└─────────────┘              │ N:M                 │ 1:N
                             ▼                     ▼
                      ┌─────────────┐       ┌─────────────┐
                      │    Role     │       │  Category   │
                      │             │       │             │
                      │ - id        │       │ - id        │
                      │ - name      │       │ - name      │
                      │ - color     │       │ - position  │
                      │ - perms     │       │             │
                      └─────────────┘       └──────┬──────┘
                                                   │ 1:N
                                                   ▼
                                            ┌─────────────┐
                                            │   Channel   │
                                            │             │
                                            │ - id        │
                                            │ - name      │
                                            │ - type      │
                                            │ - position  │
                                            └──────┬──────┘
                                                   │ 1:N
                           ┌───────────────────────┼───────────────────────┐
                           ▼                       ▼                       ▼
                    ┌─────────────┐         ┌─────────────┐         ┌─────────────┐
                    │   Message   │         │   Thread    │         │ VoiceState  │
                    │             │         │             │         │             │
                    │ - id        │    ◄────│ - messageId │         │ - muted     │
                    │ - content   │         │ - id        │         │ - deafened  │
                    │ - authorId  │         │             │         │ - streaming │
                    │ - createdAt │         └─────────────┘         └─────────────┘
                    └─────────────┘
```

## Core Tables

### users

```sql
CREATE TABLE users (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email                   VARCHAR(255) UNIQUE NOT NULL,
  username                VARCHAR(32) UNIQUE NOT NULL,
  display_name            VARCHAR(64),
  password_hash           VARCHAR(255) NOT NULL,
  avatar_url              TEXT,
  status                  VARCHAR(20) DEFAULT 'offline',
  email_verified          BOOLEAN DEFAULT FALSE NOT NULL,
  verification_token      VARCHAR(64),
  suspended_at            TIMESTAMP,                       -- F020: When user was suspended
  suspended_until         TIMESTAMP,                       -- F020: When suspension expires (null = permanent)
  email_verified_manually BOOLEAN DEFAULT FALSE NOT NULL,  -- F020: Admin verified email
  password_reset_required BOOLEAN DEFAULT FALSE NOT NULL,  -- F020: User must reset password at login
  user_type               VARCHAR(10) DEFAULT 'human',             -- F045: 'human' | 'agent'
  owner_id                UUID REFERENCES users(id),               -- F045: Human who created this agent (null for humans)
  agent_meta              JSONB,                                   -- F045: Agent metadata (model, description, capabilities)
  created_at              TIMESTAMP DEFAULT NOW(),
  updated_at              TIMESTAMP DEFAULT NOW(),
  CONSTRAINT chk_user_type CHECK (user_type IN ('human', 'agent'))  -- F045
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_username ON users(username);
CREATE INDEX idx_users_verification_token ON users(verification_token);
CREATE INDEX idx_users_suspended_at ON users(suspended_at) WHERE suspended_at IS NOT NULL;  -- F020
CREATE INDEX idx_users_user_type ON users(user_type);              -- F045
CREATE INDEX idx_users_owner_id ON users(owner_id);                -- F045
```

**F045 additions**: The `users` table gains three columns for native agent support:

- `user_type` — `VARCHAR(10) DEFAULT 'human'` with `CHECK (user_type IN ('human', 'agent'))`. Replaces the boolean `is_bot` flag with a more extensible enum-style column.
- `owner_id` — `UUID REFERENCES users(id)` (nullable). The human user who created this agent. NULL for human users.
- `agent_meta` — `JSONB` (nullable). Stores agent-specific metadata (model, description, capabilities, avatar configuration, etc.).

### servers

```sql
CREATE TABLE servers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(100) NOT NULL,
  icon_url    TEXT,
  owner_id    UUID NOT NULL REFERENCES users(id),
  description TEXT,
  agents_enabled      BOOLEAN DEFAULT FALSE,       -- F045: Server-level toggle for agents
  max_agents_per_user INTEGER DEFAULT 3,           -- F045: Per-user cap on agents in this server
  deleted_at  TIMESTAMP,  -- Soft delete support
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_servers_owner ON servers(owner_id);
CREATE INDEX idx_servers_deleted ON servers(deleted_at);
```

**F045 additions**: The `servers` table gains two columns for agent governance:

- `agents_enabled` — `BOOLEAN DEFAULT FALSE`. Server-level toggle for allowing agents.
- `max_agents_per_user` — `INTEGER DEFAULT 3`. Per-user cap on how many agents can be created in this server.

### members

```sql
CREATE TABLE members (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  nickname   VARCHAR(64),
  joined_at  TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (user_id, server_id)
);

CREATE INDEX idx_members_server ON members(server_id);
```

### roles

```sql
CREATE TABLE roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name        VARCHAR(64) NOT NULL,
  color       VARCHAR(7),  -- Hex color
  permissions BIGINT DEFAULT 0,
  position    INTEGER DEFAULT 0,
  is_default  BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_roles_server ON roles(server_id);
```

### member_roles

```sql
CREATE TABLE member_roles (
  user_id   UUID NOT NULL,
  server_id UUID NOT NULL,
  role_id   UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, server_id, role_id),
  FOREIGN KEY (user_id, server_id) REFERENCES members(user_id, server_id) ON DELETE CASCADE
);
```

### channel_permission_overrides (F005)

```sql
-- Channel-level permission overrides for roles
CREATE TABLE channel_permission_overrides (
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  role_id    UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  allow      BIGINT NOT NULL DEFAULT 0,  -- Permissions to grant
  deny       BIGINT NOT NULL DEFAULT 0,  -- Permissions to deny
  PRIMARY KEY (channel_id, role_id)
);

CREATE INDEX idx_channel_overrides_channel ON channel_permission_overrides(channel_id);

-- Permission computation:
-- final_perms = (base_perms & ~deny) | allow
```

### invites

```sql
CREATE TABLE invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  code       VARCHAR(10) UNIQUE NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  max_uses   INTEGER,
  uses       INTEGER DEFAULT 0 NOT NULL,
  expires_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_invites_code ON invites(code);
CREATE INDEX idx_invites_server ON invites(server_id);
```

### categories

```sql
CREATE TABLE categories (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name      VARCHAR(100) NOT NULL,
  position  INTEGER DEFAULT 0
);

-- Note: Index exists in docs but not yet implemented in schema
-- CREATE INDEX idx_categories_server ON categories(server_id);
```

### channels

```sql
CREATE TABLE channels (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  name        VARCHAR(100) NOT NULL,
  type        VARCHAR(20) NOT NULL DEFAULT 'text',  -- 'text' | 'voice'
  topic       TEXT,
  position    INTEGER DEFAULT 0,
  created_at  TIMESTAMP DEFAULT NOW()
);

-- Note: Indexes exist in docs but not yet implemented in schema
-- CREATE INDEX idx_channels_server ON channels(server_id);
-- CREATE INDEX idx_channels_category ON channels(category_id);
```

### messages (🚧 Planned - F004)

```sql
CREATE TABLE messages (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id    UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_id     UUID NOT NULL REFERENCES users(id),
  content       TEXT NOT NULL,
  thread_id     UUID,                              -- F011: Thread reply parent
  link_previews JSONB,                             -- F015: OpenGraph preview metadata
  components    JSONB,                             -- F044: GenUI interactive UI blocks (buttons, selects, tables, modals)
  mentions_user_ids JSONB NOT NULL DEFAULT '[]',   -- F036: Array of mentioned user IDs
  mentions_everyone BOOLEAN NOT NULL DEFAULT FALSE, -- F036: Whether @everyone was used
  pinned_at     TIMESTAMP,                         -- F016: null = not pinned
  pinned_by     UUID REFERENCES users(id) ON DELETE SET NULL,  -- F016: who pinned
  edited_at     TIMESTAMP,
  deleted_at    TIMESTAMP,                         -- Soft delete
  created_at    TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_messages_channel ON messages(channel_id);
CREATE INDEX idx_messages_channel_created ON messages(channel_id, created_at DESC);
CREATE INDEX idx_messages_author ON messages(author_id);
CREATE INDEX idx_messages_thread ON messages(thread_id);                              -- F011
CREATE INDEX idx_messages_channel_pinned ON messages(channel_id, pinned_at) WHERE pinned_at IS NOT NULL;  -- F016
CREATE INDEX idx_messages_mentions ON messages USING gin(mentions_user_ids);          -- F036
CREATE INDEX idx_messages_mentions_everyone ON messages(channel_id, mentions_everyone) WHERE mentions_everyone = true;  -- F036

-- Agent thread queries (F043)
CREATE INDEX idx_messages_author_thread ON messages(author_id, thread_id) WHERE thread_id IS NOT NULL;

-- Full-text search
CREATE INDEX idx_messages_content_search ON messages USING gin(to_tsvector('english', content));
```

### threads (F011, F043)

```sql
CREATE TABLE threads (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id           UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  parent_message_id    UUID NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  name                 VARCHAR(100),
  creator_id           UUID NOT NULL REFERENCES users(id),
  reply_count          INTEGER NOT NULL DEFAULT 0,
  last_reply_at        TIMESTAMP,
  last_reply_author_id UUID REFERENCES users(id),
  archived_at          TIMESTAMP,
  created_at           TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_threads_channel ON threads(channel_id);
CREATE UNIQUE INDEX idx_threads_parent_message ON threads(parent_message_id);
CREATE INDEX idx_threads_last_reply ON threads(last_reply_at);
CREATE INDEX idx_threads_creator ON threads(creator_id);                         -- F043
CREATE INDEX idx_threads_channel_activity ON threads(channel_id, last_reply_at DESC, id DESC);  -- F043
CREATE INDEX idx_threads_updated ON threads(updated_at DESC);                    -- F043
```

### message_reactions (F012)

```sql
CREATE TABLE message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      VARCHAR(32) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL,
  UNIQUE (message_id, user_id)  -- One reaction per user per message
);

CREATE INDEX idx_reactions_message ON message_reactions(message_id);
CREATE INDEX idx_reactions_message_emoji ON message_reactions(message_id, emoji);
```

### channel_read_state (F035)

Tracks per-user read position in channels for the unread messages separator.

```sql
CREATE TABLE channel_read_state (
  channel_id           UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at         TIMESTAMP NOT NULL DEFAULT NOW(),
  last_read_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE INDEX idx_channel_read_state_user ON channel_read_state(user_id);
CREATE INDEX idx_channel_read_state_channel ON channel_read_state(channel_id);
```

## Direct Message Tables (F013)

### dm_conversations

```sql
CREATE TABLE dm_conversations (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_group             BOOLEAN NOT NULL DEFAULT false,
  name                 VARCHAR(100),           -- Only for group DMs
  icon_url             TEXT,                   -- Only for group DMs
  creator_id           UUID NOT NULL REFERENCES users(id),
  last_message_at      TIMESTAMP,
  last_message_preview VARCHAR(100),
  created_at           TIMESTAMP DEFAULT NOW(),
  updated_at           TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_dm_conversations_last_message ON dm_conversations(last_message_at DESC);
```

### dm_participants

```sql
CREATE TABLE dm_participants (
  conversation_id UUID NOT NULL REFERENCES dm_conversations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at       TIMESTAMP DEFAULT NOW(),
  last_read_at    TIMESTAMP,      -- For unread indicators
  muted_until     TIMESTAMP,      -- Optional mute
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX idx_dm_participants_user ON dm_participants(user_id);
```

### dm_messages

```sql
CREATE TABLE dm_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES dm_conversations(id) ON DELETE CASCADE,
  author_id       UUID NOT NULL REFERENCES users(id),
  content         TEXT NOT NULL,
  edited_at       TIMESTAMP,
  deleted_at      TIMESTAMP,      -- Soft delete
  link_previews   JSONB,          -- F015: OpenGraph preview metadata
  created_at      TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_dm_messages_conversation ON dm_messages(conversation_id);
CREATE INDEX idx_dm_messages_conversation_created ON dm_messages(conversation_id, created_at DESC);
```

### dm_message_reactions

```sql
CREATE TABLE dm_message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES dm_messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      VARCHAR(32) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(message_id, user_id)  -- One reaction per user per message
);

CREATE INDEX idx_dm_reactions_message ON dm_message_reactions(message_id);
CREATE INDEX idx_dm_reactions_message_emoji ON dm_message_reactions(message_id, emoji);
```

### audit_logs (F017)

```sql
CREATE TABLE audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  actor_id    UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
  action_type VARCHAR(50) NOT NULL,
  target_type VARCHAR(30),
  target_id   UUID,
  changes     JSONB,           -- { before?: {...}, after?: {...} }
  reason      TEXT,            -- Optional reason for action
  metadata    JSONB,           -- Additional context
  created_at  TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_audit_logs_server_created ON audit_logs(server_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_id);
CREATE INDEX idx_audit_logs_action ON audit_logs(server_id, action_type);
```

## Plugin System Tables (F021a)

### plugins

```sql
CREATE TABLE plugins (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           VARCHAR(64) NOT NULL UNIQUE,
  description    TEXT NOT NULL,
  version        VARCHAR(32) NOT NULL,
  author         VARCHAR(64) NOT NULL,
  icon_url       TEXT,
  permissions    JSONB NOT NULL,           -- Array of permission keys
  entry_point    TEXT NOT NULL UNIQUE,     -- Plugin code URL
  category       VARCHAR(32) NOT NULL,     -- 'moderation' | 'fun' | 'utilities' | 'integrations' | 'productivity'
  download_count INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMP DEFAULT NOW() NOT NULL,
  updated_at     TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_plugins_name ON plugins(name);
CREATE INDEX idx_plugins_category ON plugins(category);
CREATE INDEX idx_plugins_download_count ON plugins(download_count DESC);
```

### installed_plugins

```sql
CREATE TABLE installed_plugins (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plugin_id    UUID NOT NULL REFERENCES plugins(id) ON DELETE CASCADE,
  server_id    UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  enabled      BOOLEAN NOT NULL DEFAULT true,
  config       JSONB DEFAULT '{}',          -- Plugin-specific configuration
  installed_by UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
  installed_at TIMESTAMP DEFAULT NOW() NOT NULL,
  updated_at   TIMESTAMP DEFAULT NOW() NOT NULL,
  UNIQUE(plugin_id, server_id)              -- One install per plugin per server
);

CREATE INDEX idx_installed_plugins_server ON installed_plugins(server_id);
CREATE INDEX idx_installed_plugins_plugin ON installed_plugins(plugin_id);
CREATE INDEX idx_installed_plugins_enabled ON installed_plugins(server_id, enabled);
```

### plugin_storage

```sql
CREATE TABLE plugin_storage (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  installed_plugin_id UUID NOT NULL REFERENCES installed_plugins(id) ON DELETE CASCADE,
  key                 VARCHAR(255) NOT NULL,
  value               JSONB NOT NULL,
  created_at          TIMESTAMP DEFAULT NOW() NOT NULL,
  updated_at          TIMESTAMP DEFAULT NOW() NOT NULL,
  UNIQUE(installed_plugin_id, key)          -- One value per key per installation
);

CREATE INDEX idx_plugin_storage_installed ON plugin_storage(installed_plugin_id);
```

### plugin_commands

```sql
CREATE TABLE plugin_commands (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  installed_plugin_id UUID NOT NULL REFERENCES installed_plugins(id) ON DELETE CASCADE,
  server_id           UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name                VARCHAR(32) NOT NULL,
  description         VARCHAR(100) NOT NULL DEFAULT '',
  options             JSONB NOT NULL DEFAULT '[]',
  created_at          TIMESTAMP DEFAULT NOW() NOT NULL,
  updated_at          TIMESTAMP DEFAULT NOW() NOT NULL,
  UNIQUE(installed_plugin_id, name)          -- One command name per installation
);

CREATE INDEX idx_plugin_commands_server ON plugin_commands(server_id);
CREATE INDEX idx_plugin_commands_installed ON plugin_commands(installed_plugin_id);
```

## Global Admin System Tables (F020)

### global_admins

```sql
CREATE TABLE global_admins (
  user_id   UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMP DEFAULT NOW() NOT NULL,
  revoked_at TIMESTAMP,                     -- Soft delete: null = still admin
  reason     TEXT,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_global_admins_revoked ON global_admins(revoked_at) WHERE revoked_at IS NULL;
```

### user_suspensions

```sql
CREATE TABLE user_suspensions (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  suspended_by UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
  reason    TEXT NOT NULL,
  expires_at TIMESTAMP,                    -- null = permanent suspension
  lifted_at TIMESTAMP,                     -- null = still suspended
  lifted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_suspensions_user ON user_suspensions(user_id);
CREATE INDEX idx_suspensions_expires ON user_suspensions(expires_at) WHERE lifted_at IS NULL;
```

### global_activity_logs

```sql
CREATE TABLE global_activity_logs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id   UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
  action_type VARCHAR(50) NOT NULL,  -- USER_SUSPENDED, ADMIN_GRANTED, USER_CREATED, etc.
  target_type VARCHAR(30),           -- 'user', 'server', 'system'
  target_id  UUID,
  changes    JSONB,                  -- What changed: { before: {...}, after: {...} }
  metadata   JSONB,                  -- Additional context: { reason, etc. }
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_activity_logs_actor_created ON global_activity_logs(actor_id, created_at DESC);
CREATE INDEX idx_activity_logs_target ON global_activity_logs(target_type, target_id, created_at DESC);
CREATE INDEX idx_activity_logs_created ON global_activity_logs(created_at DESC);
```

### user_login_history

```sql
CREATE TABLE user_login_history (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address    INET,
  user_agent    TEXT,
  success       BOOLEAN NOT NULL,
  failure_reason VARCHAR(50),         -- INVALID_PASSWORD, ACCOUNT_SUSPENDED, etc.
  created_at    TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_login_history_user_created ON user_login_history(user_id, created_at DESC);
CREATE INDEX idx_login_history_success ON user_login_history(user_id, success, created_at DESC);
```

### files table extension (F013)

```sql
-- Added nullable columns for DM support
ALTER TABLE files ADD COLUMN dm_conversation_id UUID REFERENCES dm_conversations(id) ON DELETE SET NULL;
ALTER TABLE files ADD COLUMN dm_message_id UUID REFERENCES dm_messages(id) ON DELETE SET NULL;

CREATE INDEX idx_files_dm_conversation ON files(dm_conversation_id);
CREATE INDEX idx_files_dm_message ON files(dm_message_id);
```

## Soundboard Tables (F027)

### server_sounds

```sql
CREATE TABLE server_sounds (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id    UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name         VARCHAR(100) NOT NULL,
  filename     VARCHAR(255) NOT NULL,
  s3_key       VARCHAR(512) NOT NULL,
  duration     INTEGER NOT NULL,              -- Duration in milliseconds
  size         INTEGER NOT NULL,              -- File size in bytes
  content_type VARCHAR(100) NOT NULL,         -- MIME type
  uploader_id  UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
  volume       INTEGER DEFAULT 100 NOT NULL,  -- Default volume 0-100
  play_count   INTEGER DEFAULT 0 NOT NULL,
  created_at   TIMESTAMP DEFAULT NOW() NOT NULL,
  updated_at   TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_server_sounds_server ON server_sounds(server_id);
CREATE INDEX idx_server_sounds_uploader ON server_sounds(uploader_id);
CREATE INDEX idx_server_sounds_server_name ON server_sounds(server_id, name);
```

### user_sound_favorites

```sql
CREATE TABLE user_sound_favorites (
  sound_id   UUID NOT NULL REFERENCES server_sounds(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL,
  PRIMARY KEY (sound_id, user_id)
);

CREATE INDEX idx_sound_favorites_user_server ON user_sound_favorites(user_id, server_id);
```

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

**Note**: The `users` table also has an `is_bot` column (`BOOLEAN NOT NULL DEFAULT false`) added by migration `0017_add_bots.sql`.

### agent_memory (F038)

Persistent key-value storage per agent user (`users.isBot = true`). Any user with the `isBot` flag can use this — not just webhook bots in the `bots` table. Resolution: `userId` → check `users.isBot` → direct CRUD on `agent_memory`.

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

### Full-Text Search Index (F038)

GIN index on `messages.content` for performant full-text search. Without this, `to_tsvector`/`plainto_tsquery` queries do sequential scans.

```sql
CREATE INDEX idx_messages_content_fts
  ON messages USING gin(to_tsvector('english', content));
```

---

## Native Agent Integration Tables (F045)

### api_tokens (F045)

Hashed API tokens for headless agent authentication. Tokens use `cmc_` prefix with 48 random bytes, stored as SHA-256 hash. Lookup by prefix (first 8 chars), verify by full hash comparison. See [ADR-011](../adr/011-api-token-auth-design.md).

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

### activity_events (F045)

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

### artifacts (F045)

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

---

## Game System Tables (F029)

### game_maps

Stores preset and custom game map layouts for multiplayer games.

```sql
CREATE TABLE game_maps (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            VARCHAR(64) NOT NULL,
  game_type       VARCHAR(32) NOT NULL DEFAULT 'bomberman',
  width           INTEGER NOT NULL,
  height          INTEGER NOT NULL,
  cells           JSONB NOT NULL,           -- 2D array of cell types (0=empty, 1=wall, 2=destructible, 3=spawn)
  spawn_points    JSONB NOT NULL,           -- Array of {x, y} spawn positions
  is_default      BOOLEAN NOT NULL DEFAULT false,
  is_public       BOOLEAN NOT NULL DEFAULT true,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  server_id       UUID REFERENCES servers(id) ON DELETE CASCADE,  -- null = global/default map
  play_count      INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMP NOT NULL DEFAULT now(),
  updated_at      TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_game_maps_type ON game_maps(game_type, is_public);
CREATE INDEX idx_game_maps_server ON game_maps(server_id);
CREATE INDEX idx_game_maps_default ON game_maps(is_default, game_type);
```

**Relationships**:

- `created_by` → `users.id` (optional)
- `server_id` → `servers.id` (optional, null for default maps)

**Notes**:

- Default maps (is_default=true) are pre-seeded during migration
- Server-specific custom maps have server_id set
- cells JSONB stores 2D grid: `[[0,1,2,...], [0,1,2,...], ...]`
- spawn_points JSONB stores array: `[{x:1,y:1}, {x:13,y:1}, ...]`

### game_sessions

Historical record of completed multiplayer games.

```sql
CREATE TABLE game_sessions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id     UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  server_id      UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  game_type      VARCHAR(32) NOT NULL DEFAULT 'bomberman',
  map_id         UUID REFERENCES game_maps(id) ON DELETE SET NULL,
  host_id        UUID NOT NULL REFERENCES users(id),
  winner_id      UUID REFERENCES users(id),
  status         VARCHAR(20) NOT NULL DEFAULT 'completed',
  settings       JSONB NOT NULL,
  player_count   INTEGER NOT NULL DEFAULT 0,
  duration_ms    INTEGER,
  started_at     TIMESTAMP,
  ended_at       TIMESTAMP,
  created_at     TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_game_sessions_server ON game_sessions(server_id, created_at DESC);
CREATE INDEX idx_game_sessions_channel ON game_sessions(channel_id, created_at DESC);
CREATE INDEX idx_game_sessions_host ON game_sessions(host_id);
```

**Relationships**:

- `channel_id` → `channels.id` (game started in this channel)
- `server_id` → `servers.id`
- `map_id` → `game_maps.id` (optional, if map deleted)
- `host_id` → `users.id` (player who created the game)
- `winner_id` → `users.id` (optional, null for draws)

**Notes**:

- Created after game ends for historical tracking
- settings JSONB stores: `{initialBombs, initialRange, timeLimit, suddenDeath, maxPlayers}`
- duration_ms calculated from started_at to ended_at

### game_session_players

Per-match player statistics for each game session.

```sql
CREATE TABLE game_session_players (
  session_id          UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  placement           INTEGER,              -- Final placement (1st, 2nd, etc.)
  kills               INTEGER NOT NULL DEFAULT 0,
  deaths              INTEGER NOT NULL DEFAULT 0,
  bombs_placed        INTEGER NOT NULL DEFAULT 0,
  powerups_collected  INTEGER NOT NULL DEFAULT 0,
  blocks_destroyed    INTEGER NOT NULL DEFAULT 0,
  survival_time_ms    INTEGER,
  PRIMARY KEY (session_id, user_id)
);

CREATE INDEX idx_game_session_players_user ON game_session_players(user_id);
```

**Relationships**:

- `session_id` → `game_sessions.id`
- `user_id` → `users.id`

**Notes**:

- One record per player per game
- placement: 1 = winner, 2 = second place, etc.
- Used to aggregate stats into game_player_stats

### game_player_stats

Aggregated leaderboard data per server, updated after each game.

```sql
CREATE TABLE game_player_stats (
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id        UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  game_type        VARCHAR(32) NOT NULL DEFAULT 'bomberman',
  games_played     INTEGER NOT NULL DEFAULT 0,
  wins             INTEGER NOT NULL DEFAULT 0,
  total_kills      INTEGER NOT NULL DEFAULT 0,
  total_deaths     INTEGER NOT NULL DEFAULT 0,
  total_bombs      INTEGER NOT NULL DEFAULT 0,
  total_powerups   INTEGER NOT NULL DEFAULT 0,
  win_streak       INTEGER NOT NULL DEFAULT 0,
  best_win_streak  INTEGER NOT NULL DEFAULT 0,
  updated_at       TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, server_id, game_type)
);

CREATE INDEX idx_game_player_stats_server_wins ON game_player_stats(server_id, wins DESC);
CREATE INDEX idx_game_player_stats_server_games ON game_player_stats(server_id, games_played DESC);
```

**Relationships**:

- `user_id` → `users.id`
- `server_id` → `servers.id`

**Notes**:

- One record per player per server per game type
- Updated after each game ends
- win_streak resets on loss, best_win_streak tracks all-time record
- Supports multiple game types (currently only 'bomberman')

## Redis Data Structures

### Presence (user online status)

```
Key: presence:{userId}
Type: HASH
Fields:
  - status: 'online' | 'idle' | 'dnd' | 'offline'
  - customStatus: string
  - lastSeen: timestamp
TTL: 5 minutes (refreshed on activity)
```

### Voice State

```
Key: voice:{channelId}:participants
Type: HASH
Field: {userId}
Value: JSON { muted, deafened, streaming, joinedAt }
TTL: 1 hour (refreshed on every write; safety net for failed cleanup)
```

### Typing Indicators

```
Key: typing:{channelId}
Type: SORTED SET
Score: timestamp
Member: userId
TTL: Entries older than 10s removed
```

### Rate Limiting

```
Key: ratelimit:{userId}:{action}
Type: STRING (counter)
TTL: window duration (e.g., 60s)
```

### Session Tokens

```
Key: session:{refreshToken}
Type: HASH
Fields:
  - userId: string
  - deviceId: string
  - createdAt: timestamp
TTL: 7 days
```

## Permission Bits

```typescript
// Stored as BIGINT in roles.permissions

const Permissions = {
  // General
  VIEW_CHANNELS: 1n << 0n,
  MANAGE_CHANNELS: 1n << 1n,
  MANAGE_ROLES: 1n << 2n,
  MANAGE_SERVER: 1n << 3n,

  // Text
  SEND_MESSAGES: 1n << 4n,
  MANAGE_MESSAGES: 1n << 5n, // Delete others' messages
  EMBED_LINKS: 1n << 6n,
  ATTACH_FILES: 1n << 7n,
  MENTION_EVERYONE: 1n << 8n,

  // Voice
  CONNECT: 1n << 9n,
  SPEAK: 1n << 10n,
  MUTE_MEMBERS: 1n << 11n,
  DEAFEN_MEMBERS: 1n << 12n,
  MOVE_MEMBERS: 1n << 13n,

  // Admin
  ADMINISTRATOR: 1n << 14n, // Bypasses all checks
  BAN_MEMBERS: 1n << 15n,
  KICK_MEMBERS: 1n << 16n,

  // Reactions (F012)
  ADD_REACTIONS: 1n << 17n,

  // Audit (F017)
  VIEW_AUDIT_LOG: 1n << 18n,
} as const;

// Default @everyone role
const DEFAULT_PERMISSIONS =
  Permissions.VIEW_CHANNELS |
  Permissions.SEND_MESSAGES |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.EMBED_LINKS |
  Permissions.ATTACH_FILES |
  Permissions.ADD_REACTIONS;
```

## Indexes Summary

| Table           | Index                               | Purpose                         | Status                   |
| --------------- | ----------------------------------- | ------------------------------- | ------------------------ |
| users           | email, username, verification_token | Auth & verification lookup      | ✅                       |
| servers         | owner_id, deleted_at                | User's servers, cleanup jobs    | ✅                       |
| members         | server_id                           | Server member list              | ✅                       |
| invites         | code, server_id                     | Invite lookup                   | ✅                       |
| users           | user_type, owner_id                 | Agent type filtering, ownership | ✅ F045                  |
| categories      | server_id                           | Category listing                | 🚧 Not implemented       |
| channels        | server_id, category_id              | Channel listing                 | 🚧 Not implemented       |
| messages        | channel_id+created_at               | Message history                 | 🚧 Table not implemented |
| messages        | content (GIN)                       | Full-text search                | 🚧 Table not implemented |
| api_tokens      | token_prefix (partial)              | Token lookup (active only)      | ✅ F045                  |
| api_tokens      | user_id                             | List user's tokens              | ✅ F045                  |
| activity_events | user_id+created_at                  | Per-agent activity feed         | ✅ F045                  |
| activity_events | server_id+created_at                | Server-wide activity feed       | ✅ F045                  |
| artifacts       | author_id+created_at                | Per-agent artifact listing      | ✅ F045                  |
| artifacts       | server_id+created_at                | Server artifact gallery         | ✅ F045                  |
| artifacts       | channel_id+created_at               | Channel-scoped artifact listing | ✅ F045                  |
