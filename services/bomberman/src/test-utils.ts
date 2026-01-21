// Test utilities for Game Service
// Factories and helpers for creating test data

import type {
  GameState,
  PlayerState,
  GameMap,
  Bomb,
  Explosion,
  ExplosionCell,
  PowerUp,
  PowerUpType,
  Direction,
  GameCellType,
  BombermanGameSettings,
  GameLobby,
  LobbyPlayer,
  PlayerColor,
} from "@commune/types";
import {
  CELL_EMPTY,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
  CELL_SPAWN,
  DEFAULT_GAME_SETTINGS,
  PLAYER_COLORS,
  GAME_CONSTANTS,
} from "@commune/types";

// =============================================================================
// Map Factories
// =============================================================================

/**
 * Create a simple test map with spawn points
 */
export function createTestMap(options?: {
  width?: number;
  height?: number;
  id?: string;
  name?: string;
}): GameMap {
  const width = options?.width ?? 11;
  const height = options?.height ?? 11;

  // Create a basic map with walls around the edges
  const cells: GameCellType[][] = [];
  for (let y = 0; y < height; y++) {
    const row: GameCellType[] = [];
    for (let x = 0; x < width; x++) {
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) {
        // Border walls
        row.push(CELL_INDESTRUCTIBLE);
      } else if (x % 2 === 0 && y % 2 === 0) {
        // Pillars
        row.push(CELL_INDESTRUCTIBLE);
      } else {
        row.push(CELL_EMPTY);
      }
    }
    cells.push(row);
  }

  // Mark spawn points (corners, clear of walls)
  cells[1]![1] = CELL_SPAWN;
  cells[1]![width - 2] = CELL_SPAWN;
  cells[height - 2]![1] = CELL_SPAWN;
  cells[height - 2]![width - 2] = CELL_SPAWN;

  return {
    id: options?.id ?? "test-map",
    name: options?.name ?? "Test Map",
    width,
    height,
    cells,
    spawnPoints: [
      { x: 1, y: 1 },
      { x: width - 2, y: 1 },
      { x: 1, y: height - 2 },
      { x: width - 2, y: height - 2 },
    ],
  };
}

/**
 * Create an empty test map (all walkable)
 */
export function createEmptyMap(width = 10, height = 10): GameMap {
  const cells: GameCellType[][] = [];
  for (let y = 0; y < height; y++) {
    cells.push(new Array(width).fill(CELL_EMPTY));
  }

  return {
    id: "empty-map",
    name: "Empty Map",
    width,
    height,
    cells,
    spawnPoints: [
      { x: 0, y: 0 },
      { x: width - 1, y: 0 },
      { x: 0, y: height - 1 },
      { x: width - 1, y: height - 1 },
    ],
  };
}

// =============================================================================
// Player Factories
// =============================================================================

/**
 * Create a test player state
 */
export function createTestPlayer(options?: {
  id?: string;
  username?: string;
  x?: number;
  y?: number;
  direction?: Direction;
  moving?: boolean;
  alive?: boolean;
  bombs?: number;
  maxBombs?: number;
  range?: number;
  speed?: number;
  spawnIndex?: number;
  color?: PlayerColor;
}): PlayerState {
  return {
    id: options?.id ?? "player-1",
    username: options?.username ?? "TestPlayer",
    avatarUrl: null,
    color: options?.color ?? PLAYER_COLORS[0],
    x: options?.x ?? 1,
    y: options?.y ?? 1,
    direction: options?.direction ?? "none",
    moving: options?.moving ?? false,
    alive: options?.alive ?? true,
    bombs: options?.bombs ?? 1,
    maxBombs: options?.maxBombs ?? 1,
    range: options?.range ?? 2,
    speed: options?.speed ?? 1.0,
    spawnIndex: options?.spawnIndex ?? 0,
  };
}

/**
 * Create a lobby player
 */
export function createTestLobbyPlayer(options?: {
  id?: string;
  username?: string;
  spawnIndex?: number;
  ready?: boolean;
  isHost?: boolean;
  color?: PlayerColor;
}): LobbyPlayer {
  const spawnIndex = options?.spawnIndex ?? 0;
  return {
    id: options?.id ?? "player-1",
    username: options?.username ?? "TestPlayer",
    avatarUrl: null,
    color: options?.color ?? PLAYER_COLORS[spawnIndex] ?? PLAYER_COLORS[0],
    spawnIndex,
    ready: options?.ready ?? false,
    isHost: options?.isHost ?? false,
  };
}

// =============================================================================
// Bomb Factories
// =============================================================================

/**
 * Create a test bomb
 */
export function createTestBomb(options?: {
  id?: string;
  x?: number;
  y?: number;
  ownerId?: string;
  range?: number;
  ticksRemaining?: number;
  placedAt?: number;
}): Bomb {
  return {
    id: options?.id ?? "bomb-1",
    x: options?.x ?? 5,
    y: options?.y ?? 5,
    ownerId: options?.ownerId ?? "player-1",
    range: options?.range ?? 2,
    ticksRemaining: options?.ticksRemaining ?? GAME_CONSTANTS.BOMB_FUSE_TICKS,
    placedAt: options?.placedAt ?? Date.now(),
  };
}

// =============================================================================
// Explosion Factories
// =============================================================================

/**
 * Create a test explosion
 */
export function createTestExplosion(options?: {
  id?: string;
  ownerId?: string;
  cells?: ExplosionCell[];
  ticksRemaining?: number;
}): Explosion {
  return {
    id: options?.id ?? "explosion-1",
    ownerId: options?.ownerId ?? "player-1",
    cells: options?.cells ?? [
      {
        x: 5,
        y: 5,
        type: "center",
        ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
      },
      {
        x: 4,
        y: 5,
        type: "horizontal",
        ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
      },
      {
        x: 6,
        y: 5,
        type: "horizontal",
        ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
      },
      {
        x: 5,
        y: 4,
        type: "vertical",
        ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
      },
      {
        x: 5,
        y: 6,
        type: "vertical",
        ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
      },
    ],
    ticksRemaining:
      options?.ticksRemaining ?? GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
  };
}

// =============================================================================
// Power-up Factories
// =============================================================================

/**
 * Create a test power-up
 */
export function createTestPowerUp(options?: {
  id?: string;
  x?: number;
  y?: number;
  type?: PowerUpType;
}): PowerUp {
  return {
    id: options?.id ?? "powerup-1",
    x: options?.x ?? 5,
    y: options?.y ?? 5,
    type: options?.type ?? "bomb",
  };
}

// =============================================================================
// Game State Factories
// =============================================================================

/**
 * Create a minimal test game state
 */
export function createTestGameState(options?: {
  id?: string;
  channelId?: string;
  serverId?: string;
  status?: "waiting" | "starting" | "playing" | "ended";
  tick?: number;
  map?: GameMap;
  players?: PlayerState[];
  bombs?: Bomb[];
  explosions?: Explosion[];
  powerUps?: PowerUp[];
  settings?: BombermanGameSettings;
  startedAt?: number;
  timeRemaining?: number | null;
}): GameState {
  return {
    id: options?.id ?? "game-1",
    channelId: options?.channelId ?? "channel-1",
    serverId: options?.serverId ?? "server-1",
    status: options?.status ?? "playing",
    tick: options?.tick ?? 0,
    map: options?.map ?? createTestMap(),
    players: options?.players ?? [createTestPlayer()],
    bombs: options?.bombs ?? [],
    explosions: options?.explosions ?? [],
    powerUps: options?.powerUps ?? [],
    settings: options?.settings ?? DEFAULT_GAME_SETTINGS,
    startedAt: options?.startedAt ?? Date.now(),
    timeRemaining: options?.timeRemaining ?? null,
  };
}

/**
 * Create a test game lobby
 */
export function createTestLobby(options?: {
  id?: string;
  channelId?: string;
  serverId?: string;
  hostId?: string;
  status?: "waiting" | "starting" | "playing" | "ended";
  players?: LobbyPlayer[];
  settings?: BombermanGameSettings;
  mapId?: string;
  mapName?: string;
}): GameLobby {
  const hostId = options?.hostId ?? "player-1";
  return {
    id: options?.id ?? "game-1",
    channelId: options?.channelId ?? "channel-1",
    serverId: options?.serverId ?? "server-1",
    hostId,
    status: options?.status ?? "waiting",
    players: options?.players ?? [
      createTestLobbyPlayer({ id: hostId, isHost: true }),
    ],
    settings: options?.settings ?? DEFAULT_GAME_SETTINGS,
    mapId: options?.mapId ?? "test-map",
    mapName: options?.mapName ?? "Test Map",
    createdAt: Date.now(),
  };
}

// =============================================================================
// Cell Type Helpers
// =============================================================================

export { CELL_EMPTY, CELL_INDESTRUCTIBLE, CELL_DESTRUCTIBLE, CELL_SPAWN };
