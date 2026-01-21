// Bomberman Game types (F029)

// =============================================================================
// Cell and Map Types
// =============================================================================

/**
 * Cell types for the game grid
 * 0 = Empty (walkable)
 * 1 = Indestructible wall
 * 2 = Destructible block
 * 3 = Spawn point (empty, but marked for player spawning)
 */
export type GameCellType = 0 | 1 | 2 | 3;

export const CELL_EMPTY = 0 as const;
export const CELL_INDESTRUCTIBLE = 1 as const;
export const CELL_DESTRUCTIBLE = 2 as const;
export const CELL_SPAWN = 3 as const;

/**
 * Spawn point position on the map
 */
export interface SpawnPoint {
  x: number;
  y: number;
}

/**
 * Game map definition
 */
export interface GameMap {
  id: string;
  name: string;
  width: number;
  height: number;
  cells: GameCellType[][];
  spawnPoints: SpawnPoint[];
}

// =============================================================================
// Game Settings
// =============================================================================

/**
 * Game configuration settings
 */
export interface BombermanGameSettings {
  initialBombs: number; // Starting bomb count (1-3)
  initialRange: number; // Starting explosion range (1-4)
  timeLimit: number; // Time limit in seconds (0 = unlimited)
  suddenDeath: boolean; // Enable shrinking arena
  maxPlayers: number; // Maximum players (2-8)
}

/**
 * Default game settings
 */
export const DEFAULT_GAME_SETTINGS: BombermanGameSettings = {
  initialBombs: 1,
  initialRange: 2,
  timeLimit: 180, // 3 minutes
  suddenDeath: true,
  maxPlayers: 4,
};

// =============================================================================
// Player Colors
// =============================================================================

/**
 * Player color palette for up to 8 players
 */
export const PLAYER_COLORS = [
  "#E53E3E", // Red
  "#3182CE", // Blue
  "#38A169", // Green
  "#D69E2E", // Yellow
  "#9F7AEA", // Purple
  "#ED8936", // Orange
  "#E91E8A", // Pink
  "#319795", // Teal
] as const;

export type PlayerColor = (typeof PLAYER_COLORS)[number];

// =============================================================================
// Power-up Types
// =============================================================================

/**
 * Available power-up types
 */
export type PowerUpType = "bomb" | "range" | "speed";

/**
 * Power-up instance in the game
 */
export interface PowerUp {
  id: string;
  x: number;
  y: number;
  type: PowerUpType;
}

/**
 * Power-up configuration
 */
export const POWERUP_CONFIG = {
  bomb: { emoji: "💣", label: "Extra Bomb" },
  range: { emoji: "🔥", label: "Bigger Range" },
  speed: { emoji: "👟", label: "Speed Boost" },
} as const;

/**
 * Probability of power-up spawn when destroying a block (0-1)
 */
export const POWERUP_SPAWN_CHANCE = 0.25;

// =============================================================================
// Game Entities
// =============================================================================

/**
 * Player state during gameplay
 */
export interface PlayerState {
  id: string;
  username: string;
  avatarUrl: string | null;
  color: PlayerColor;
  x: number; // Grid X position (fractional for smooth movement)
  y: number; // Grid Y position (fractional for smooth movement)
  direction: Direction;
  moving: boolean;
  alive: boolean;
  bombs: number; // Currently available bombs
  maxBombs: number; // Maximum bombs (increased by power-ups)
  range: number; // Explosion range (tiles)
  speed: number; // Movement speed multiplier (1.0 = normal)
  spawnIndex: number; // Which spawn point (0-7)
}

/**
 * Movement direction
 */
export type Direction = "up" | "down" | "left" | "right" | "none";

/**
 * Bomb instance in the game
 */
export interface Bomb {
  id: string;
  x: number; // Grid position
  y: number;
  ownerId: string; // Player who placed it
  range: number; // Explosion range
  ticksRemaining: number;
  placedAt: number; // Timestamp
}

/**
 * Explosion cell during animation
 */
export interface ExplosionCell {
  x: number;
  y: number;
  type: "center" | "horizontal" | "vertical" | "end";
  ticksRemaining: number;
}

/**
 * Active explosion (collection of cells)
 */
export interface Explosion {
  id: string;
  ownerId: string; // Player who placed the bomb that caused this explosion
  cells: ExplosionCell[];
  ticksRemaining: number;
}

// =============================================================================
// Game State
// =============================================================================

/**
 * Game lobby status
 */
export type GameLobbyStatus = "waiting" | "starting" | "playing" | "ended";

/**
 * Lobby player (before game starts)
 */
export interface LobbyPlayer {
  id: string;
  username: string;
  avatarUrl: string | null;
  color: PlayerColor;
  spawnIndex: number;
  ready: boolean;
  isHost: boolean;
}

/**
 * Game lobby state (pre-game)
 */
export interface GameLobby {
  id: string;
  channelId: string;
  serverId: string;
  hostId: string;
  status: GameLobbyStatus;
  players: LobbyPlayer[];
  settings: BombermanGameSettings;
  mapId: string;
  mapName: string;
  createdAt: number;
}

/**
 * Full game state during gameplay
 */
export interface GameState {
  id: string;
  channelId: string;
  serverId: string;
  status: GameLobbyStatus;
  tick: number;
  map: GameMap;
  players: PlayerState[];
  bombs: Bomb[];
  explosions: Explosion[];
  powerUps: PowerUp[];
  settings: BombermanGameSettings;
  startedAt: number;
  timeRemaining: number | null; // null if no time limit
}

/**
 * Delta update (partial state for efficient sync)
 */
export interface GameStateDelta {
  tick: number;
  players?: Partial<PlayerState>[];
  bombs?: Bomb[];
  explosions?: Explosion[];
  powerUps?: PowerUp[];
  destroyedCells?: SpawnPoint[];
  timeRemaining?: number | null;
}

// =============================================================================
// Game Events (WebSocket)
// =============================================================================

// Client -> Server events

export interface GameCreateEvent {
  type: "game:create";
  channelId: string;
  mapId?: string;
  settings?: Partial<BombermanGameSettings>;
}

export interface GameJoinEvent {
  type: "game:join";
  gameId: string;
}

export interface GameLeaveEvent {
  type: "game:leave";
  gameId: string;
}

export interface GameReadyEvent {
  type: "game:ready";
  gameId: string;
  ready: boolean;
}

export interface GameStartEvent {
  type: "game:start";
  gameId: string;
}

export interface GameMoveEvent {
  type: "game:move";
  gameId: string;
  direction: Direction;
  sequence: number; // For client-side prediction reconciliation
}

export interface GameStopMoveEvent {
  type: "game:stop_move";
  gameId: string;
  direction: Direction;
  sequence: number;
}

export interface GameBombEvent {
  type: "game:bomb";
  gameId: string;
  sequence: number;
}

// Server -> Client events

export interface GameCreatedEvent {
  type: "game:created";
  game: GameLobby;
}

export interface GamePlayerJoinedEvent {
  type: "game:player_joined";
  gameId: string;
  player: LobbyPlayer;
}

export interface GamePlayerLeftEvent {
  type: "game:player_left";
  gameId: string;
  playerId: string;
}

export interface GamePlayerReadyEvent {
  type: "game:player_ready";
  gameId: string;
  playerId: string;
  ready: boolean;
}

export interface GameStartedEvent {
  type: "game:started";
  gameId: string;
  state: GameState;
}

export interface GameStateUpdateEvent {
  type: "game:state";
  gameId: string;
  tick: number;
  delta: GameStateDelta;
}

export interface GameBombPlacedEvent {
  type: "game:bomb_placed";
  gameId: string;
  bomb: Bomb;
}

export interface GameExplosionEvent {
  type: "game:explosion";
  gameId: string;
  explosion: Explosion;
  destroyedBlocks: SpawnPoint[];
  killedPlayers: string[];
  spawnedPowerUps: PowerUp[];
}

export interface GamePlayerDiedEvent {
  type: "game:player_died";
  gameId: string;
  playerId: string;
  killedBy: string; // Bomb owner ID
}

export interface GamePowerUpCollectedEvent {
  type: "game:powerup_collected";
  gameId: string;
  playerId: string;
  powerUp: PowerUp;
}

export interface GameEndedEvent {
  type: "game:ended";
  gameId: string;
  winnerId: string | null; // null = draw
  stats: GameEndStats;
}

export interface GameErrorEvent {
  type: "game:error";
  gameId?: string;
  code: string;
  message: string;
}

// =============================================================================
// End Game Stats
// =============================================================================

/**
 * Player statistics at end of game
 */
export interface PlayerEndStats {
  playerId: string;
  username: string;
  placement: number;
  kills: number;
  deaths: number;
  bombsPlaced: number;
  powerUpsCollected: number;
  blocksDestroyed: number;
  survivalTimeMs: number;
}

/**
 * Game end statistics
 */
export interface GameEndStats {
  duration: number;
  players: PlayerEndStats[];
}

// =============================================================================
// Game Constants
// =============================================================================

export const GAME_CONSTANTS = {
  /** Tick rate (updates per second) */
  TICK_RATE: 60,

  /** Broadcast rate to clients (updates per second) */
  BROADCAST_RATE: 20,

  /** Bomb fuse time in ticks */
  BOMB_FUSE_TICKS: 180, // 3 seconds at 60 ticks/sec

  /** Explosion duration in ticks */
  EXPLOSION_DURATION_TICKS: 30, // 0.5 seconds

  /** Base movement speed (tiles per second) */
  BASE_SPEED: 3.5,

  /** Speed boost per power-up (multiplier) */
  SPEED_BOOST: 0.3,

  /** Maximum speed multiplier */
  MAX_SPEED: 2.0,

  /** Maximum bombs a player can have */
  MAX_BOMBS: 8,

  /** Maximum explosion range */
  MAX_RANGE: 8,

  /** Tile size in pixels (for rendering) */
  TILE_SIZE: 48,

  /** Minimum players to start */
  MIN_PLAYERS: 2,

  /** Maximum players */
  MAX_PLAYERS: 8,

  /** Countdown before game starts (seconds) */
  COUNTDOWN_SECONDS: 3,

  /** Sudden death shrink interval (ticks) */
  SUDDEN_DEATH_INTERVAL_TICKS: 60, // 1 second between shrinks
} as const;

// =============================================================================
// Leaderboard Types
// =============================================================================

/**
 * Leaderboard entry
 */
export interface LeaderboardEntry {
  userId: string;
  username: string;
  avatarUrl: string | null;
  gamesPlayed: number;
  wins: number;
  totalKills: number;
  totalDeaths: number;
  winStreak: number;
  bestWinStreak: number;
  winRate: number; // Calculated: wins / gamesPlayed
  kd: number; // Calculated: kills / deaths
}

// =============================================================================
// Available Maps
// =============================================================================

/**
 * Map selection info (for lobby)
 */
export interface MapInfo {
  id: string;
  name: string;
  width: number;
  height: number;
  maxPlayers: number;
  isDefault: boolean;
}

// =============================================================================
// Game Event Union Type (for pub/sub)
// =============================================================================

/**
 * Union of all server -> client game events
 * Used by gateway to subscribe to game service events
 */
export type GameEvent =
  | GameCreatedEvent
  | GamePlayerJoinedEvent
  | GamePlayerLeftEvent
  | GamePlayerReadyEvent
  | GameStartedEvent
  | GameStateUpdateEvent
  | GameBombPlacedEvent
  | GameExplosionEvent
  | GamePlayerDiedEvent
  | GamePowerUpCollectedEvent
  | GameEndedEvent
  | GameErrorEvent;
