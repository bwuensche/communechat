# Bomberman Service (services/bomberman) {#bomberman}

**Status**: Implemented (F029)
**Port**: 3005
**Runtime**: Bun
**Dependencies**: PostgreSQL (game maps, sessions, stats), Redis (pub/sub for real-time events), Gateway (WebSocket relay)

### Purpose

Real-time multiplayer Bomberman game for Commune with support for up to 8 concurrent players. Runs a dedicated 60 tick/second game loop to overcome plugin sandbox CPU limitations.

### Internal REST API

Called by Gateway WebSocket handlers. Not exposed publicly.

```typescript
// Base URL: http://localhost:3005

// Health check
GET    /health                                   → { status: 'ok', service: 'bomberman', activeGames: number }

// Game management (called by Gateway via WebSocket)
POST   /internal/create                          → { ok: boolean, game?: GameLobby, error?: string }
       // Body: { channelId, serverId, hostId, hostUsername, hostAvatarUrl, mapId?, settings? }
POST   /internal/join                            → { ok: boolean, player?: LobbyPlayer, error?: string }
       // Body: { gameId, playerId, username, avatarUrl }
POST   /internal/leave                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/ready                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, ready: boolean }
POST   /internal/start                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/input                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, type: 'move'|'stop_move'|'bomb', direction?, sequence }

// Game queries
GET    /internal/game/:id                        → { ok: boolean, lobby?: GameLobby, state?: GameState }
GET    /internal/channel/:channelId/games        → { ok: boolean, games: GameInfo[] }
GET    /internal/channel/:channelId/lobbies      → { ok: boolean, lobbies: GameLobby[] }
       // Returns lobby list for a channel
GET    /internal/player/:playerId/game           → { ok: boolean, game?: GameInfo }

// Public APIs (leaderboards, maps)
GET    /stats/:serverId                          → { ok: boolean, leaderboard: LeaderboardEntry[] }
       // Query: gameType?, limit?
GET    /stats/:serverId/:userId                  → { ok: boolean, stats: PlayerStats }
GET    /maps/:serverId                           → { ok: boolean, maps: MapInfo[] }
```

### Redis Pub/Sub Events (Published by Bomberman Service)

```typescript
// Channel: game:{serverId}:events
type GameEvent =
  | { type: "game:created"; game: GameLobby }
  | { type: "game:player_joined"; gameId: string; player: LobbyPlayer }
  | { type: "game:player_left"; gameId: string; playerId: string }
  | {
      type: "game:player_ready";
      gameId: string;
      playerId: string;
      ready: boolean;
    }
  | { type: "game:started"; gameId: string; state: GameState }
  | { type: "game:state"; gameId: string; tick: number; delta: GameStateDelta }
  | { type: "game:bomb_placed"; gameId: string; bomb: Bomb }
  | {
      type: "game:explosion";
      gameId: string;
      explosion: Explosion;
      destroyedBlocks: SpawnPoint[];
      killedPlayers: string[];
      spawnedPowerUps: PowerUp[];
    }
  | {
      type: "game:player_died";
      gameId: string;
      playerId: string;
      killedBy: string;
    }
  | {
      type: "game:powerup_collected";
      gameId: string;
      playerId: string;
      powerUp: PowerUp;
    }
  | {
      type: "game:ended";
      gameId: string;
      winnerId: string | null;
      stats: GameEndStats;
    };
```

### Architecture Notes

- **Game Loop**: Runs at 60 ticks/second, broadcasts state updates at 20/second for bandwidth efficiency
- **Client Prediction**: Frontend predicts movement locally, reconciles with server state using input sequences
- **Physics**: Grid-based collision detection with smooth fractional positioning for movement interpolation
- **Bomb System**: 180-tick (3 second) fuse, cross-pattern explosion with destructible block clearing
- **Power-up System**: 25% spawn chance on block destruction, collected on player collision

### Implementation Files

- `src/index.ts` - Hono server entry point
- `src/engine/game-loop.ts` - 60 tick/sec game loop, state broadcasting
- `src/engine/physics.ts` - Collision detection, movement validation
- `src/engine/bomb-system.ts` - Bomb placement, explosion logic
- `src/engine/powerup-system.ts` - Power-up spawning and collection
- `src/sessions/session-manager.ts` - Active game instance tracking
- `src/maps/map-loader.ts` - Map loading with caching
- `src/routes/internal-routes.ts` - Gateway API endpoints
- `src/routes/stats-routes.ts` - Leaderboard endpoints
- `src/routes/map-routes.ts` - Map list endpoints
- `src/lib/pubsub.ts` - Redis publishing helpers
