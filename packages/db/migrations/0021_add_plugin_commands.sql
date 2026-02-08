-- Plugin commands table - persists slash command metadata for durability
CREATE TABLE IF NOT EXISTS plugin_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  installed_plugin_id UUID NOT NULL REFERENCES installed_plugins(id) ON DELETE CASCADE,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name VARCHAR(32) NOT NULL,
  description VARCHAR(100) NOT NULL DEFAULT '',
  options JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Unique constraint: one command name per installed plugin
CREATE UNIQUE INDEX unique_plugin_command_name ON plugin_commands (installed_plugin_id, name);

-- Index for server-level queries (list all commands for a server)
CREATE INDEX idx_plugin_commands_server ON plugin_commands (server_id);

-- Index for plugin-level queries (list commands for an installed plugin)
CREATE INDEX idx_plugin_commands_installed ON plugin_commands (installed_plugin_id);
