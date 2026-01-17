// Victory Checker for Settlers of Mars
// Calculates victory points and checks for game end

import type {
  SettlersGameState,
  SettlersPlayerState,
  SettlersPlayerEndStats,
  SettlersGameEndStats,
} from '@commune/types';
import { SETTLERS_CONSTANTS, STRUCTURE_CONFIG } from '@commune/types';
import { getPlayerTerraformContributions } from './terraforming';

// =============================================================================
// Victory Point Calculation
// =============================================================================

/**
 * VP breakdown for a player
 */
export interface VictoryPointBreakdown {
  outposts: number;
  domes: number;
  longestRoad: number;
  largestArmy: number;
  terraforming: number;
  techCards: number;
  total: number;
}

/**
 * Calculate detailed VP breakdown for a player
 */
export function calculateVPBreakdown(
  state: SettlersGameState,
  playerId: string
): VictoryPointBreakdown {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return {
      outposts: 0,
      domes: 0,
      longestRoad: 0,
      largestArmy: 0,
      terraforming: 0,
      techCards: 0,
      total: 0,
    };
  }

  // Count structures
  const outpostCount = state.board.outposts.filter((o) => o.ownerId === playerId).length;
  const domeCount = state.board.domes.filter((d) => d.ownerId === playerId).length;

  const outpostVP = outpostCount * STRUCTURE_CONFIG.outpost.vp;
  const domeVP = domeCount * STRUCTURE_CONFIG.dome.vp;

  // Longest road bonus
  const longestRoadVP = state.longestRoadHolder === playerId
    ? SETTLERS_CONSTANTS.LONGEST_ROAD_VP
    : 0;

  // Largest army bonus
  const largestArmyVP = state.largestArmyHolder === playerId
    ? SETTLERS_CONSTANTS.LARGEST_ARMY_VP
    : 0;

  // Terraforming contributions
  const terraformContributions = getPlayerTerraformContributions(state, playerId);
  const terraformVP = terraformContributions.total; // 1 VP per contribution

  // Tech card VP (hidden until game end)
  const techCardVP = player.hiddenVictoryPoints;

  const total = outpostVP + domeVP + longestRoadVP + largestArmyVP + terraformVP + techCardVP;

  return {
    outposts: outpostVP,
    domes: domeVP,
    longestRoad: longestRoadVP,
    largestArmy: largestArmyVP,
    terraforming: terraformVP,
    techCards: techCardVP,
    total,
  };
}

/**
 * Get visible VP (what other players can see)
 */
export function getVisibleVP(
  state: SettlersGameState,
  playerId: string
): number {
  const breakdown = calculateVPBreakdown(state, playerId);
  // Tech cards are hidden
  return breakdown.total - breakdown.techCards;
}

/**
 * Get total VP including hidden cards
 */
export function getTotalVP(
  state: SettlersGameState,
  playerId: string
): number {
  const breakdown = calculateVPBreakdown(state, playerId);
  return breakdown.total;
}

// =============================================================================
// Victory Checking
// =============================================================================

/**
 * Check if a player has won
 */
export function hasPlayerWon(
  state: SettlersGameState,
  playerId: string
): boolean {
  const totalVP = getTotalVP(state, playerId);
  return totalVP >= state.settings.victoryPoints;
}

/**
 * Check if any player has won
 */
export function checkForVictory(state: SettlersGameState): {
  gameOver: boolean;
  winnerId: string | null;
} {
  for (const player of state.players) {
    if (hasPlayerWon(state, player.id)) {
      return { gameOver: true, winnerId: player.id };
    }
  }
  return { gameOver: false, winnerId: null };
}

/**
 * Get the current leader(s)
 */
export function getLeaders(state: SettlersGameState): {
  playerIds: string[];
  vp: number;
} {
  let maxVP = 0;
  let leaders: string[] = [];

  for (const player of state.players) {
    const vp = getTotalVP(state, player.id);

    if (vp > maxVP) {
      maxVP = vp;
      leaders = [player.id];
    } else if (vp === maxVP) {
      leaders.push(player.id);
    }
  }

  return { playerIds: leaders, vp: maxVP };
}

/**
 * Get VP needed to win for each player
 */
export function getVPToWin(state: SettlersGameState): Record<string, number> {
  const result: Record<string, number> = {};
  const targetVP = state.settings.victoryPoints;

  for (const player of state.players) {
    const currentVP = getTotalVP(state, player.id);
    result[player.id] = Math.max(0, targetVP - currentVP);
  }

  return result;
}

// =============================================================================
// Game End Statistics
// =============================================================================

/**
 * Generate end-of-game statistics
 */
export function generateGameEndStats(state: SettlersGameState): SettlersGameEndStats {
  const players: SettlersPlayerEndStats[] = [];

  // Sort players by VP
  const sortedPlayers = [...state.players].sort((a, b) => {
    const vpA = getTotalVP(state, a.id);
    const vpB = getTotalVP(state, b.id);
    return vpB - vpA;
  });

  // Generate stats for each player
  let placement = 1;
  for (const player of sortedPlayers) {
    const terraformContributions = getPlayerTerraformContributions(state, player.id);

    const stats: SettlersPlayerEndStats = {
      playerId: player.id,
      username: player.username,
      placement,
      victoryPoints: getTotalVP(state, player.id),
      outpostsBuilt: state.board.outposts.filter((o) => o.ownerId === player.id).length,
      domesBuilt: state.board.domes.filter((d) => d.ownerId === player.id).length,
      tubesBuilt: state.board.tubes.filter((t) => t.ownerId === player.id).length,
      resourcesCollected: 0, // Would need to track this during game
      tradesCompleted: 0, // Would need to track this during game
      pioneersPlayed: player.playedPioneers,
      terraformContributions: terraformContributions.total,
      longestRoadLength: player.longestTubeLength,
      hadLongestRoad: state.longestRoadHolder === player.id,
      hadLargestArmy: state.largestArmyHolder === player.id,
    };

    players.push(stats);
    placement++;
  }

  return {
    duration: Date.now() - state.startedAt,
    turns: state.turn,
    players,
  };
}

// =============================================================================
// Rankings
// =============================================================================

/**
 * Get player rankings
 */
export function getPlayerRankings(state: SettlersGameState): Array<{
  playerId: string;
  username: string;
  rank: number;
  vp: number;
  breakdown: VictoryPointBreakdown;
}> {
  return state.players
    .map((player) => ({
      playerId: player.id,
      username: player.username,
      vp: getTotalVP(state, player.id),
      breakdown: calculateVPBreakdown(state, player.id),
    }))
    .sort((a, b) => b.vp - a.vp)
    .map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
}

/**
 * Get a summary of the game state for end screen
 */
export function getGameSummary(state: SettlersGameState): {
  winner: { id: string; username: string; vp: number } | null;
  rankings: Array<{ id: string; username: string; rank: number; vp: number }>;
  duration: number;
  turns: number;
  terraformProgress: number;
} {
  const winner = state.winnerId
    ? {
        id: state.winnerId,
        username: state.players.find((p) => p.id === state.winnerId)?.username || 'Unknown',
        vp: getTotalVP(state, state.winnerId),
      }
    : null;

  const rankings = getPlayerRankings(state).map((r) => ({
    id: r.playerId,
    username: r.username,
    rank: r.rank,
    vp: r.vp,
  }));

  // Calculate overall terraforming progress
  const { temperature, oxygen, water } = state.terraformTracks;
  const terraformProgress =
    ((temperature.current / temperature.max) +
      (oxygen.current / oxygen.max) +
      (water.current / water.max)) /
    3 *
    100;

  return {
    winner,
    rankings,
    duration: Date.now() - state.startedAt,
    turns: state.turn,
    terraformProgress,
  };
}
