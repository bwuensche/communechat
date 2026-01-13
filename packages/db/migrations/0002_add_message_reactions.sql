-- Migration: Add message_reactions table (F012)
-- Created: 2026-01-13
--
-- Adds support for emoji reactions on messages.
-- Users can react to messages with emoji, one reaction per emoji per user per message.

-- Create message_reactions table
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "message_reactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"emoji" varchar(32) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_reactions_message" ON "message_reactions" ("message_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_reactions_message_emoji" ON "message_reactions" ("message_id", "emoji");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unique_user_message_emoji" ON "message_reactions" ("message_id", "user_id", "emoji");
