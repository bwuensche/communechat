-- Migration: 0045_system_iac_actor
-- Creates the system IAC (Infrastructure-as-Code) actor used by admin API key
-- authentication. Without this row, any admin API key operation that writes to
-- tables with FK references to actors (e.g. platform_settings.updated_by,
-- global_activity_logs.actor_id) would fail with a foreign key violation.

INSERT INTO actors (id, username, display_name, actor_type)
VALUES (
  '00000000-0000-0000-0000-000000000000',
  'system_iac',
  'System (IaC)',
  'agent'
)
ON CONFLICT (id) DO NOTHING;
