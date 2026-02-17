# Game System Tables (F029)

Tables for the Bomberman multiplayer game: maps, sessions, per-match stats, and leaderboards.

## Soundboard Tables (F027)

### server_sounds

```sql
CREATE TABLE server_sounds (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id    UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name         VARCHAR(100) NOT NULL,
  filename     VARCHAR(255) NOT NULL,
  s3_key       VARCHAR(512) NOT NULL,
  duration     INTEGER NOT NULL,              -- Duration in milliseconds
  size         INTEGER NOT NULL,              -- File size in bytes
  content_type VARCHAR(100) NOT NULL,         -- MIME type
  uploader_id  UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
  volume       INTEGER DEFAULT 100 NOT NULL,  -- Default volume 0-100
  play_count   INTEGER DEFAULT 0 NOT NULL,
  created_at   TIMESTAMP DEFAULT NOW() NOT NULL,
  updated_at   TIMESTAMP DEFAULT NOW() NOT NULL
);

CREATE INDEX idx_server_sounds_server ON server_sounds(server_id);
CREATE INDEX idx_server_sounds_uploader ON server_sounds(uploader_id);
CREATE INDEX idx_server_sounds_server_name ON server_sounds(server_id, name);
```

### user_sound_favorites

```sql
CREATE TABLE user_sound_favorites (
  sound_id   UUID NOT NULL REFERENCES server_sounds(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL,
  PRIMARY KEY (sound_id, user_id)
);

CREATE INDEX idx_sound_favorites_user_server ON user_sound_favorites(user_id, server_id);
```

## Game Tables (F029)

### game_maps

Stores preset and custom game map layouts for multiplayer games.

```sql
CREATE TABLE game_maps (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            VARCHAR(64) NOT NULL,
  game_type       VARCHAR(32) NOT NULL DEFAULT 'bomberman',
  width           INTEGER NOT NULL,
  height          INTEGER NOT NULL,
  cells           JSONB NOT NULL,           -- 2D array of cell types (0=empty, 1=wall, 2=destructible, 3=spawn)
  spawn_points    JSONB NOT NULL,           -- Array of {x, y} spawn positions
  is_default      BOOLEAN NOT NULL DEFAULT false,
  is_public       BOOLEAN NOT NULL DEFAULT true,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  server_id       UUID REFERENCES servers(id) ON DELETE CASCADE,  -- null = global/default map
  play_count      INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMP NOT NULL DEFAULT now(),
  updated_at      TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_game_maps_type ON game_maps(game_type, is_public);
CREATE INDEX idx_game_maps_server ON game_maps(server_id);
CREATE INDEX idx_game_maps_default ON game_maps(is_default, game_type);
```

**Relationships**:

- `created_by` -> `users.id` (optional)
- `server_id` -> `servers.id` (optional, null for default maps)

**Notes**:

- Default maps (is_default=true) are pre-seeded during migration
- Server-specific custom maps have server_id set
- cells JSONB stores 2D grid: `[[0,1,2,...], [0,1,2,...], ...]`
- spawn_points JSONB stores array: `[{x:1,y:1}, {x:13,y:1}, ...]`

### game_sessions

Historical record of completed multiplayer games.

```sql
CREATE TABLE game_sessions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id     UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  server_id      UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  game_type      VARCHAR(32) NOT NULL DEFAULT 'bomberman',
  map_id         UUID REFERENCES game_maps(id) ON DELETE SET NULL,
  host_id        UUID NOT NULL REFERENCES users(id),
  winner_id      UUID REFERENCES users(id),
  status         VARCHAR(20) NOT NULL DEFAULT 'completed',
  settings       JSONB NOT NULL,
  player_count   INTEGER NOT NULL DEFAULT 0,
  duration_ms    INTEGER,
  started_at     TIMESTAMP,
  ended_at       TIMESTAMP,
  created_at     TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_game_sessions_server ON game_sessions(server_id, created_at DESC);
CREATE INDEX idx_game_sessions_channel ON game_sessions(channel_id, created_at DESC);
CREATE INDEX idx_game_sessions_host ON game_sessions(host_id);
```

**Relationships**:

- `channel_id` -> `channels.id` (game started in this channel)
- `server_id` -> `servers.id`
- `map_id` -> `game_maps.id` (optional, if map deleted)
- `host_id` -> `users.id` (player who created the game)
- `winner_id` -> `users.id` (optional, null for draws)

**Notes**:

- Created after game ends for historical tracking
- settings JSONB stores: `{initialBombs, initialRange, timeLimit, suddenDeath, maxPlayers}`
- duration_ms calculated from started_at to ended_at

### game_session_players

Per-match player statistics for each game session.

```sql
CREATE TABLE game_session_players (
  session_id          UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  placement           INTEGER,              -- Final placement (1st, 2nd, etc.)
  kills               INTEGER NOT NULL DEFAULT 0,
  deaths              INTEGER NOT NULL DEFAULT 0,
  bombs_placed        INTEGER NOT NULL DEFAULT 0,
  powerups_collected  INTEGER NOT NULL DEFAULT 0,
  blocks_destroyed    INTEGER NOT NULL DEFAULT 0,
  survival_time_ms    INTEGER,
  PRIMARY KEY (session_id, user_id)
);

CREATE INDEX idx_game_session_players_user ON game_session_players(user_id);
```

**Relationships**:

- `session_id` -> `game_sessions.id`
- `user_id` -> `users.id`

**Notes**:

- One record per player per game
- placement: 1 = winner, 2 = second place, etc.
- Used to aggregate stats into game_player_stats

### game_player_stats

Aggregated leaderboard data per server, updated after each game.

```sql
CREATE TABLE game_player_stats (
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id        UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  game_type        VARCHAR(32) NOT NULL DEFAULT 'bomberman',
  games_played     INTEGER NOT NULL DEFAULT 0,
  wins             INTEGER NOT NULL DEFAULT 0,
  total_kills      INTEGER NOT NULL DEFAULT 0,
  total_deaths     INTEGER NOT NULL DEFAULT 0,
  total_bombs      INTEGER NOT NULL DEFAULT 0,
  total_powerups   INTEGER NOT NULL DEFAULT 0,
  win_streak       INTEGER NOT NULL DEFAULT 0,
  best_win_streak  INTEGER NOT NULL DEFAULT 0,
  updated_at       TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, server_id, game_type)
);

CREATE INDEX idx_game_player_stats_server_wins ON game_player_stats(server_id, wins DESC);
CREATE INDEX idx_game_player_stats_server_games ON game_player_stats(server_id, games_played DESC);
```

**Relationships**:

- `user_id` -> `users.id`
- `server_id` -> `servers.id`

**Notes**:

- One record per player per server per game type
- Updated after each game ends
- win_streak resets on loss, best_win_streak tracks all-time record
- Supports multiple game types (currently only 'bomberman')
