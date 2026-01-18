// Dice Rolling and Resource Distribution for Settlers of Mars

import type {
  SettlersGameState,
  SettlersResourceHand,
  SettlersResourceType,
  HexCoord,
} from "@commune/types";
import {
  TERRAIN_CONFIG,
  EMPTY_RESOURCE_HAND,
  SETTLERS_CONSTANTS,
} from "@commune/types";
import { hexEquals, vertexEquals, getHexesAtVertex } from "./hex-math";

// =============================================================================
// Dice Rolling
// =============================================================================

/**
 * Roll two six-sided dice
 */
export function rollDice(): [number, number] {
  const die1 = Math.floor(Math.random() * 6) + 1;
  const die2 = Math.floor(Math.random() * 6) + 1;
  return [die1, die2];
}

/**
 * Get the total of a dice roll
 */
export function getDiceTotal(dice: [number, number]): number {
  return dice[0] + dice[1];
}

// =============================================================================
// Resource Distribution
// =============================================================================

/**
 * Calculate resource distribution for a dice roll
 * Returns a map of playerId -> resources gained
 */
export function calculateResourceDistribution(
  state: SettlersGameState,
  diceTotal: number,
): Record<string, Partial<SettlersResourceHand>> {
  const distribution: Record<string, Partial<SettlersResourceHand>> = {};

  // Find all hexes with this dice number that aren't blocked by dust storm
  const producingHexes = state.board.hexes.filter(
    (hex) => hex.diceNumber === diceTotal && !hex.hasDustStorm,
  );

  // For each producing hex, find structures on its vertices
  for (const hex of producingHexes) {
    const resource = TERRAIN_CONFIG[hex.terrain].resource;
    if (!resource) continue; // Desert produces nothing

    // Check outposts (1 resource each)
    for (const outpost of state.board.outposts) {
      const touchingHexes = getHexesAtVertex(outpost.vertex);
      if (touchingHexes.some((h) => hexEquals(h, hex.coord))) {
        addResource(distribution, outpost.ownerId, resource, 1);
      }
    }

    // Check domes (2 resources each)
    for (const dome of state.board.domes) {
      const touchingHexes = getHexesAtVertex(dome.vertex);
      if (touchingHexes.some((h) => hexEquals(h, hex.coord))) {
        addResource(distribution, dome.ownerId, resource, 2);
      }
    }
  }

  return distribution;
}

/**
 * Helper to add resources to distribution map
 */
function addResource(
  distribution: Record<string, Partial<SettlersResourceHand>>,
  playerId: string,
  resource: SettlersResourceType,
  amount: number,
): void {
  if (!distribution[playerId]) {
    distribution[playerId] = {};
  }
  distribution[playerId][resource] =
    (distribution[playerId][resource] || 0) + amount;
}

/**
 * Apply resource distribution to game state
 */
export function applyResourceDistribution(
  state: SettlersGameState,
  distribution: Record<string, Partial<SettlersResourceHand>>,
): void {
  for (const [playerId, resources] of Object.entries(distribution)) {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) continue;

    for (const [resource, amount] of Object.entries(resources)) {
      const resourceKey = resource as SettlersResourceType;
      player.resources[resourceKey] += amount || 0;
    }
  }
}

// =============================================================================
// Initial Placement Resource Distribution
// =============================================================================

/**
 * Give starting resources for second outpost placement
 * Player receives one of each resource from adjacent hexes
 */
export function getSecondOutpostResources(
  state: SettlersGameState,
  playerId: string,
): Partial<SettlersResourceHand> {
  const resources: Partial<SettlersResourceHand> = {};

  // Find the player's most recently placed outpost (should be the second one)
  const playerOutposts = state.board.outposts.filter(
    (o) => o.ownerId === playerId,
  );
  if (playerOutposts.length !== 2) {
    return resources;
  }

  const secondOutpost = playerOutposts[1]!;
  const touchingHexes = getHexesAtVertex(secondOutpost.vertex);

  for (const hexCoord of touchingHexes) {
    const hex = state.board.hexes.find((h) => hexEquals(h.coord, hexCoord));
    if (!hex) continue;

    const resource = TERRAIN_CONFIG[hex.terrain].resource;
    if (resource) {
      resources[resource] = (resources[resource] || 0) + 1;
    }
  }

  return resources;
}

// =============================================================================
// Resource Hand Utilities
// =============================================================================

/**
 * Get total resources in a hand
 */
export function getTotalResources(hand: SettlersResourceHand): number {
  return hand.water + hand.energy + hand.minerals + hand.oxygen + hand.carbon;
}

/**
 * Check if a player has enough resources
 */
export function hasResources(
  hand: SettlersResourceHand,
  cost: Partial<SettlersResourceHand>,
): boolean {
  for (const [resource, amount] of Object.entries(cost)) {
    const resourceKey = resource as SettlersResourceType;
    if ((hand[resourceKey] || 0) < (amount || 0)) {
      return false;
    }
  }
  return true;
}

/**
 * Deduct resources from a hand
 */
export function deductResources(
  hand: SettlersResourceHand,
  cost: Partial<SettlersResourceHand>,
): void {
  for (const [resource, amount] of Object.entries(cost)) {
    const resourceKey = resource as SettlersResourceType;
    hand[resourceKey] -= amount || 0;
  }
}

/**
 * Add resources to a hand
 */
export function addResources(
  hand: SettlersResourceHand,
  resources: Partial<SettlersResourceHand>,
): void {
  for (const [resource, amount] of Object.entries(resources)) {
    const resourceKey = resource as SettlersResourceType;
    hand[resourceKey] += amount || 0;
  }
}

/**
 * Create an empty resource hand
 */
export function createEmptyHand(): SettlersResourceHand {
  return { ...EMPTY_RESOURCE_HAND };
}

/**
 * Check if player must discard (more than 7 cards on a 7 roll)
 */
export function mustDiscard(hand: SettlersResourceHand): boolean {
  return getTotalResources(hand) > SETTLERS_CONSTANTS.DISCARD_THRESHOLD;
}

/**
 * Calculate how many resources must be discarded
 */
export function getDiscardCount(hand: SettlersResourceHand): number {
  const total = getTotalResources(hand);
  if (total <= SETTLERS_CONSTANTS.DISCARD_THRESHOLD) {
    return 0;
  }
  return Math.floor(total / 2);
}

/**
 * Validate a discard selection
 */
export function validateDiscard(
  hand: SettlersResourceHand,
  discard: Partial<SettlersResourceHand>,
): { valid: boolean; error?: string } {
  // Check that discard doesn't exceed what player has
  for (const [resource, amount] of Object.entries(discard)) {
    const resourceKey = resource as SettlersResourceType;
    if ((amount || 0) > hand[resourceKey]) {
      return {
        valid: false,
        error: `Cannot discard ${amount} ${resource}, only have ${hand[resourceKey]}`,
      };
    }
  }

  // Check that discard is the correct amount
  const discardTotal = Object.values(discard).reduce(
    (sum, n) => sum + (n || 0),
    0,
  );
  const required = getDiscardCount(hand);

  if (discardTotal !== required) {
    return {
      valid: false,
      error: `Must discard exactly ${required} resources, trying to discard ${discardTotal}`,
    };
  }

  return { valid: true };
}

// =============================================================================
// Stealing
// =============================================================================

/**
 * Steal a random resource from a player
 */
export function stealRandomResource(
  from: SettlersResourceHand,
): SettlersResourceType | null {
  const resources: SettlersResourceType[] = [];

  // Build array of available resources
  for (const [resource, amount] of Object.entries(from)) {
    const resourceKey = resource as SettlersResourceType;
    for (let i = 0; i < amount; i++) {
      resources.push(resourceKey);
    }
  }

  if (resources.length === 0) {
    return null;
  }

  // Pick random resource
  const index = Math.floor(Math.random() * resources.length);
  const stolen = resources[index]!;

  // Remove from source
  from[stolen]--;

  return stolen;
}
