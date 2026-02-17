# Core Tables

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

## users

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

## servers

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

## members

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
  created_by UUID NOT NULL REFERENCES users(id),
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
