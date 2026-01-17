// Tech Deck Storage for Settlers of Mars
// Centralized storage to avoid circular dependencies

import type { TechCard } from '@commune/types';

/**
 * Tech deck storage - maps gameId to the deck of cards
 */
const techDecks: Map<string, TechCard[]> = new Map();

/**
 * Get the tech deck for a game
 */
export function getTechDeck(gameId: string): TechCard[] | undefined {
  return techDecks.get(gameId);
}

/**
 * Set the tech deck for a game
 */
export function setTechDeck(gameId: string, deck: TechCard[]): void {
  techDecks.set(gameId, deck);
}

/**
 * Check if a tech deck exists for a game
 */
export function hasTechDeck(gameId: string): boolean {
  return techDecks.has(gameId);
}

/**
 * Clean up tech deck for a game (call when game ends or is removed)
 */
export function cleanupTechDeck(gameId: string): void {
  techDecks.delete(gameId);
}
