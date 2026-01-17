// Helper utilities for Settlers of Mars game engine
// Reduces code duplication across engine modules

import type { SettlersGameState, SettlersPlayerState } from '@commune/types';

/**
 * Find a player by ID in the game state.
 * @returns The player if found, undefined otherwise
 */
export function findPlayer(
  state: SettlersGameState,
  playerId: string
): SettlersPlayerState | undefined {
  return state.players.find((p) => p.id === playerId);
}

/**
 * Get a player by ID, throwing an error if not found.
 * Use when the player is expected to exist.
 */
export function getPlayer(
  state: SettlersGameState,
  playerId: string
): SettlersPlayerState {
  const player = findPlayer(state, playerId);
  if (!player) {
    throw new Error(`Player not found: ${playerId}`);
  }
  return player;
}

/**
 * Check if a player exists in the game state.
 */
export function playerExists(
  state: SettlersGameState,
  playerId: string
): boolean {
  return state.players.some((p) => p.id === playerId);
}

/**
 * Get the active player in the game.
 */
export function getActivePlayer(state: SettlersGameState): SettlersPlayerState | undefined {
  return findPlayer(state, state.activePlayerId);
}

/**
 * Check if a player is the active player.
 */
export function isActivePlayer(state: SettlersGameState, playerId: string): boolean {
  return state.activePlayerId === playerId;
}
