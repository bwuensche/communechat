// Board Generator for Settlers of Mars
// Creates randomized game boards following standard Catan distribution

import type {
  HexCoord,
  SettlersHexTile,
  SettlersBoardState,
  SettlersTerrainType,
  TradingPost,
  TradingPostType,
  VertexCoord,
  DustStorm,
} from "@commune/types";
import { generateHexGrid, hexKey, getNeighbors } from "./hex-math";

// =============================================================================
// Standard Board Configuration
// =============================================================================

/**
 * Standard terrain distribution for 4-player board (19 hexes)
 */
const STANDARD_TERRAIN: SettlersTerrainType[] = [
  "ice_caps",
  "ice_caps",
  "ice_caps",
  "ice_caps", // 4 Water
  "solar_fields",
  "solar_fields",
  "solar_fields", // 3 Energy
  "mineral_deposits",
  "mineral_deposits",
  "mineral_deposits",
  "mineral_deposits", // 4 Minerals
  "oxygen_farms",
  "oxygen_farms",
  "oxygen_farms",
  "oxygen_farms", // 4 Oxygen
  "methane_vents",
  "methane_vents",
  "methane_vents", // 3 Carbon
  "barren_crater", // 1 Desert
];

/**
 * Extended terrain distribution for 5-6 player board (30 hexes)
 */
const EXTENDED_TERRAIN: SettlersTerrainType[] = [
  ...STANDARD_TERRAIN,
  "ice_caps",
  "ice_caps", // +2 Water
  "solar_fields",
  "solar_fields", // +2 Energy
  "mineral_deposits",
  "mineral_deposits", // +2 Minerals
  "oxygen_farms",
  "oxygen_farms", // +2 Oxygen
  "methane_vents",
  "methane_vents", // +2 Carbon
  "barren_crater", // +1 Desert
];

/**
 * Standard dice number distribution (excluding 7)
 * Numbers are arranged to avoid adjacent 6s and 8s
 */
const STANDARD_NUMBERS = [
  2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12,
];

/**
 * Extended numbers for 5-6 player board
 */
const EXTENDED_NUMBERS = [...STANDARD_NUMBERS, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

/**
 * Standard trading post configuration
 */
const STANDARD_TRADING_POSTS: { vertex: VertexCoord; type: TradingPostType }[] =
  [
    { vertex: { hex: { q: -2, r: 0 }, direction: "NW" }, type: "3:1" },
    { vertex: { hex: { q: -2, r: 1 }, direction: "SW" }, type: "oxygen" },
    { vertex: { hex: { q: -1, r: 2 }, direction: "SW" }, type: "3:1" },
    { vertex: { hex: { q: 1, r: 1 }, direction: "S" }, type: "minerals" },
    { vertex: { hex: { q: 2, r: -1 }, direction: "SE" }, type: "3:1" },
    { vertex: { hex: { q: 2, r: -2 }, direction: "NE" }, type: "carbon" },
    { vertex: { hex: { q: 1, r: -2 }, direction: "N" }, type: "water" },
    { vertex: { hex: { q: -1, r: -1 }, direction: "NW" }, type: "3:1" },
    { vertex: { hex: { q: 0, r: -2 }, direction: "N" }, type: "energy" },
  ];

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Shuffle an array using Fisher-Yates algorithm
 */
function shuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = result[i]!;
    result[i] = result[j]!;
    result[j] = temp;
  }
  return result;
}

/**
 * Check if a number placement would create adjacent 6s and 8s
 */
function hasAdjacentHighNumbers(
  hexes: Map<string, SettlersHexTile>,
  hex: HexCoord,
  number: number,
): boolean {
  if (number !== 6 && number !== 8) {
    return false;
  }

  const neighbors = getNeighbors(hex);
  for (const neighbor of neighbors) {
    const neighborTile = hexes.get(hexKey(neighbor));
    if (neighborTile?.diceNumber === 6 || neighborTile?.diceNumber === 8) {
      return true;
    }
  }

  return false;
}

/**
 * Place numbers on hexes while avoiding adjacent 6s and 8s
 */
function placeNumbers(hexes: SettlersHexTile[], numbers: number[]): void {
  const hexMap = new Map<string, SettlersHexTile>();
  hexes.forEach((h) => hexMap.set(hexKey(h.coord), h));

  // Filter out desert hexes (they don't get numbers)
  const numberableHexes = hexes.filter((h) => h.terrain !== "barren_crater");
  const shuffledNumbers = shuffle([...numbers]);

  // Simple placement with swap attempts for bad placements
  // eslint-disable-next-line prefer-const -- mutated with splice
  let numbersToPlace = [...shuffledNumbers];

  for (const hex of numberableHexes) {
    // Try each number, preferring ones that don't create adjacent 6/8
    let placed = false;

    for (let i = 0; i < numbersToPlace.length; i++) {
      const num = numbersToPlace[i];
      if (
        num !== undefined &&
        !hasAdjacentHighNumbers(hexMap, hex.coord, num)
      ) {
        hex.diceNumber = num;
        numbersToPlace.splice(i, 1);
        placed = true;
        break;
      }
    }

    // If no good placement found, just use the first available
    if (!placed && numbersToPlace.length > 0) {
      hex.diceNumber = numbersToPlace.shift()!;
    }
  }
}

// =============================================================================
// Board Generation
// =============================================================================

/**
 * Generate a standard 4-player board (radius 2, 19 hexes)
 */
export function generateStandardBoard(): SettlersBoardState {
  const hexCoords = generateHexGrid(2);
  const terrains = shuffle([...STANDARD_TERRAIN]);

  const hexes: SettlersHexTile[] = hexCoords.map((coord, i) => ({
    coord,
    terrain: terrains[i]!,
    diceNumber: null,
    hasDustStorm: false,
  }));

  // Place numbers (excluding desert)
  const numbers = [...STANDARD_NUMBERS];
  placeNumbers(hexes, numbers);

  // Find the desert hex and place the dust storm there
  const desertHex = hexes.find((h) => h.terrain === "barren_crater");
  const dustStorm: DustStorm = {
    hex: desertHex?.coord || { q: 0, r: 0 },
  };

  if (desertHex) {
    desertHex.hasDustStorm = true;
  }

  return {
    hexes,
    tradingPosts: STANDARD_TRADING_POSTS,
    outposts: [],
    domes: [],
    tubes: [],
    dustStorm,
  };
}

/**
 * Generate an extended 5-6 player board (radius 3, 30+ hexes)
 */
export function generateExtendedBoard(): SettlersBoardState {
  const hexCoords = generateHexGrid(3);
  // Remove some edge hexes to get closer to 30
  const filteredCoords = hexCoords
    .filter((coord) => {
      // Keep all hexes within distance 2 from center
      // and a selection of edge hexes
      const dist = Math.max(
        Math.abs(coord.q),
        Math.abs(coord.r),
        Math.abs(-coord.q - coord.r),
      );
      return dist <= 3;
    })
    .slice(0, 30); // Take first 30 hexes

  const terrains = shuffle([...EXTENDED_TERRAIN]);

  const hexes: SettlersHexTile[] = filteredCoords.map((coord, i) => ({
    coord,
    terrain: terrains[i] || "barren_crater",
    diceNumber: null,
    hasDustStorm: false,
  }));

  // Place numbers (excluding deserts)
  const desertCount = hexes.filter((h) => h.terrain === "barren_crater").length;
  const numbers = EXTENDED_NUMBERS.slice(0, hexes.length - desertCount);
  placeNumbers(hexes, numbers);

  // Find a desert hex and place the dust storm there
  const desertHex = hexes.find((h) => h.terrain === "barren_crater");
  const dustStorm: DustStorm = {
    hex: desertHex?.coord || { q: 0, r: 0 },
  };

  if (desertHex) {
    desertHex.hasDustStorm = true;
  }

  // Extended trading posts (more ports for bigger board)
  const extendedTradingPosts: TradingPost[] = [
    ...STANDARD_TRADING_POSTS,
    { vertex: { hex: { q: -2, r: 2 }, direction: "S" }, type: "3:1" },
    { vertex: { hex: { q: 2, r: 0 }, direction: "SE" }, type: "3:1" },
  ];

  return {
    hexes,
    tradingPosts: extendedTradingPosts,
    outposts: [],
    domes: [],
    tubes: [],
    dustStorm,
  };
}

/**
 * Generate a board based on player count
 */
export function generateBoard(playerCount: number): SettlersBoardState {
  if (playerCount <= 4) {
    return generateStandardBoard();
  }
  return generateExtendedBoard();
}

// =============================================================================
// Predefined Board Layouts
// =============================================================================

/**
 * Generate the beginner-friendly fixed board layout
 */
export function generateBeginnerBoard(): SettlersBoardState {
  // Fixed layout for consistent beginner experience
  const hexes: SettlersHexTile[] = [
    // Center
    {
      coord: { q: 0, r: 0 },
      terrain: "barren_crater",
      diceNumber: null,
      hasDustStorm: true,
    },

    // Inner ring
    {
      coord: { q: 0, r: -1 },
      terrain: "ice_caps",
      diceNumber: 4,
      hasDustStorm: false,
    },
    {
      coord: { q: 1, r: -1 },
      terrain: "oxygen_farms",
      diceNumber: 3,
      hasDustStorm: false,
    },
    {
      coord: { q: 1, r: 0 },
      terrain: "mineral_deposits",
      diceNumber: 9,
      hasDustStorm: false,
    },
    {
      coord: { q: 0, r: 1 },
      terrain: "solar_fields",
      diceNumber: 5,
      hasDustStorm: false,
    },
    {
      coord: { q: -1, r: 1 },
      terrain: "methane_vents",
      diceNumber: 8,
      hasDustStorm: false,
    },
    {
      coord: { q: -1, r: 0 },
      terrain: "oxygen_farms",
      diceNumber: 10,
      hasDustStorm: false,
    },

    // Outer ring
    {
      coord: { q: 0, r: -2 },
      terrain: "methane_vents",
      diceNumber: 3,
      hasDustStorm: false,
    },
    {
      coord: { q: 1, r: -2 },
      terrain: "mineral_deposits",
      diceNumber: 6,
      hasDustStorm: false,
    },
    {
      coord: { q: 2, r: -2 },
      terrain: "ice_caps",
      diceNumber: 11,
      hasDustStorm: false,
    },
    {
      coord: { q: 2, r: -1 },
      terrain: "solar_fields",
      diceNumber: 4,
      hasDustStorm: false,
    },
    {
      coord: { q: 2, r: 0 },
      terrain: "oxygen_farms",
      diceNumber: 6,
      hasDustStorm: false,
    },
    {
      coord: { q: 1, r: 1 },
      terrain: "ice_caps",
      diceNumber: 9,
      hasDustStorm: false,
    },
    {
      coord: { q: 0, r: 2 },
      terrain: "mineral_deposits",
      diceNumber: 10,
      hasDustStorm: false,
    },
    {
      coord: { q: -1, r: 2 },
      terrain: "methane_vents",
      diceNumber: 5,
      hasDustStorm: false,
    },
    {
      coord: { q: -2, r: 2 },
      terrain: "oxygen_farms",
      diceNumber: 2,
      hasDustStorm: false,
    },
    {
      coord: { q: -2, r: 1 },
      terrain: "ice_caps",
      diceNumber: 8,
      hasDustStorm: false,
    },
    {
      coord: { q: -2, r: 0 },
      terrain: "solar_fields",
      diceNumber: 11,
      hasDustStorm: false,
    },
    {
      coord: { q: -1, r: -1 },
      terrain: "mineral_deposits",
      diceNumber: 12,
      hasDustStorm: false,
    },
  ];

  const dustStorm: DustStorm = {
    hex: { q: 0, r: 0 },
  };

  return {
    hexes,
    tradingPosts: STANDARD_TRADING_POSTS,
    outposts: [],
    domes: [],
    tubes: [],
    dustStorm,
  };
}

/**
 * Get board by map ID
 */
export function getBoardByMapId(
  mapId: string,
  playerCount: number,
): SettlersBoardState {
  switch (mapId) {
    case "beginner":
      return generateBeginnerBoard();
    case "standard_mars":
      return generateStandardBoard();
    case "expanded_mars":
      return generateExtendedBoard();
    default:
      return generateBoard(playerCount);
  }
}
