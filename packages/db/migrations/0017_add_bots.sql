-- F024a: Bot Framework (Webhook-Based)
-- Adds isBot flag to users and creates bots + bot_invocations tables

-- Add isBot column to users
ALTER TABLE "users" ADD COLUMN "is_bot" boolean NOT NULL DEFAULT false;

-- Bots table
CREATE TABLE IF NOT EXISTS "bots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "server_id" uuid NOT NULL REFERENCES "servers"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "owner_id" uuid NOT NULL REFERENCES "users"("id"),
  "name" varchar(64) NOT NULL,
  "avatar_url" text,
  "webhook_url" text NOT NULL,
  "webhook_secret" varchar(128) NOT NULL,
  "description" text,
  "enabled" boolean NOT NULL DEFAULT true,
  "config" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

-- Bots indexes
CREATE INDEX "idx_bots_server" ON "bots" ("server_id");
CREATE UNIQUE INDEX "idx_bots_server_name" ON "bots" ("server_id", "name");
CREATE INDEX "idx_bots_user" ON "bots" ("user_id");
CREATE INDEX "idx_bots_server_enabled" ON "bots" ("server_id", "enabled");

-- Bot invocations table
CREATE TABLE IF NOT EXISTS "bot_invocations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "bot_id" uuid NOT NULL REFERENCES "bots"("id") ON DELETE CASCADE,
  "channel_id" uuid NOT NULL REFERENCES "channels"("id") ON DELETE CASCADE,
  "trigger_message_id" uuid REFERENCES "messages"("id") ON DELETE SET NULL,
  "response_message_id" uuid REFERENCES "messages"("id") ON DELETE SET NULL,
  "trigger_type" varchar(32) NOT NULL,
  "webhook_status" integer,
  "webhook_duration_ms" integer,
  "error" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);

-- Bot invocations indexes
CREATE INDEX "idx_bot_invocations_bot_created" ON "bot_invocations" ("bot_id", "created_at");
