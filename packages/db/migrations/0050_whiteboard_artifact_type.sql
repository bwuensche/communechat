-- F066: Whiteboard artifact type (realtime CRDT-backed).
-- Adds 'whiteboard' to the artifact type CHECK constraint. New whiteboard rows
-- will default collaboration_mode='realtime' at the application layer (F063
-- introduced the column with default 'solo'); the schema-level default is
-- unchanged so existing/non-whiteboard artifacts keep behaving the same.
--
-- No data migration: there are no existing whiteboard rows. Constraint replace
-- is online-safe — the new constraint is a strict superset of the old one.

ALTER TABLE artifacts DROP CONSTRAINT chk_artifact_type;
ALTER TABLE artifacts ADD CONSTRAINT chk_artifact_type
  CHECK (type IN ('html', 'markdown', 'json', 'image', 'text', 'whiteboard'));
