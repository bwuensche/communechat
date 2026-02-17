-- F045a: Add agent settings to servers table
-- Simple master toggle + max agents per user for v1

ALTER TABLE servers ADD COLUMN agents_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE servers ADD COLUMN max_agents_per_user INTEGER NOT NULL DEFAULT 3;
