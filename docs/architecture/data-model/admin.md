# Admin Tables

Server audit logs (F017) and global admin system tables (F020).

## audit_logs (F017)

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
  actor_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action_type VARCHAR(50) NOT NULL,  -- USER_SUSPENDED, ADMIN_GRANTED, USER_CREATED, etc.
  target_type VARCHAR(30),           -- 'user', 'server', 'system'
  target_id  UUID,
  changes    JSONB,                  -- What changed: { before: {...}, after: {...} }
  metadata   JSONB,                  -- Additional context: { reason, etc. }
  ip_address VARCHAR(45),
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
  ip_address    VARCHAR(45),
  user_agent    TEXT,
  success       BOOLEAN NOT NULL,
  failure_reason VARCHAR(50),         -- INVALID_PASSWORD, ACCOUNT_SUSPENDED, etc.
  created_at    TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_login_history_user_created ON user_login_history(user_id, created_at DESC);
CREATE INDEX idx_login_history_success ON user_login_history(user_id, success, created_at DESC);
```
