// Trade Manager for Settlers of Mars
// Handles player-to-player trading

import type {
  SettlersGameState,
  SettlersResourceHand,
  SettlersResourceType,
  TradeOffer,
} from '@commune/types';
import { hasResources, deductResources, addResources } from './dice';

// =============================================================================
// Types
// =============================================================================

export interface TradeResult {
  success: boolean;
  error?: string;
  trade?: TradeOffer;
}

// =============================================================================
// Trade Offer Management
// =============================================================================

/**
 * Create a new trade offer
 */
export function createTradeOffer(
  state: SettlersGameState,
  fromPlayerId: string,
  offering: Partial<SettlersResourceHand>,
  requesting: Partial<SettlersResourceHand>
): TradeResult {
  const fromPlayer = state.players.find((p) => p.id === fromPlayerId);
  if (!fromPlayer) {
    return { success: false, error: 'Player not found' };
  }

  // Validate player has the resources they're offering
  if (!hasResources(fromPlayer.resources, offering)) {
    return { success: false, error: 'You do not have the resources you are offering' };
  }

  // Validate the offer isn't empty
  const offeringTotal = Object.values(offering).reduce((sum, n) => sum + (n || 0), 0);
  const requestingTotal = Object.values(requesting).reduce((sum, n) => sum + (n || 0), 0);

  if (offeringTotal === 0 && requestingTotal === 0) {
    return { success: false, error: 'Trade offer cannot be empty' };
  }

  // Create the trade offer
  const trade: TradeOffer = {
    id: crypto.randomUUID(),
    fromPlayerId,
    offering,
    requesting,
    responses: {},
    status: 'open',
    createdAt: Date.now(),
  };

  // Initialize responses for all other players
  for (const player of state.players) {
    if (player.id !== fromPlayerId) {
      trade.responses[player.id] = 'pending';
    }
  }

  return { success: true, trade };
}

/**
 * Respond to a trade offer
 */
export function respondToTrade(
  state: SettlersGameState,
  trade: TradeOffer,
  responderId: string,
  accept: boolean
): TradeResult {
  if (trade.status !== 'open') {
    return { success: false, error: 'Trade is no longer open' };
  }

  if (responderId === trade.fromPlayerId) {
    return { success: false, error: 'Cannot respond to your own trade' };
  }

  if (!(responderId in trade.responses)) {
    return { success: false, error: 'You are not part of this trade' };
  }

  const responder = state.players.find((p) => p.id === responderId);
  if (!responder) {
    return { success: false, error: 'Responder not found' };
  }

  if (accept) {
    // Check if responder has the requested resources
    if (!hasResources(responder.resources, trade.requesting)) {
      return { success: false, error: 'You do not have the requested resources' };
    }
    trade.responses[responderId] = 'accepted';
  } else {
    trade.responses[responderId] = 'rejected';
  }

  return { success: true, trade };
}

/**
 * Complete a trade with an accepting player
 */
export function completeTrade(
  state: SettlersGameState,
  trade: TradeOffer,
  acceptingPlayerId: string
): TradeResult {
  if (trade.status !== 'open') {
    return { success: false, error: 'Trade is no longer open' };
  }

  if (trade.responses[acceptingPlayerId] !== 'accepted') {
    return { success: false, error: 'This player has not accepted the trade' };
  }

  const fromPlayer = state.players.find((p) => p.id === trade.fromPlayerId);
  const toPlayer = state.players.find((p) => p.id === acceptingPlayerId);

  if (!fromPlayer || !toPlayer) {
    return { success: false, error: 'Players not found' };
  }

  // Verify both players still have the resources
  if (!hasResources(fromPlayer.resources, trade.offering)) {
    return { success: false, error: 'Offering player no longer has the resources' };
  }

  if (!hasResources(toPlayer.resources, trade.requesting)) {
    return { success: false, error: 'Accepting player no longer has the resources' };
  }

  // Execute the trade
  deductResources(fromPlayer.resources, trade.offering);
  addResources(fromPlayer.resources, trade.requesting);

  deductResources(toPlayer.resources, trade.requesting);
  addResources(toPlayer.resources, trade.offering);

  trade.status = 'completed';

  return { success: true, trade };
}

/**
 * Cancel a trade offer
 */
export function cancelTrade(trade: TradeOffer, playerId: string): TradeResult {
  if (trade.status !== 'open') {
    return { success: false, error: 'Trade is no longer open' };
  }

  if (trade.fromPlayerId !== playerId) {
    return { success: false, error: 'Only the trade creator can cancel' };
  }

  trade.status = 'cancelled';

  return { success: true, trade };
}

// =============================================================================
// Trade Validation
// =============================================================================

/**
 * Get players who have accepted a trade
 */
export function getAcceptingPlayers(trade: TradeOffer): string[] {
  return Object.entries(trade.responses)
    .filter(([_, response]) => response === 'accepted')
    .map(([playerId]) => playerId);
}

/**
 * Check if all players have responded to a trade
 */
export function allPlayersResponded(trade: TradeOffer): boolean {
  return Object.values(trade.responses).every((r) => r !== 'pending');
}

/**
 * Get players who can accept a trade (have the resources)
 */
export function getEligibleTradePartners(
  state: SettlersGameState,
  trade: TradeOffer
): string[] {
  return state.players
    .filter((p) => p.id !== trade.fromPlayerId)
    .filter((p) => hasResources(p.resources, trade.requesting))
    .map((p) => p.id);
}

// =============================================================================
// Counter Offers (Optional Enhancement)
// =============================================================================

/**
 * Create a counter offer to an existing trade
 */
export function createCounterOffer(
  state: SettlersGameState,
  originalTrade: TradeOffer,
  counterPlayerId: string,
  newOffering: Partial<SettlersResourceHand>,
  newRequesting: Partial<SettlersResourceHand>
): TradeResult {
  // Cancel the original trade
  originalTrade.status = 'cancelled';

  // Create a new trade from the counter-offering player
  return createTradeOffer(state, counterPlayerId, newOffering, newRequesting);
}

// =============================================================================
// Trade History (for stats)
// =============================================================================

export interface TradeStats {
  tradesProposed: number;
  tradesCompleted: number;
  tradesRejected: number;
  resourcesTraded: number;
}

/**
 * Calculate trade statistics for a player
 * (Would need to track trade history in game state)
 */
export function calculateTradeStats(
  _state: SettlersGameState,
  _playerId: string
): TradeStats {
  // This would require tracking trade history
  // For now, return empty stats
  return {
    tradesProposed: 0,
    tradesCompleted: 0,
    tradesRejected: 0,
    resourcesTraded: 0,
  };
}
