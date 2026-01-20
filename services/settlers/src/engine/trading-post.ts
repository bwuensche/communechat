// Trading Post for Settlers of Mars
// Handles bank trades and port (trading post) trades

import type {
  SettlersGameState,
  SettlersResourceHand,
  SettlersResourceType,
  TradingPostType,
  VertexCoord,
} from "@commune/types";
import { SETTLERS_CONSTANTS, TRADING_POST_CONFIG } from "@commune/types";
import { hasResources, deductResources, addResources } from "./dice";
import { vertexEquals, getHexesAtVertex } from "./hex-math";

// =============================================================================
// Types
// =============================================================================

export interface BankTradeResult {
  success: boolean;
  error?: string;
}

// =============================================================================
// Trade Ratio Calculation
// =============================================================================

/**
 * Get the best trade ratio a player has for a specific resource
 */
export function getPlayerTradeRatio(
  state: SettlersGameState,
  playerId: string,
  resource: SettlersResourceType,
): number {
  let bestRatio: number = SETTLERS_CONSTANTS.DEFAULT_TRADE_RATIO; // Default 4:1

  // Check all trading posts the player has access to
  const playerTradingPosts = getPlayerTradingPosts(state, playerId);

  for (const postType of playerTradingPosts) {
    const config = TRADING_POST_CONFIG[postType];

    // 3:1 general port
    if (postType === "3:1" && config.ratio < bestRatio) {
      bestRatio = config.ratio;
    }

    // 2:1 specific resource port
    if (config.resource === resource && config.ratio < bestRatio) {
      bestRatio = config.ratio;
    }
  }

  return bestRatio;
}

/**
 * Get all trading post types a player has access to
 */
export function getPlayerTradingPosts(
  state: SettlersGameState,
  playerId: string,
): TradingPostType[] {
  const accessiblePorts: Set<TradingPostType> = new Set();

  // Get all vertices where player has structures
  const playerVertices: VertexCoord[] = [];

  for (const outpost of state.board.outposts) {
    if (outpost.ownerId === playerId) {
      playerVertices.push(outpost.vertex);
    }
  }

  for (const dome of state.board.domes) {
    if (dome.ownerId === playerId) {
      playerVertices.push(dome.vertex);
    }
  }

  // Check which trading posts the player is adjacent to
  for (const tradingPost of state.board.tradingPosts) {
    for (const playerVertex of playerVertices) {
      if (vertexEquals(tradingPost.vertex, playerVertex)) {
        accessiblePorts.add(tradingPost.type);
      }
    }
  }

  return Array.from(accessiblePorts);
}

/**
 * Get trade ratios for all resources for a player
 */
export function getAllTradeRatios(
  state: SettlersGameState,
  playerId: string,
): Record<SettlersResourceType, number> {
  const resources: SettlersResourceType[] = [
    "water",
    "energy",
    "minerals",
    "oxygen",
    "carbon",
  ];

  const ratios: Record<SettlersResourceType, number> = {} as Record<
    SettlersResourceType,
    number
  >;

  for (const resource of resources) {
    ratios[resource] = getPlayerTradeRatio(state, playerId, resource);
  }

  return ratios;
}

// =============================================================================
// Bank Trading
// =============================================================================

/**
 * Validate a bank trade
 */
export function validateBankTrade(
  state: SettlersGameState,
  playerId: string,
  giving: Partial<SettlersResourceHand>,
  receiving: Partial<SettlersResourceHand>,
): BankTradeResult {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: "Player not found" };
  }

  // Check player has the resources to give
  if (!hasResources(player.resources, giving)) {
    return { success: false, error: "You do not have the resources to trade" };
  }

  // Calculate total resources being given and received
  const totalGiving = Object.values(giving).reduce(
    (sum, n) => sum + (n || 0),
    0,
  );
  const totalReceiving = Object.values(receiving).reduce(
    (sum, n) => sum + (n || 0),
    0,
  );

  if (totalGiving === 0 || totalReceiving === 0) {
    return { success: false, error: "Trade cannot be empty" };
  }

  // Validate trade ratios
  // For each resource being given, check the ratio
  for (const [resourceStr, amount] of Object.entries(giving)) {
    if (!amount || amount === 0) continue;

    const resource = resourceStr as SettlersResourceType;
    const ratio = getPlayerTradeRatio(state, playerId, resource);

    // Amount must be a multiple of the ratio
    if (amount % ratio !== 0) {
      return {
        success: false,
        error: `Must trade ${resource} in multiples of ${ratio}`,
      };
    }
  }

  // Calculate expected receiving based on ratios
  let expectedReceiving = 0;
  for (const [resourceStr, amount] of Object.entries(giving)) {
    if (!amount || amount === 0) continue;

    const resource = resourceStr as SettlersResourceType;
    const ratio = getPlayerTradeRatio(state, playerId, resource);
    expectedReceiving += amount / ratio;
  }

  if (totalReceiving !== expectedReceiving) {
    return {
      success: false,
      error: `Invalid trade ratio. Expected to receive ${expectedReceiving} resources`,
    };
  }

  // Can only receive 1 type of resource per trade (standard rule)
  const receivingTypes = Object.entries(receiving).filter(
    ([_, n]) => n && n > 0,
  );
  if (receivingTypes.length > 1) {
    return {
      success: false,
      error: "Can only receive one type of resource per bank trade",
    };
  }

  return { success: true };
}

/**
 * Execute a bank trade
 */
export function executeBankTrade(
  state: SettlersGameState,
  playerId: string,
  giving: Partial<SettlersResourceHand>,
  receiving: Partial<SettlersResourceHand>,
): BankTradeResult {
  // Validate first
  const validation = validateBankTrade(state, playerId, giving, receiving);
  if (!validation.success) {
    return validation;
  }

  const player = state.players.find((p) => p.id === playerId)!;

  // Execute the trade
  deductResources(player.resources, giving);
  addResources(player.resources, receiving);

  return { success: true };
}

// =============================================================================
// Trade Helpers
// =============================================================================

/**
 * Calculate how many of a resource the player can trade for another
 */
export function calculateMaxTrade(
  state: SettlersGameState,
  playerId: string,
  givingResource: SettlersResourceType,
  receivingResource: SettlersResourceType,
): { canTrade: boolean; maxGive: number; maxReceive: number } {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { canTrade: false, maxGive: 0, maxReceive: 0 };
  }

  const ratio = getPlayerTradeRatio(state, playerId, givingResource);
  const available = player.resources[givingResource];

  // How many complete trades can we make?
  const completeTrades = Math.floor(available / ratio);

  return {
    canTrade: completeTrades > 0,
    maxGive: completeTrades * ratio,
    maxReceive: completeTrades,
  };
}

/**
 * Get all possible bank trades a player can make
 */
export function getPossibleBankTrades(
  state: SettlersGameState,
  playerId: string,
): Array<{
  give: { resource: SettlersResourceType; amount: number };
  receive: { resource: SettlersResourceType; amount: number };
}> {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];

  const resources: SettlersResourceType[] = [
    "water",
    "energy",
    "minerals",
    "oxygen",
    "carbon",
  ];
  const trades: Array<{
    give: { resource: SettlersResourceType; amount: number };
    receive: { resource: SettlersResourceType; amount: number };
  }> = [];

  for (const giveResource of resources) {
    const ratio = getPlayerTradeRatio(state, playerId, giveResource);
    const available = player.resources[giveResource];

    if (available >= ratio) {
      for (const receiveResource of resources) {
        if (receiveResource !== giveResource) {
          trades.push({
            give: { resource: giveResource, amount: ratio },
            receive: { resource: receiveResource, amount: 1 },
          });
        }
      }
    }
  }

  return trades;
}

/**
 * Format a trading post type for display
 */
export function formatTradingPostType(type: TradingPostType): string {
  const config = TRADING_POST_CONFIG[type];
  return config.label;
}
