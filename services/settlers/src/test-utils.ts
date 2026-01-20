// Test utilities for Settlers of Mars Service
// Factories and helpers for creating test data

import type {
  SettlersGameState,
  SettlersPlayerState,
  SettlersGameLobby,
  SettlersLobbyPlayer,
  SettlersGameSettings,
  SettlersGamePhase,
  SettlersResourceHand,
  SettlersHexTile,
  SettlersBoardState,
  HexCoord,
  VertexCoord,
  EdgeCoord,
  Outpost,
  Dome,
  Tube,
  SettlersPlayerColor,
  TechCard,
  TradeOffer,
} from "@commune/types";
import {
  EMPTY_RESOURCE_HAND,
  DEFAULT_SETTLERS_SETTINGS,
  SETTLERS_PLAYER_COLORS,
} from "@commune/types";

// =============================================================================
// Player Factories
// =============================================================================

/**
 * Create a test player state
 */
export function createTestPlayer(options?: {
  id?: string;
  username?: string;
  avatarUrl?: string | null;
  color?: SettlersPlayerColor;
  resources?: Partial<SettlersResourceHand>;
  techCards?: TechCard[];
  playedPioneers?: number;
  longestTubeLength?: number;
  victoryPoints?: number;
  hiddenVictoryPoints?: number;
  connected?: boolean;
}): SettlersPlayerState {
  return {
    id: options?.id ?? "player-1",
    username: options?.username ?? "TestPlayer",
    avatarUrl: options?.avatarUrl ?? null,
    color: options?.color ?? SETTLERS_PLAYER_COLORS[0],
    resources: {
      ...EMPTY_RESOURCE_HAND,
      ...options?.resources,
    },
    techCards: options?.techCards ?? [],
    playedPioneers: options?.playedPioneers ?? 0,
    longestTubeLength: options?.longestTubeLength ?? 0,
    victoryPoints: options?.victoryPoints ?? 0,
    hiddenVictoryPoints: options?.hiddenVictoryPoints ?? 0,
    connected: options?.connected ?? true,
  };
}

/**
 * Create a test lobby player
 */
export function createTestLobbyPlayer(options?: {
  id?: string;
  username?: string;
  avatarUrl?: string | null;
  color?: SettlersPlayerColor;
  ready?: boolean;
  isHost?: boolean;
}): SettlersLobbyPlayer {
  return {
    id: options?.id ?? "player-1",
    username: options?.username ?? "TestPlayer",
    avatarUrl: options?.avatarUrl ?? null,
    color: options?.color ?? SETTLERS_PLAYER_COLORS[0],
    ready: options?.ready ?? false,
    isHost: options?.isHost ?? false,
  };
}

// =============================================================================
// Board Factories
// =============================================================================

/**
 * Create a test hex tile
 */
export function createTestHex(options?: {
  q?: number;
  r?: number;
  terrain?: SettlersHexTile["terrain"];
  diceNumber?: number | null;
  hasDustStorm?: boolean;
}): SettlersHexTile {
  return {
    coord: { q: options?.q ?? 0, r: options?.r ?? 0 },
    terrain: options?.terrain ?? "mineral_deposits",
    diceNumber: options?.diceNumber ?? 6,
    hasDustStorm: options?.hasDustStorm ?? false,
  };
}

/**
 * Create a minimal test board
 */
export function createTestBoard(options?: {
  hexes?: SettlersHexTile[];
  outposts?: Outpost[];
  domes?: Dome[];
  tubes?: Tube[];
  dustStorm?: { hex: HexCoord };
}): SettlersBoardState {
  // Create a simple 7-hex board (center + 6 neighbors)
  const defaultHexes: SettlersHexTile[] = [
    createTestHex({
      q: 0,
      r: 0,
      terrain: "barren_crater",
      diceNumber: null,
      hasDustStorm: true,
    }),
    createTestHex({ q: 1, r: -1, terrain: "mineral_deposits", diceNumber: 6 }),
    createTestHex({ q: 1, r: 0, terrain: "ice_caps", diceNumber: 8 }),
    createTestHex({ q: 0, r: 1, terrain: "solar_fields", diceNumber: 5 }),
    createTestHex({ q: -1, r: 1, terrain: "oxygen_farms", diceNumber: 9 }),
    createTestHex({ q: -1, r: 0, terrain: "methane_vents", diceNumber: 4 }),
    createTestHex({ q: 0, r: -1, terrain: "mineral_deposits", diceNumber: 10 }),
  ];

  return {
    hexes: options?.hexes ?? defaultHexes,
    outposts: options?.outposts ?? [],
    domes: options?.domes ?? [],
    tubes: options?.tubes ?? [],
    tradingPosts: [],
    dustStorm: options?.dustStorm ?? { hex: { q: 0, r: 0 } },
  };
}

// =============================================================================
// Structure Factories
// =============================================================================

/**
 * Create a test outpost
 */
export function createTestOutpost(options?: {
  id?: string;
  vertex?: VertexCoord;
  ownerId?: string;
}): Outpost {
  return {
    id: options?.id ?? crypto.randomUUID(),
    vertex: options?.vertex ?? { hex: { q: 0, r: 0 }, direction: "N" },
    ownerId: options?.ownerId ?? "player-1",
  };
}

/**
 * Create a test dome
 */
export function createTestDome(options?: {
  id?: string;
  vertex?: VertexCoord;
  ownerId?: string;
}): Dome {
  return {
    id: options?.id ?? crypto.randomUUID(),
    vertex: options?.vertex ?? { hex: { q: 0, r: 0 }, direction: "N" },
    ownerId: options?.ownerId ?? "player-1",
  };
}

/**
 * Create a test tube (road)
 */
export function createTestTube(options?: {
  id?: string;
  edge?: EdgeCoord;
  ownerId?: string;
}): Tube {
  return {
    id: options?.id ?? crypto.randomUUID(),
    edge: options?.edge ?? { hex: { q: 0, r: 0 }, direction: "NE" },
    ownerId: options?.ownerId ?? "player-1",
  };
}

// =============================================================================
// Game State Factories
// =============================================================================

/**
 * Create a test game state
 */
export function createTestGameState(options?: {
  id?: string;
  channelId?: string;
  serverId?: string;
  status?: "waiting" | "starting" | "playing" | "ended";
  phase?: SettlersGamePhase;
  turn?: number;
  activePlayerId?: string;
  turnOrder?: string[];
  board?: SettlersBoardState;
  players?: SettlersPlayerState[];
  techCardDeck?: number;
  settings?: SettlersGameSettings;
}): SettlersGameState {
  const players = options?.players ?? [
    createTestPlayer({ id: "player-1" }),
    createTestPlayer({ id: "player-2", color: SETTLERS_PLAYER_COLORS[1] }),
  ];

  return {
    id: options?.id ?? "game-1",
    channelId: options?.channelId ?? "channel-1",
    serverId: options?.serverId ?? "server-1",
    status: options?.status ?? "playing",
    phase: options?.phase ?? "trading",
    turn: options?.turn ?? 1,
    activePlayerId: options?.activePlayerId ?? players[0]!.id,
    turnOrder: options?.turnOrder ?? players.map((p) => p.id),
    board: options?.board ?? createTestBoard(),
    players,
    terraformTracks: {
      temperature: {
        type: "temperature",
        current: 0,
        max: 14,
        contributions: {},
      },
      oxygen: { type: "oxygen", current: 0, max: 14, contributions: {} },
      water: { type: "water", current: 0, max: 9, contributions: {} },
    },
    techCardDeck: options?.techCardDeck ?? 25,
    lastDiceRoll: null,
    currentTrade: null,
    setupState: null,
    largestArmyHolder: null,
    longestRoadHolder: null,
    settings: options?.settings ?? DEFAULT_SETTLERS_SETTINGS,
    startedAt: Date.now(),
    winnerId: null,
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
  status?: "waiting" | "playing" | "ended";
  players?: SettlersLobbyPlayer[];
  settings?: SettlersGameSettings;
  mapId?: string;
  mapName?: string;
}): SettlersGameLobby {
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
    settings: options?.settings ?? DEFAULT_SETTLERS_SETTINGS,
    mapId: options?.mapId ?? "standard_mars",
    mapName: options?.mapName ?? "Standard Mars",
    createdAt: Date.now(),
  };
}

// =============================================================================
// Trade Factories
// =============================================================================

/**
 * Create a test trade offer
 */
export function createTestTradeOffer(options?: {
  id?: string;
  fromPlayerId?: string;
  offering?: Partial<SettlersResourceHand>;
  requesting?: Partial<SettlersResourceHand>;
  responses?: Record<string, "pending" | "accepted" | "rejected">;
  status?: "open" | "completed" | "cancelled";
}): TradeOffer {
  return {
    id: options?.id ?? crypto.randomUUID(),
    fromPlayerId: options?.fromPlayerId ?? "player-1",
    offering: options?.offering ?? { water: 1 },
    requesting: options?.requesting ?? { minerals: 1 },
    responses: options?.responses ?? {},
    status: options?.status ?? "open",
    createdAt: Date.now(),
  };
}

// =============================================================================
// Resource Helpers
// =============================================================================

/**
 * Create a resource hand with specified resources
 */
export function createResources(
  resources: Partial<SettlersResourceHand>,
): SettlersResourceHand {
  return {
    ...EMPTY_RESOURCE_HAND,
    ...resources,
  };
}

// =============================================================================
// Coordinate Helpers
// =============================================================================

/**
 * Create a hex coordinate
 */
export function hex(q: number, r: number): HexCoord {
  return { q, r };
}

/**
 * Create a vertex coordinate
 */
export function vertex(
  q: number,
  r: number,
  direction: VertexCoord["direction"],
): VertexCoord {
  return { hex: { q, r }, direction };
}

/**
 * Create an edge coordinate
 */
export function edge(
  q: number,
  r: number,
  direction: EdgeCoord["direction"],
): EdgeCoord {
  return { hex: { q, r }, direction };
}
