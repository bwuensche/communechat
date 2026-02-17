# Plugin System Tables (F021a)

Tables for the plugin marketplace, per-server installations, key-value storage, and slash commands.

## plugins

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

## installed_plugins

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

## plugin_storage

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

## plugin_commands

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
