-- =============================================================================
-- F029: Bomberman Game System
-- =============================================================================

-- Game maps table - stores preset and custom map layouts
CREATE TABLE IF NOT EXISTS "bomberman_maps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" varchar(64) NOT NULL,
  "game_type" varchar(32) NOT NULL DEFAULT 'bomberman',
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "cells" jsonb NOT NULL,           -- 2D array of cell types (0=empty, 1=indestructible, 2=destructible, 3=spawn)
  "spawn_points" jsonb NOT NULL,    -- Array of {x, y} spawn positions
  "is_default" boolean NOT NULL DEFAULT false,
  "is_public" boolean NOT NULL DEFAULT true,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "server_id" uuid REFERENCES "servers"("id") ON DELETE CASCADE,  -- null = global/default map
  "play_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_bomberman_maps_type" ON "bomberman_maps" ("game_type", "is_public");
CREATE INDEX IF NOT EXISTS "idx_bomberman_maps_server" ON "bomberman_maps" ("server_id");
CREATE INDEX IF NOT EXISTS "idx_bomberman_maps_default" ON "bomberman_maps" ("is_default", "game_type");

-- Game sessions table - historical record of completed games
CREATE TABLE IF NOT EXISTS "bomberman_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "channel_id" uuid NOT NULL REFERENCES "channels"("id") ON DELETE CASCADE,
  "server_id" uuid NOT NULL REFERENCES "servers"("id") ON DELETE CASCADE,
  "game_type" varchar(32) NOT NULL DEFAULT 'bomberman',
  "map_id" uuid REFERENCES "bomberman_maps"("id") ON DELETE SET NULL,
  "host_id" uuid NOT NULL REFERENCES "users"("id"),
  "winner_id" uuid REFERENCES "users"("id"),
  "status" varchar(20) NOT NULL DEFAULT 'completed',
  "settings" jsonb NOT NULL,
  "player_count" integer NOT NULL DEFAULT 0,
  "duration_ms" integer,
  "started_at" timestamp,
  "ended_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_bomberman_sessions_server" ON "bomberman_sessions" ("server_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_bomberman_sessions_channel" ON "bomberman_sessions" ("channel_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_bomberman_sessions_host" ON "bomberman_sessions" ("host_id");

-- Game session players table - per-match player statistics
CREATE TABLE IF NOT EXISTS "bomberman_session_players" (
  "session_id" uuid NOT NULL REFERENCES "bomberman_sessions"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "placement" integer,              -- Final placement (1st, 2nd, etc.)
  "kills" integer NOT NULL DEFAULT 0,
  "deaths" integer NOT NULL DEFAULT 0,
  "bombs_placed" integer NOT NULL DEFAULT 0,
  "powerups_collected" integer NOT NULL DEFAULT 0,
  "blocks_destroyed" integer NOT NULL DEFAULT 0,
  "survival_time_ms" integer,
  PRIMARY KEY ("session_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "idx_bomberman_session_players_user" ON "bomberman_session_players" ("user_id");

-- Player stats table - aggregated leaderboard data per server
CREATE TABLE IF NOT EXISTS "bomberman_player_stats" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "server_id" uuid NOT NULL REFERENCES "servers"("id") ON DELETE CASCADE,
  "game_type" varchar(32) NOT NULL DEFAULT 'bomberman',
  "games_played" integer NOT NULL DEFAULT 0,
  "wins" integer NOT NULL DEFAULT 0,
  "total_kills" integer NOT NULL DEFAULT 0,
  "total_deaths" integer NOT NULL DEFAULT 0,
  "total_bombs" integer NOT NULL DEFAULT 0,
  "total_powerups" integer NOT NULL DEFAULT 0,
  "win_streak" integer NOT NULL DEFAULT 0,
  "best_win_streak" integer NOT NULL DEFAULT 0,
  "updated_at" timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "server_id", "game_type")
);

CREATE INDEX IF NOT EXISTS "idx_bomberman_player_stats_server_wins" ON "bomberman_player_stats" ("server_id", "wins" DESC);
CREATE INDEX IF NOT EXISTS "idx_bomberman_player_stats_server_games" ON "bomberman_player_stats" ("server_id", "games_played" DESC);

-- =============================================================================
-- Default Bomberman Maps
-- =============================================================================

-- Classic 15x13 map with standard layout
INSERT INTO "bomberman_maps" ("name", "game_type", "width", "height", "cells", "spawn_points", "is_default", "is_public") VALUES
(
  'Classic',
  'bomberman',
  15,
  13,
  '[
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [1,3,0,2,2,2,2,2,2,2,2,2,0,3,1],
    [1,0,1,2,1,2,1,2,1,2,1,2,1,0,1],
    [1,2,2,2,2,2,2,2,2,2,2,2,2,2,1],
    [1,2,1,2,1,2,1,2,1,2,1,2,1,2,1],
    [1,2,2,2,2,2,2,2,2,2,2,2,2,2,1],
    [1,2,1,2,1,2,1,2,1,2,1,2,1,2,1],
    [1,2,2,2,2,2,2,2,2,2,2,2,2,2,1],
    [1,2,1,2,1,2,1,2,1,2,1,2,1,2,1],
    [1,2,2,2,2,2,2,2,2,2,2,2,2,2,1],
    [1,0,1,2,1,2,1,2,1,2,1,2,1,0,1],
    [1,3,0,2,2,2,2,2,2,2,2,2,0,3,1],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]
  ]',
  '[{"x":1,"y":1},{"x":13,"y":1},{"x":1,"y":11},{"x":13,"y":11},{"x":7,"y":1},{"x":7,"y":11},{"x":1,"y":6},{"x":13,"y":6}]',
  true,
  true
),
(
  'Maze',
  'bomberman',
  17,
  15,
  '[
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [1,3,0,0,2,1,2,2,2,2,2,1,2,0,0,3,1],
    [1,0,1,0,1,1,1,2,1,2,1,1,1,0,1,0,1],
    [1,0,0,2,2,2,2,2,2,2,2,2,2,2,0,0,1],
    [1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1],
    [1,1,1,2,2,2,2,2,2,2,2,2,2,2,1,1,1],
    [1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1],
    [1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,1],
    [1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1],
    [1,1,1,2,2,2,2,2,2,2,2,2,2,2,1,1,1],
    [1,2,1,2,1,2,1,2,1,2,1,2,1,2,1,2,1],
    [1,0,0,2,2,2,2,2,2,2,2,2,2,2,0,0,1],
    [1,0,1,0,1,1,1,2,1,2,1,1,1,0,1,0,1],
    [1,3,0,0,2,1,2,2,2,2,2,1,2,0,0,3,1],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]
  ]',
  '[{"x":1,"y":1},{"x":15,"y":1},{"x":1,"y":13},{"x":15,"y":13},{"x":8,"y":1},{"x":8,"y":13},{"x":1,"y":7},{"x":15,"y":7}]',
  true,
  true
),
(
  'Open Arena',
  'bomberman',
  13,
  11,
  '[
    [1,1,1,1,1,1,1,1,1,1,1,1,1],
    [1,3,0,0,0,0,0,0,0,0,0,3,1],
    [1,0,1,0,1,0,1,0,1,0,1,0,1],
    [1,0,0,2,0,2,0,2,0,2,0,0,1],
    [1,0,1,0,1,0,1,0,1,0,1,0,1],
    [1,0,0,2,0,2,0,2,0,2,0,0,1],
    [1,0,1,0,1,0,1,0,1,0,1,0,1],
    [1,0,0,2,0,2,0,2,0,2,0,0,1],
    [1,0,1,0,1,0,1,0,1,0,1,0,1],
    [1,3,0,0,0,0,0,0,0,0,0,3,1],
    [1,1,1,1,1,1,1,1,1,1,1,1,1]
  ]',
  '[{"x":1,"y":1},{"x":11,"y":1},{"x":1,"y":9},{"x":11,"y":9},{"x":6,"y":1},{"x":6,"y":9},{"x":1,"y":5},{"x":11,"y":5}]',
  true,
  true
),
(
  'Crossfire',
  'bomberman',
  15,
  15,
  '[
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    [1,3,0,2,2,2,2,0,2,2,2,2,0,3,1],
    [1,0,1,2,1,2,1,0,1,2,1,2,1,0,1],
    [1,2,2,2,2,2,2,0,2,2,2,2,2,2,1],
    [1,2,1,2,1,2,1,0,1,2,1,2,1,2,1],
    [1,2,2,2,2,2,2,0,2,2,2,2,2,2,1],
    [1,2,1,2,1,2,1,0,1,2,1,2,1,2,1],
    [1,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
    [1,2,1,2,1,2,1,0,1,2,1,2,1,2,1],
    [1,2,2,2,2,2,2,0,2,2,2,2,2,2,1],
    [1,2,1,2,1,2,1,0,1,2,1,2,1,2,1],
    [1,2,2,2,2,2,2,0,2,2,2,2,2,2,1],
    [1,0,1,2,1,2,1,0,1,2,1,2,1,0,1],
    [1,3,0,2,2,2,2,0,2,2,2,2,0,3,1],
    [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]
  ]',
  '[{"x":1,"y":1},{"x":13,"y":1},{"x":1,"y":13},{"x":13,"y":13},{"x":7,"y":1},{"x":7,"y":13},{"x":1,"y":7},{"x":13,"y":7}]',
  true,
  true
)
ON CONFLICT DO NOTHING;

-- =============================================================================
-- Bomberman Default Plugin
-- =============================================================================

-- Insert Bomberman as a default plugin
INSERT INTO "plugins" (
  "id",
  "name",
  "description",
  "version",
  "author",
  "icon_url",
  "permissions",
  "entry_point",
  "category"
) VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Bomberman',
  'Classic multiplayer Bomberman game for up to 8 players. Create games in any text channel with /bomberman!',
  '1.0.0',
  'Commune Team',
  '/images/plugins/bomberman-icon.png',
  '["readMessages", "sendMessages", "useStorage"]',
  '/plugins/bomberman/bundle.js',
  'fun'
) ON CONFLICT ("id") DO NOTHING;

-- Auto-install Bomberman on all existing servers (using server owner as installer)
INSERT INTO "installed_plugins" ("plugin_id", "server_id", "enabled", "config", "installed_by")
SELECT
  '00000000-0000-0000-0000-000000000001'::uuid,
  s.id,
  true,
  '{}',
  s.owner_id
FROM "servers" s
WHERE NOT EXISTS (
  SELECT 1 FROM "installed_plugins" ip
  WHERE ip.plugin_id = '00000000-0000-0000-0000-000000000001'::uuid
  AND ip.server_id = s.id
);
