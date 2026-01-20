// Technology Deck for Settlers of Mars
// Manages technology cards (development cards equivalent)

import type {
  SettlersGameState,
  TechCard,
  TechCardType,
  SettlersResourceType,
  TerraformTrackType,
} from "@commune/types";
import {
  TECH_CARD_CONFIG,
  TECH_CARD_COST,
  SETTLERS_CONSTANTS,
} from "@commune/types";
import { hasResources, deductResources, addResources } from "./dice";
import { advanceTrack } from "./terraforming";

// =============================================================================
// Deck Management
// =============================================================================

/**
 * Create a shuffled technology deck
 */
export function createTechDeck(): TechCard[] {
  const deck: TechCard[] = [];

  for (const [type, config] of Object.entries(TECH_CARD_CONFIG)) {
    const cardType = type as TechCardType;
    for (let i = 0; i < config.count; i++) {
      deck.push({
        id: crypto.randomUUID(),
        type: cardType,
        name: config.name,
        description: config.description,
        playedThisTurn: false,
      });
    }
  }

  // Shuffle using Fisher-Yates
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }

  return deck;
}

/**
 * Draw a card from the deck
 */
export function drawTechCard(deck: TechCard[]): TechCard | null {
  if (deck.length === 0) {
    return null;
  }
  return deck.pop() || null;
}

// =============================================================================
// Buying Tech Cards
// =============================================================================

export interface BuyTechCardResult {
  success: boolean;
  error?: string;
  card?: TechCard;
}

/**
 * Buy a technology card
 */
export function buyTechCard(
  state: SettlersGameState,
  playerId: string,
  deck: TechCard[],
): BuyTechCardResult {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: "Player not found" };
  }

  // Check resources
  if (!hasResources(player.resources, TECH_CARD_COST)) {
    return { success: false, error: "Insufficient resources" };
  }

  // Check deck
  if (deck.length === 0) {
    return { success: false, error: "No cards left in deck" };
  }

  // Deduct resources
  deductResources(player.resources, TECH_CARD_COST);

  // Draw card
  const card = drawTechCard(deck);
  if (!card) {
    return { success: false, error: "Failed to draw card" };
  }

  // Mark as bought this turn (can't play immediately except VP cards)
  card.playedThisTurn = true;

  // Add to player's hand
  player.techCards.push(card);

  // VP cards are revealed immediately and add to hidden VP
  if (card.type === "victory_point") {
    player.hiddenVictoryPoints += 1;
  }

  return { success: true, card };
}

// =============================================================================
// Playing Tech Cards
// =============================================================================

export interface PlayTechCardResult {
  success: boolean;
  error?: string;
  effect?: TechCardEffect;
}

export interface TechCardEffect {
  type: TechCardType;
  resourcesGained?: Partial<Record<SettlersResourceType, number>>;
  resourcesTaken?: Record<
    string,
    Partial<Record<SettlersResourceType, number>>
  >;
  terraformAdvanced?: TerraformTrackType;
  dustStormMoved?: boolean;
  freeTubes?: number;
}

/**
 * Validate that a tech card can be played
 */
function canPlayTechCard(
  state: SettlersGameState,
  playerId: string,
  cardId: string,
): { valid: boolean; card?: TechCard; error?: string } {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { valid: false, error: "Player not found" };
  }

  // Find the card
  const card = player.techCards.find((c) => c.id === cardId);
  if (!card) {
    return { valid: false, error: "Card not found" };
  }

  // Can't play cards bought this turn
  if (card.playedThisTurn) {
    return { valid: false, error: "Cannot play a card bought this turn" };
  }

  // VP cards are never "played" - they just count at end
  if (card.type === "victory_point") {
    return { valid: false, error: "Victory point cards cannot be played" };
  }

  return { valid: true, card };
}

/**
 * Play a pioneer card (move dust storm, steal resource)
 */
export function playPioneerCard(
  state: SettlersGameState,
  playerId: string,
  cardId: string,
): PlayTechCardResult {
  const validation = canPlayTechCard(state, playerId, cardId);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId)!;
  const card = validation.card!;

  // Remove card from hand
  player.techCards = player.techCards.filter((c) => c.id !== cardId);

  // Increment pioneer count
  player.playedPioneers += 1;

  // Check for largest army
  updateLargestArmy(state);

  // The actual dust storm movement is handled separately
  // This just marks the card as played
  return {
    success: true,
    effect: {
      type: "pioneer",
      dustStormMoved: true,
    },
  };
}

/**
 * Play a terraforming card
 */
export function playTerraformCard(
  state: SettlersGameState,
  playerId: string,
  cardId: string,
): PlayTechCardResult {
  const validation = canPlayTechCard(state, playerId, cardId);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId)!;
  const card = validation.card!;

  // Determine which track to advance
  let trackType: TerraformTrackType;
  switch (card.type) {
    case "terraform_temp":
      trackType = "temperature";
      break;
    case "terraform_oxygen":
      trackType = "oxygen";
      break;
    case "terraform_water":
      trackType = "water";
      break;
    default:
      return { success: false, error: "Invalid terraforming card" };
  }

  // Advance the track
  const result = advanceTrack(state, trackType, playerId);

  // Remove card from hand
  player.techCards = player.techCards.filter((c) => c.id !== cardId);

  return {
    success: true,
    effect: {
      type: card.type,
      terraformAdvanced: trackType,
    },
  };
}

/**
 * Play a monopoly card (take all of one resource from all players)
 */
export function playMonopolyCard(
  state: SettlersGameState,
  playerId: string,
  cardId: string,
  targetResource: SettlersResourceType,
): PlayTechCardResult {
  const validation = canPlayTechCard(state, playerId, cardId);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId)!;
  const card = validation.card!;

  if (card.type !== "monopoly") {
    return { success: false, error: "Not a monopoly card" };
  }

  // Take the resource from all other players
  const resourcesTaken: Record<
    string,
    Partial<Record<SettlersResourceType, number>>
  > = {};
  let totalTaken = 0;

  for (const otherPlayer of state.players) {
    if (otherPlayer.id === playerId) continue;

    const amount = otherPlayer.resources[targetResource];
    if (amount > 0) {
      otherPlayer.resources[targetResource] = 0;
      resourcesTaken[otherPlayer.id] = { [targetResource]: amount };
      totalTaken += amount;
    }
  }

  // Give resources to player
  player.resources[targetResource] += totalTaken;

  // Remove card from hand
  player.techCards = player.techCards.filter((c) => c.id !== cardId);

  return {
    success: true,
    effect: {
      type: "monopoly",
      resourcesGained: { [targetResource]: totalTaken },
      resourcesTaken,
    },
  };
}

/**
 * Play a year of plenty (supply drop) card (take 2 resources from bank)
 */
export function playYearOfPlentyCard(
  state: SettlersGameState,
  playerId: string,
  cardId: string,
  resources: [SettlersResourceType, SettlersResourceType],
): PlayTechCardResult {
  const validation = canPlayTechCard(state, playerId, cardId);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId)!;
  const card = validation.card!;

  if (card.type !== "year_of_plenty") {
    return { success: false, error: "Not a year of plenty card" };
  }

  // Give resources to player
  const resourcesGained: Partial<Record<SettlersResourceType, number>> = {};
  for (const resource of resources) {
    player.resources[resource] += 1;
    resourcesGained[resource] = (resourcesGained[resource] || 0) + 1;
  }

  // Remove card from hand
  player.techCards = player.techCards.filter((c) => c.id !== cardId);

  return {
    success: true,
    effect: {
      type: "year_of_plenty",
      resourcesGained,
    },
  };
}

/**
 * Play a road building (construction team) card (build 2 free tubes)
 */
export function playRoadBuildingCard(
  state: SettlersGameState,
  playerId: string,
  cardId: string,
): PlayTechCardResult {
  const validation = canPlayTechCard(state, playerId, cardId);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId)!;
  const card = validation.card!;

  if (card.type !== "road_building") {
    return { success: false, error: "Not a road building card" };
  }

  // Remove card from hand
  player.techCards = player.techCards.filter((c) => c.id !== cardId);

  // The actual tube placement is handled separately
  // This just marks that 2 free tubes can be built
  return {
    success: true,
    effect: {
      type: "road_building",
      freeTubes: 2,
    },
  };
}

// =============================================================================
// Largest Army
// =============================================================================

/**
 * Update largest army holder
 */
function updateLargestArmy(state: SettlersGameState): void {
  let largestCount = SETTLERS_CONSTANTS.LARGEST_ARMY_MIN - 1;
  let largestPlayerId: string | null = null;

  for (const player of state.players) {
    if (player.playedPioneers > largestCount) {
      largestCount = player.playedPioneers;
      largestPlayerId = player.id;
    }
  }

  // Update if changed
  if (largestPlayerId !== state.largestArmyHolder) {
    // Remove VP from old holder
    if (state.largestArmyHolder) {
      const oldHolder = state.players.find(
        (p) => p.id === state.largestArmyHolder,
      );
      if (oldHolder) {
        oldHolder.victoryPoints -= SETTLERS_CONSTANTS.LARGEST_ARMY_VP;
      }
    }

    // Add VP to new holder
    if (largestPlayerId) {
      const newHolder = state.players.find((p) => p.id === largestPlayerId);
      if (newHolder) {
        newHolder.victoryPoints += SETTLERS_CONSTANTS.LARGEST_ARMY_VP;
      }
    }

    state.largestArmyHolder = largestPlayerId;
  }
}

// =============================================================================
// End of Turn Cleanup
// =============================================================================

/**
 * Reset playedThisTurn flag for all cards at end of turn
 */
export function resetTechCardsForNewTurn(state: SettlersGameState): void {
  for (const player of state.players) {
    for (const card of player.techCards) {
      card.playedThisTurn = false;
    }
  }
}

/**
 * Get count of each card type in a player's hand
 */
export function getPlayerTechCardCounts(
  state: SettlersGameState,
  playerId: string,
): Record<TechCardType, number> {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return {} as Record<TechCardType, number>;
  }

  const counts: Partial<Record<TechCardType, number>> = {};
  for (const card of player.techCards) {
    counts[card.type] = (counts[card.type] || 0) + 1;
  }

  return counts as Record<TechCardType, number>;
}
