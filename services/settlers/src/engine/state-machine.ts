// State Machine for Settlers of Mars
// Manages game phase transitions

import type { SettlersGamePhase, SettlersGameState } from "@commune/types";
import { SETTLERS_CONSTANTS } from "@commune/types";
import { mustDiscard, getTotalResources } from "./dice";

// =============================================================================
// Phase Transition Rules
// =============================================================================

/**
 * Valid phase transitions
 */
const PHASE_TRANSITIONS: Record<SettlersGamePhase, SettlersGamePhase[]> = {
  setup_initial_placement: ["turn_start", "game_over"],
  turn_start: ["roll_dice"],
  roll_dice: ["dust_storm_discard", "dust_storm_move", "resource_collection"],
  dust_storm_discard: ["dust_storm_move"],
  dust_storm_move: ["resource_collection", "trading", "building"],
  resource_collection: ["trading", "building", "turn_end"],
  trading: ["building", "turn_end"],
  building: ["trading", "turn_end", "special_build"],
  special_build: ["turn_end"],
  turn_end: ["turn_start", "game_over"],
  game_over: [],
};

/**
 * Check if a phase transition is valid
 */
export function canTransitionTo(
  from: SettlersGamePhase,
  to: SettlersGamePhase,
): boolean {
  return PHASE_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Get valid next phases from current phase
 */
export function getValidNextPhases(
  phase: SettlersGamePhase,
): SettlersGamePhase[] {
  return PHASE_TRANSITIONS[phase] || [];
}

// =============================================================================
// Phase Determination
// =============================================================================

/**
 * Determine the next phase after dice roll
 */
export function getPhaseAfterDiceRoll(
  state: SettlersGameState,
  diceTotal: number,
): SettlersGamePhase {
  if (diceTotal === 7) {
    // Check if any player needs to discard
    const needsDiscard = state.players.some(
      (p) =>
        getTotalResources(p.resources) > SETTLERS_CONSTANTS.DISCARD_THRESHOLD,
    );

    if (needsDiscard) {
      return "dust_storm_discard";
    }

    return "dust_storm_move";
  }

  return "resource_collection";
}

/**
 * Check if discard phase is complete
 */
export function isDiscardPhaseComplete(state: SettlersGameState): boolean {
  // All players with > 7 resources must have discarded
  return !state.players.some((p) => mustDiscard(p.resources));
}

/**
 * Determine the next phase after resource collection
 */
export function getPhaseAfterResourceCollection(
  state: SettlersGameState,
): SettlersGamePhase {
  // Go to trading phase (player can choose to trade or build)
  return "trading";
}

/**
 * Check if game is in setup phase
 */
export function isSetupPhase(phase: SettlersGamePhase): boolean {
  return phase === "setup_initial_placement";
}

/**
 * Check if it's the active player's turn to act
 */
export function isActivePlayerPhase(phase: SettlersGamePhase): boolean {
  return [
    "roll_dice",
    "dust_storm_move",
    "trading",
    "building",
    "turn_end",
  ].includes(phase);
}

/**
 * Check if trading is allowed in current phase
 */
export function canTrade(phase: SettlersGamePhase): boolean {
  return phase === "trading" || phase === "building";
}

/**
 * Check if building is allowed in current phase
 */
export function canBuild(phase: SettlersGamePhase): boolean {
  return phase === "building" || phase === "special_build";
}

// =============================================================================
// Setup Phase Logic
// =============================================================================

/**
 * Get the next player in setup phase (snake draft order)
 */
export function getNextSetupPlayer(state: SettlersGameState): {
  playerId: string;
  round: 1 | 2;
  direction: "forward" | "reverse";
} | null {
  if (!state.setupState) {
    return null;
  }

  const { round, direction, currentPlayerIndex } = state.setupState;
  const playerCount = state.players.length;

  let nextIndex: number;
  let nextRound = round;
  let nextDirection = direction;

  if (direction === "forward") {
    nextIndex = currentPlayerIndex + 1;
    if (nextIndex >= playerCount) {
      // End of first round, start reverse
      nextIndex = playerCount - 1;
      nextRound = 2;
      nextDirection = "reverse";
    }
  } else {
    nextIndex = currentPlayerIndex - 1;
    if (nextIndex < 0) {
      // Setup complete
      return null;
    }
  }

  return {
    playerId: state.turnOrder[nextIndex]!,
    round: nextRound,
    direction: nextDirection,
  };
}

/**
 * Check if setup phase is complete
 */
export function isSetupComplete(state: SettlersGameState): boolean {
  if (!state.setupState) {
    return true;
  }

  // Each player should have 2 outposts and 2 tubes
  const playerCount = state.players.length;
  const expectedOutposts = playerCount * 2;
  const expectedTubes = playerCount * 2;

  return (
    state.board.outposts.length >= expectedOutposts &&
    state.board.tubes.length >= expectedTubes
  );
}

/**
 * Initialize setup state for a new game
 */
export function createSetupState(): {
  round: 1 | 2;
  direction: "forward" | "reverse";
  currentPlayerIndex: number;
  placedOutpost: boolean;
  placedTube: boolean;
} {
  return {
    round: 1,
    direction: "forward",
    currentPlayerIndex: 0,
    placedOutpost: false,
    placedTube: false,
  };
}

// =============================================================================
// Special Build Phase (5-6 player variant)
// =============================================================================

/**
 * Get players who can build during special build phase
 * (all players except the active player)
 */
export function getSpecialBuildPlayers(state: SettlersGameState): string[] {
  if (!state.settings.enableSpecialBuild) {
    return [];
  }

  return state.turnOrder.filter((id) => id !== state.activePlayerId);
}

/**
 * Check if special build phase should be triggered
 */
export function shouldTriggerSpecialBuild(state: SettlersGameState): boolean {
  return (
    state.settings.enableSpecialBuild &&
    state.phase === "building" &&
    state.players.length > 4
  );
}

// =============================================================================
// Turn Transition
// =============================================================================

/**
 * Get the next player in turn order
 */
export function getNextPlayer(state: SettlersGameState): string {
  const currentIndex = state.turnOrder.indexOf(state.activePlayerId);
  const nextIndex = (currentIndex + 1) % state.turnOrder.length;
  return state.turnOrder[nextIndex]!;
}

/**
 * Initialize turn order (random)
 */
export function initializeTurnOrder(playerIds: string[]): string[] {
  // Fisher-Yates shuffle
  const order = [...playerIds];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
