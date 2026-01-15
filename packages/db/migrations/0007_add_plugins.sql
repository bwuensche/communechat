-- Migration: Add Plugin System tables (F020a)
-- Created: 2026-01-15
--
-- Adds support for the Plugin System:
-- - plugins: marketplace catalog of available plugins
-- - installed_plugins: plugins installed per server
-- - plugin_storage: key-value storage per plugin installation

-- =============================================================================
-- Create plugins table (marketplace catalog)
-- =============================================================================
CREATE TABLE IF NOT EXISTS "plugins" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" varchar(64) NOT NULL UNIQUE,
  "description" text NOT NULL,
  "version" varchar(32) NOT NULL,
  "author" varchar(64) NOT NULL,
  "icon_url" text,
  "permissions" jsonb NOT NULL,
  "entry_point" text NOT NULL UNIQUE,
  "category" varchar(32) NOT NULL,
  "download_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- Index for name search/autocomplete
CREATE INDEX IF NOT EXISTS "idx_plugins_name" ON "plugins" ("name");

-- Index for filtering by category in marketplace
CREATE INDEX IF NOT EXISTS "idx_plugins_category" ON "plugins" ("category");

-- Index for sorting by popularity (most downloaded)
CREATE INDEX IF NOT EXISTS "idx_plugins_download_count" ON "plugins" ("download_count" DESC);

-- =============================================================================
-- Create installed_plugins table (per-server installations)
-- =============================================================================
CREATE TABLE IF NOT EXISTS "installed_plugins" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "plugin_id" uuid NOT NULL REFERENCES "plugins"("id") ON DELETE CASCADE,
  "server_id" uuid NOT NULL REFERENCES "servers"("id") ON DELETE CASCADE,
  "enabled" boolean NOT NULL DEFAULT true,
  "config" jsonb DEFAULT '{}',
  "installed_by" uuid NOT NULL REFERENCES "users"("id") ON DELETE SET NULL,
  "installed_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- Unique constraint: one installation per plugin per server
CREATE UNIQUE INDEX IF NOT EXISTS "unique_plugin_server" ON "installed_plugins" ("plugin_id", "server_id");

-- Index for listing installed plugins per server
CREATE INDEX IF NOT EXISTS "idx_installed_plugins_server" ON "installed_plugins" ("server_id");

-- Index for reverse lookup (which servers have this plugin installed)
CREATE INDEX IF NOT EXISTS "idx_installed_plugins_plugin" ON "installed_plugins" ("plugin_id");

-- Index for listing enabled plugins per server (for loading active plugins)
CREATE INDEX IF NOT EXISTS "idx_installed_plugins_enabled" ON "installed_plugins" ("server_id", "enabled");

-- =============================================================================
-- Create plugin_storage table (key-value per installation)
-- =============================================================================
CREATE TABLE IF NOT EXISTS "plugin_storage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "installed_plugin_id" uuid NOT NULL REFERENCES "installed_plugins"("id") ON DELETE CASCADE,
  "key" varchar(255) NOT NULL,
  "value" jsonb NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- Unique constraint: one value per key per installation
CREATE UNIQUE INDEX IF NOT EXISTS "unique_installed_plugin_key" ON "plugin_storage" ("installed_plugin_id", "key");

-- Index for listing all storage entries for a plugin installation
CREATE INDEX IF NOT EXISTS "idx_plugin_storage_installed" ON "plugin_storage" ("installed_plugin_id");
