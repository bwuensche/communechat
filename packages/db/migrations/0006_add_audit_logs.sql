-- Migration: Add Audit Logs support (F017)
-- Tracks administrative actions for server moderation review

-- Create audit_logs table
CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "server_id" uuid NOT NULL REFERENCES "servers"("id") ON DELETE CASCADE,
  "actor_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE SET NULL,
  "action_type" varchar(50) NOT NULL,
  "target_type" varchar(30),
  "target_id" uuid,
  "changes" jsonb,
  "reason" text,
  "metadata" jsonb,
  "created_at" timestamp NOT NULL DEFAULT now()
);

-- Index for server-scoped queries (most common: "show me logs for this server")
CREATE INDEX "idx_audit_logs_server_created" ON "audit_logs" ("server_id", "created_at" DESC);

-- Index for actor filtering ("show me what this user did")
CREATE INDEX "idx_audit_logs_actor" ON "audit_logs" ("actor_id");

-- Index for action type filtering ("show me all role changes")
CREATE INDEX "idx_audit_logs_action" ON "audit_logs" ("server_id", "action_type");

-- Index for target filtering ("show me all actions on this role/channel/member")
CREATE INDEX "idx_audit_logs_target" ON "audit_logs" ("target_type", "target_id");
