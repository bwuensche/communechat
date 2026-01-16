-- F027: Soundboard feature tables
-- Adds server_sounds and user_sound_favorites tables

-- Server sounds table - audio clips uploaded to server soundboards
CREATE TABLE IF NOT EXISTS "server_sounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"server_id" uuid NOT NULL,
	"name" varchar(64) NOT NULL,
	"filename" varchar(255) NOT NULL,
	"s3_key" varchar(255) NOT NULL,
	"duration" integer NOT NULL,
	"size" integer NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"uploader_id" uuid NOT NULL,
	"volume" integer DEFAULT 70 NOT NULL,
	"play_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- User sound favorites table - tracks user's favorite sounds per server
CREATE TABLE IF NOT EXISTS "user_sound_favorites" (
	"sound_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"server_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_sound_favorites_sound_id_user_id_pk" PRIMARY KEY("sound_id","user_id")
);
--> statement-breakpoint

-- Add foreign key constraints
ALTER TABLE "server_sounds" ADD CONSTRAINT "server_sounds_server_id_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "server_sounds" ADD CONSTRAINT "server_sounds_uploader_id_users_id_fk" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user_sound_favorites" ADD CONSTRAINT "user_sound_favorites_sound_id_server_sounds_id_fk" FOREIGN KEY ("sound_id") REFERENCES "server_sounds"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user_sound_favorites" ADD CONSTRAINT "user_sound_favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user_sound_favorites" ADD CONSTRAINT "user_sound_favorites_server_id_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

-- Create indexes
CREATE INDEX IF NOT EXISTS "idx_server_sounds_server" ON "server_sounds" ("server_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_server_sounds_server_name" ON "server_sounds" ("server_id","name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_server_sounds_uploader" ON "server_sounds" ("uploader_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_user_sound_favorites_user_server" ON "user_sound_favorites" ("user_id","server_id");
