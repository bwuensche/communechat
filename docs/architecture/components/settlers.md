# Settlers Service (services/settlers) {#settlers}

**Status**: Implemented (F033)
**Port**: 3006
**Runtime**: Bun
**Dependencies**: Redis (pub/sub for real-time events), Gateway (WebSocket relay)

### Purpose

Turn-based multiplayer Settlers of Catan-style game themed for Mars colonization. Supports 3-6 players with hex-based board, resource collection, trading, and terraforming mechanics.

### Internal REST API

Called by Gateway WebSocket handlers. Not exposed publicly.

```typescript
// Base URL: http://localhost:3006

// Health check
GET    /health                                   → { status: 'ok', service: 'settlers', activeGames: number }

// Game management (called by Gateway via WebSocket)
POST   /internal/create                          → { ok: boolean, game?: SettlersGameLobby, error?: string }
       // Body: { channelId, serverId, hostId, hostUsername, hostAvatarUrl, mapId?, settings? }
POST   /internal/join                            → { ok: boolean, player?: SettlersLobbyPlayer, error?: string }
       // Body: { gameId, playerId, username, avatarUrl }
POST   /internal/leave                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/ready                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, ready: boolean }
POST   /internal/start                           → { ok: boolean, state?: SettlersGameState, error?: string }
       // Body: { gameId, playerId }
POST   /internal/roll-dice                       → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/build                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, structureType, location }
POST   /internal/move-dust-storm                 → { ok: boolean, error?: string }
       // Body: { gameId, playerId, targetHex, stealFromPlayerId? }
POST   /internal/discard                         → { ok: boolean, error?: string }
       // Body: { gameId, playerId, resources }
POST   /internal/end-turn                        → { ok: boolean, error?: string }
       // Body: { gameId, playerId }

// Trading endpoints
POST   /internal/trade/propose                   → { ok: boolean, error?: string }
POST   /internal/trade/respond                   → { ok: boolean, error?: string }
POST   /internal/trade/complete                  → { ok: boolean, error?: string }
POST   /internal/trade/cancel                    → { ok: boolean, error?: string }
POST   /internal/bank-trade                      → { ok: boolean, error?: string }

// Tech card endpoints
POST   /internal/buy-tech-card                   → { ok: boolean, error?: string }
POST   /internal/play-tech-card                  → { ok: boolean, error?: string }

// Reconnection support
GET    /internal/player/:playerId/can-reconnect  → { canReconnect: boolean, gameId?: string, timeRemaining?: number }
POST   /internal/reconnect                       → { ok: boolean, instance?: SettlersGameInstance, reconnected: boolean }
       // Body: { playerId, username, avatarUrl }
POST   /internal/disconnect                      → { ok: boolean, error?: string }
       // Body: { gameId, playerId }

// Game queries
GET    /internal/game/:id                        → { ok: boolean, lobby?: SettlersGameLobby, state?: SettlersGameState }
GET    /internal/player/:playerId/game           → { ok: boolean, game?: { id: string } | null }
```

### Redis Pub/Sub Events (Published by Settlers Service)

```typescript
// Channel: settlers:{serverId}:events
type SettlersEvent =
  | { type: "settlers:lobby_update"; game: SettlersGameLobby }
  | {
      type: "settlers:player_joined";
      gameId: string;
      player: SettlersLobbyPlayer;
    }
  | { type: "settlers:player_left"; gameId: string; playerId: string }
  | {
      type: "settlers:player_ready";
      gameId: string;
      playerId: string;
      ready: boolean;
    }
  | { type: "settlers:game_started"; gameId: string; state: SettlersGameState }
  | { type: "settlers:state_update"; gameId: string; state: SettlersGameState }
  | {
      type: "settlers:dice_rolled";
      gameId: string;
      dice1: number;
      dice2: number;
      playerId: string;
    }
  | {
      type: "settlers:resources_collected";
      gameId: string;
      distributions: ResourceDistribution[];
    }
  | {
      type: "settlers:structure_built";
      gameId: string;
      structure: Structure;
      playerId: string;
    }
  | {
      type: "settlers:dust_storm_moved";
      gameId: string;
      hex: HexCoord;
      stolenResource?: { from: string; to: string; resource: ResourceType };
    }
  | { type: "settlers:trade_proposed"; gameId: string; trade: TradeOffer }
  | { type: "settlers:trade_completed"; gameId: string; tradeId: string }
  | { type: "settlers:turn_ended"; gameId: string; nextPlayerId: string }
  | {
      type: "settlers:game_over";
      gameId: string;
      winnerId: string;
      finalScores: PlayerScore[];
    };
```

### Architecture Notes

- **State Machine**: Turn-based phases (setup -> roll -> dust storm -> trade/build -> end turn)
- **Hex Coordinates**: Axial coordinate system (q, r) for hex math
- **Board Generation**: Randomized terrain and number placement following Catan rules
- **Placement Validation**: Distance rule, connection requirements, upgrade eligibility
- **Victory Conditions**: 10 VP (3-4 players) or 12 VP (5-6 players)

### Implementation Files

- `src/index.ts` - Hono server entry point
- `src/engine/game-engine.ts` - Main game orchestration
- `src/engine/state-machine.ts` - Phase transitions
- `src/engine/board-generator.ts` - Random board setup
- `src/engine/hex-math.ts` - Axial coordinate utilities
- `src/engine/dice.ts` - Rolling & resource distribution
- `src/engine/placement-validator.ts` - Build rules validation
- `src/engine/terraforming.ts` - Terraforming track system
- `src/engine/technology-deck.ts` - Tech cards management
- `src/engine/trade-manager.ts` - Player-to-player trading
- `src/engine/trading-post.ts` - Bank/port trades
- `src/engine/victory-checker.ts` - VP calculation
- `src/engine/helpers.ts` - Player lookup utilities
- `src/engine/tech-deck-storage.ts` - Tech deck memory management
- `src/sessions/session-manager.ts` - Game instance tracking with reconnection
- `src/routes/internal-routes.ts` - Gateway API endpoints
- `src/lib/pubsub.ts` - Redis publishing helpers
- `src/lib/event-emitter.ts` - Pub/sub abstraction layer
- `src/lib/validation.ts` - Zod request validation schemas
