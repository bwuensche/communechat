# Feature: Settlers of Mars

**ID**: F033 | **Status**: ✅ Done | **Priority**: P2 | **Size**: XL

## What

Turn-based multiplayer strategy game inspired by Settlers of Catan, themed for Mars colonization. Supports 3-6 players competing to colonize Mars by collecting resources, building structures, and terraforming the planet.

## Why

- Provides engaging multiplayer entertainment within the community platform
- Extends game offering beyond real-time (Bomberman) to turn-based strategy
- Creates social interaction opportunities for community members
- Demonstrates platform extensibility for plugin-based games

## Acceptance Criteria

- [x] `/settlers` command starts a new game lobby
- [x] 3-6 players can join a game session
- [x] Host can start game when all players ready
- [x] Hexagonal board renders with Mars-themed terrain
- [x] Players roll dice and collect resources
- [x] Players can build outposts, domes, and tubes
- [x] Dust Storm (robber equivalent) blocks hex production
- [x] Players can trade with each other and the bank
- [x] Terraforming track provides VP bonuses
- [x] Technology cards provide special abilities
- [x] Game ends when player reaches 10 VP (3-4 players) or 12 VP (5-6 players)
- [x] Victory modal shows final standings

## Technical Approach

### Components Affected

| Component | Change | Details |
|-----------|--------|---------|
| packages/types | New | settlers/index.ts - All game types |
| services/settlers | New | Hono service on port 3006 |
| apps/gateway/ws | Modified | settlers-handlers.ts, websocket-handler.ts |
| apps/web/components | New | Settlers/* - All UI components |
| apps/web/stores | New | settlers.ts - Zustand store |
| public/plugins | New | settlers/bundle.js - Plugin command |

### Interface Contract

```typescript
// REST API (Internal - called by Gateway)
POST   /internal/create              → { ok: boolean; game: SettlersGameLobby }
POST   /internal/join                → { ok: boolean; player: SettlersLobbyPlayer }
POST   /internal/leave               → { ok: boolean }
POST   /internal/ready               → { ok: boolean }
POST   /internal/start               → { ok: boolean; state: SettlersGameState }
POST   /internal/roll-dice           → { ok: boolean }
POST   /internal/build               → { ok: boolean }
POST   /internal/move-dust-storm     → { ok: boolean }
POST   /internal/discard             → { ok: boolean }
POST   /internal/trade/propose       → { ok: boolean }
POST   /internal/trade/respond       → { ok: boolean }
POST   /internal/trade/complete      → { ok: boolean }
POST   /internal/trade/cancel        → { ok: boolean }
POST   /internal/bank-trade          → { ok: boolean }
POST   /internal/buy-tech-card       → { ok: boolean }
POST   /internal/play-tech-card      → { ok: boolean }
POST   /internal/end-turn            → { ok: boolean }

// Reconnection support (added in quality review)
GET    /internal/player/:playerId/can-reconnect → { canReconnect: boolean; gameId?; timeRemaining? }
POST   /internal/reconnect            → { ok: boolean; instance?; reconnected: boolean }
POST   /internal/disconnect           → { ok: boolean }

// WebSocket Events (Client → Server)
settlers:create    → Create game lobby
settlers:join      → Join existing game
settlers:leave     → Leave game
settlers:ready     → Toggle ready status
settlers:start     → Start game (host only)
settlers:roll_dice → Roll dice
settlers:build     → Build structure
settlers:move_dust_storm → Move dust storm
settlers:discard   → Discard resources
settlers:trade_*   → Trading actions
settlers:end_turn  → End turn

// WebSocket Events (Server → Client via Redis pub/sub)
settlers:state_update  → Full game state
settlers:dice_rolled   → Dice roll result
settlers:resources_collected → Resource distribution
settlers:structure_built → Structure placement
settlers:trade_proposed → Trade offer
settlers:game_over     → Game ended
```

### Data Model

Uses in-memory game state (no database persistence for game state). Session data stored in memory with Redis pub/sub for real-time sync.

```typescript
// Mars Resources (replacing Catan resources)
type SettlersResourceType = 'water' | 'energy' | 'minerals' | 'oxygen' | 'carbon';

// Mars Terrain (replacing Catan terrain)
type SettlersTerrainType = 'ice_caps' | 'solar_fields' | 'mineral_deposits' |
                           'oxygen_farms' | 'methane_vents' | 'barren_crater';

// Structures
type SettlersStructureType = 'outpost' | 'dome' | 'tube';

// Game Phases (turn-based state machine)
type SettlersGamePhase = 'lobby' | 'setup_initial_placement' | 'roll_dice' |
                         'dust_storm_discard' | 'dust_storm_move' |
                         'trading' | 'building' | 'turn_end' | 'game_over';

// Hex Coordinates (axial system)
interface HexCoord { q: number; r: number; }
interface VertexCoord { hex: HexCoord; direction: VertexDirection; }
interface EdgeCoord { hex: HexCoord; direction: EdgeDirection; }
```

### Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend (React)                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │
│  │ SettlersGame│  │ HexGrid SVG │  │ settlers.ts (Zustand)   │  │
│  │ Modal       │  │ Renderer    │  │ Store                   │  │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘  │
└───────────────────────────┬─────────────────────────────────────┘
                            │ WebSocket (settlers:* events)
┌───────────────────────────▼─────────────────────────────────────┐
│                     Gateway (Hono/Bun)                           │
│  ┌─────────────────────────┐  ┌─────────────────────────────┐   │
│  │ settlers-handlers.ts    │  │ Redis pub/sub subscription  │   │
│  └─────────────────────────┘  └─────────────────────────────┘   │
└───────────────────────────┬─────────────────────────────────────┘
                            │ HTTP (internal API)
┌───────────────────────────▼─────────────────────────────────────┐
│                  Settlers Service (port 3006)                    │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌───────────┐  │
│  │ Game Engine│  │ Session Mgr│  │ Trade Mgr  │  │ Terraform │  │
│  └────────────┘  └────────────┘  └────────────┘  └───────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

## Implementation Notes

### Game Mechanics

**Resources & Terrain**:
| Resource | Terrain | Original Catan |
|----------|---------|----------------|
| Water | Ice Caps | Wood |
| Energy | Solar Fields | Brick |
| Minerals | Mineral Deposits | Wheat |
| Oxygen | Oxygen Farms | Sheep |
| Carbon | Methane Vents | Ore |
| - | Barren Crater | Desert |

**Structures**:
- **Outpost** (Settlement): 1 VP, costs Water + Energy + Minerals + Oxygen
- **Dome** (City): 2 VP, upgrades Outpost, costs 3 Carbon + 2 Minerals
- **Tube** (Road): Connects structures, costs Water + Energy

**Unique Mars Mechanics**:
1. **Terraforming Track**: Global progress with 3 sub-tracks (Temperature, Atmosphere, Water). Contributing earns VP.
2. **Dust Storm** (Robber): Blocks hex production on roll of 7, allows stealing
3. **Technology Cards**: Pioneer, Terraforming Advance, Victory Point, Monopoly, Resource Discovery

**Victory Conditions**:
- 10 VP for 3-4 players
- 12 VP for 5-6 players

### Files Created

**Backend (services/settlers/)**:
- `src/index.ts` - Hono entry point
- `src/lib/pubsub.ts` - Redis helpers
- `src/sessions/session-manager.ts` - Game instance management
- `src/engine/game-engine.ts` - Main game orchestration
- `src/engine/state-machine.ts` - Phase transitions
- `src/engine/board-generator.ts` - Random board setup
- `src/engine/hex-math.ts` - Axial coordinate utilities
- `src/engine/dice.ts` - Rolling & resource distribution
- `src/engine/placement-validator.ts` - Build rules
- `src/engine/terraforming.ts` - Track system
- `src/engine/technology-deck.ts` - Development cards
- `src/engine/trade-manager.ts` - Player trading
- `src/engine/trading-post.ts` - Bank trades
- `src/engine/victory-checker.ts` - VP calculation
- `src/engine/helpers.ts` - Player lookup utilities
- `src/engine/tech-deck-storage.ts` - Tech deck memory management
- `src/lib/event-emitter.ts` - Pub/sub abstraction layer
- `src/lib/validation.ts` - Zod schema validation
- `src/routes/internal-routes.ts` - All endpoints
- `src/test-utils.ts` - Test factories
- `src/engine/*.test.ts` - Unit tests (63 tests)

**Frontend (apps/web/src/components/Settlers/)**:
- `board/HexGrid.tsx` - Main SVG renderer
- `board/HexTile.tsx` - Individual hex tiles
- `board/Structure.tsx` - Outpost/Dome rendering
- `board/Tube.tsx` - Road rendering
- `board/DustStorm.tsx` - Storm animation
- `ui/ResourcePanel.tsx` - Resource display
- `ui/TerraformingTrack.tsx` - Progress bars
- `ui/PlayerList.tsx` - Player standings
- `ui/DiceDisplay.tsx` - Dice animation
- `ui/ActionBar.tsx` - Turn actions
- `ui/VictoryModal.tsx` - Game end screen
- `trading/TradeModal.tsx` - Trade interface
- `trading/ResourceSelector.tsx` - Resource picker
- `trading/BankTrade.tsx` - Bank trading UI
- `trading/TradeNotification.tsx` - Trade alerts
- `SettlersGame.tsx` - Main modal
- `SettlersLobby.tsx` - Pre-game lobby

**Store**: `apps/web/src/stores/settlers.ts`
**Gateway**: `apps/gateway/src/ws/settlers-handlers.ts`
**Types**: `packages/types/src/settlers/index.ts`
**Plugin**: `public/plugins/settlers/bundle.js`

## Test Plan

### Unit Tests
1. Dice rolling produces valid results (2-12)
2. Resource distribution respects terrain types
3. Placement validation enforces distance rule
4. Victory checker calculates VP correctly
5. Trade validation ensures valid exchanges

### Integration Tests
1. Full game flow: lobby → setup → turns → victory
2. Multi-player trading sequences
3. Dust storm movement and stealing
4. Technology card effects

### Manual Tests
1. `/settlers` command opens game modal
2. Players can join/leave lobby
3. Board renders correctly with all terrains
4. Turn progression works smoothly
5. Victory triggers end game properly
