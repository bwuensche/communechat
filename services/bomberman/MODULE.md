# Game Service

Real-time multiplayer game engine for Commune. Currently supports Bomberman with plans for additional games.

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Game Service                              │
│                                                                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │ Game Engine  │  │   Session    │  │     Map      │          │
│  │ (60 tick/s)  │  │   Manager    │  │   Manager    │          │
│  └──────┬───────┘  └──────┬───────┘  └──────────────┘          │
│         │                  │                                     │
│         └────────┬─────────┘                                     │
│                  │                                               │
│         ┌────────▼────────┐                                     │
│         │  Redis Pub/Sub  │                                     │
│         └────────┬────────┘                                     │
│                  │                                               │
└──────────────────┼──────────────────────────────────────────────┘
                   │
         Gateway receives events
         and broadcasts to clients
```

## Key Components

### Game Engine (`src/engine/`)

- **game-loop.ts**: Main 60 tick/sec loop processing all active games
- **physics.ts**: Movement and collision detection
- **bomb-system.ts**: Bomb placement, countdown, explosion chain reactions
- **powerup-system.ts**: Power-up spawning and collection

### Session Manager (`src/sessions/`)

- **session-manager.ts**: Manages active game instances
- **lobby.ts**: Pre-game waiting room logic

### Maps (`src/maps/`)

- **map-loader.ts**: Loads preset maps from database
- **presets/**: Default map configurations

## API Endpoints

### REST API (Port 3004)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check |
| GET | `/maps` | List available maps |
| GET | `/maps/:id` | Get map details |
| GET | `/stats/:serverId` | Get server leaderboard |
| GET | `/stats/:serverId/:userId` | Get player stats |

### Internal Routes (Gateway -> Game Service)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/internal/create` | Create new game |
| POST | `/internal/join` | Join game |
| POST | `/internal/leave` | Leave game |
| POST | `/internal/start` | Start game |
| POST | `/internal/input` | Process player input |

## Redis Pub/Sub Channels

### Published Events

```
game:{serverId}:events
  - game:created
  - game:player_joined
  - game:player_left
  - game:started
  - game:state (tick updates)
  - game:bomb_placed
  - game:explosion
  - game:player_died
  - game:powerup_collected
  - game:ended
```

## Game Constants

- **Tick Rate**: 60 ticks/second
- **Broadcast Rate**: 20 updates/second (batched)
- **Bomb Fuse**: 3 seconds (180 ticks)
- **Explosion Duration**: 0.5 seconds (30 ticks)
- **Base Speed**: 3.5 tiles/second

## Testing

```bash
pnpm test           # Run all tests
pnpm test:watch     # Watch mode
```

## Dependencies

- `@commune/db`: Database access
- `@commune/types`: Shared type definitions
- `@commune/utils`: Shared utilities (Redis, etc.)
- `hono`: HTTP server framework
