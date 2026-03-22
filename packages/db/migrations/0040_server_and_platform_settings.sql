-- F053: Server & Platform Settings
-- Adds JSONB settings column to servers for per-server configuration
-- Creates platform_settings table for global admin configuration

-- Add extensible settings column to servers
ALTER TABLE servers ADD COLUMN settings JSONB NOT NULL DEFAULT '{}';

-- Single-row table for platform-wide settings
CREATE TABLE platform_settings (
  id VARCHAR(20) PRIMARY KEY DEFAULT 'global',
  settings JSONB NOT NULL DEFAULT '{}',
  updated_by UUID REFERENCES actors(id),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Insert the default row
INSERT INTO platform_settings (id, settings) VALUES ('global', '{}');
