# Core Tables

Entity definitions and relationships for Commune.

## Entity Relationship Diagram

```
┌─────────────┐       ┌─────────────┐       ┌─────────────┐
│    Actor    │───────│   Member    │───────│   Server    │
│             │  1:N  │ (join table)│  N:1  │             │
│ - id        │       │ - joinedAt  │       │ - id        │
│ - username  │       │ - nickname  │       │ - name      │
│ - actorType │       │             │       │ - ownerId   │
│ - avatar    │       └──────┬──────┘       └──────┬──────┘
│             │              │                     │
└──────┬──────┘              │ N:M                 │ 1:N
       │
       │ 1:0..1 (per actor_type)
       ├───────────────────┐
       ▼                   ▼
┌─────────────┐     ┌─────────────┐
│  UserCreds  │     │   Agent     │
│ (human only)│     │ (agent only)│
│ - email     │     │ - ownerId   │
│ - password  │     │ - agentMeta │
│ - suspended │     └─────────────┘
└─────────────┘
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

## actors (formerly `users`)

Shared identity table for all actor types (human, agent). Renamed from `users` in F048.
All 34 FK references throughout the schema point to `actors.id`.

```sql
CREATE TABLE actors (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username             VARCHAR(32) UNIQUE NOT NULL,
  display_name         VARCHAR(64),
  avatar_url           TEXT,
  status               VARCHAR(20) DEFAULT 'offline',
  custom_status        VARCHAR(128),
  show_activity_status VARCHAR(10) NOT NULL DEFAULT 'everyone',
  actor_type           VARCHAR(10) NOT NULL DEFAULT 'human',
  created_at           TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_actor_type CHECK (actor_type IN ('human', 'agent'))
);

CREATE INDEX idx_users_username ON actors(username);
CREATE INDEX idx_users_user_type ON actors(actor_type);
```

## user_credentials

Auth-specific data for human users only. One row per human actor. Created in F048.

```sql
CREATE TABLE user_credentials (
  actor_id                UUID PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
  email                   VARCHAR(255) NOT NULL UNIQUE,
  password_hash           VARCHAR(255) NOT NULL,
  email_verified          BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified_manually BOOLEAN DEFAULT FALSE,
  verification_token      VARCHAR(64),
  suspended_at            TIMESTAMP,
  suspended_until         TIMESTAMP,
  password_reset_required BOOLEAN NOT NULL DEFAULT FALSE,
  created_at              TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_user_credentials_email ON user_credentials(email);
CREATE INDEX idx_user_credentials_verification_token ON user_credentials(verification_token)
  WHERE verification_token IS NOT NULL;
CREATE INDEX idx_user_credentials_suspended ON user_credentials(suspended_at)
  WHERE suspended_at IS NOT NULL;
```

## agents

Agent-specific data. One row per agent actor. Created in F048.

```sql
CREATE TABLE agents (
  actor_id    UUID PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
  owner_id    UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  agent_meta  JSONB,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_agents_owner ON agents(owner_id);
```

**F048 design**: The original `users` table was split into three tables:

- `actors` — shared identity (username, display name, avatar, status) for all actor types
- `user_credentials` — email, password, suspension, verification for humans only
- `agents` — owner_id (NOT NULL), agent_meta for agents only

This eliminates sentinel values (fake emails, `AGENT_NO_LOGIN` passwords) and isolates credentials from agent metadata.

## servers

```sql
CREATE TABLE servers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(100) NOT NULL,
  icon_url    TEXT,
  icon_key    TEXT,                                     -- S3 key for server icon (SeaweedFS)
  owner_id    UUID NOT NULL REFERENCES actors(id),
  description TEXT,
  agents_enabled      BOOLEAN DEFAULT FALSE,       -- F045: Server-level toggle for agents
  max_agents_per_user INTEGER DEFAULT 3,           -- F045: Per-user cap on agents in this server
  settings    JSONB,                                     -- F053: ServerSettings JSON (limits, toggles)
  deleted_at  TIMESTAMP,  -- Soft delete support
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_servers_owner ON servers(owner_id);
CREATE INDEX idx_servers_deleted ON servers(deleted_at);
```

**F053 additions**: The `servers` table gains a `settings` JSONB column storing `ServerSettings` (max screen share quality, file upload size limit, feature toggles). Defaults are applied at read time — a `NULL` or missing key uses `DEFAULT_SERVER_SETTINGS`.

**F045 additions**: The `servers` table gains two columns for agent governance:

- `agents_enabled` — `BOOLEAN DEFAULT FALSE`. Server-level toggle for allowing agents.
- `max_agents_per_user` — `INTEGER DEFAULT 3`. Per-user cap on how many agents can be created in this server.

## platform_settings (F053)

Single-row configuration table for platform-wide defaults set by global admins.

```sql
CREATE TABLE platform_settings (
  key        VARCHAR(64) PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES actors(id)
);
```

Keyed by `'default'`. Stores `PlatformSettings` as JSONB (max screen share quality, max file upload size). Platform settings cap server settings — servers cannot exceed platform limits.

## members

```sql
CREATE TABLE members (
  user_id    UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  nickname   VARCHAR(64),
  joined_at  TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (user_id, server_id)
);

CREATE INDEX idx_members_server ON members(server_id);
```

## roles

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

## member_roles

```sql
CREATE TABLE member_roles (
  user_id   UUID NOT NULL,
  server_id UUID NOT NULL,
  role_id   UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, server_id, role_id),
  FOREIGN KEY (user_id, server_id) REFERENCES members(user_id, server_id) ON DELETE CASCADE
);
```

## channel_permission_overrides (F005)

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

## invites

```sql
CREATE TABLE invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  code       VARCHAR(10) UNIQUE NOT NULL,
  created_by UUID NOT NULL REFERENCES actors(id),
  max_uses   INTEGER,
  uses       INTEGER DEFAULT 0 NOT NULL,
  expires_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_invites_code ON invites(code);
CREATE INDEX idx_invites_server ON invites(server_id);
```

## categories

```sql
CREATE TABLE categories (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name      VARCHAR(100) NOT NULL,
  position  INTEGER DEFAULT 0
);

CREATE INDEX idx_categories_server ON categories(server_id);
```

## channels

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

CREATE INDEX idx_channels_server ON channels(server_id);
CREATE INDEX idx_channels_category ON channels(category_id);
```
