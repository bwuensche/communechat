// Terraforming System for Settlers of Mars
// Manages the three terraforming tracks (Temperature, Oxygen, Water)

import type {
  SettlersGameState,
  TerraformTrack,
  TerraformTrackType,
} from '@commune/types';
import { TERRAFORM_CONFIG, TERRAFORM_VP_PER_CONTRIBUTION } from '@commune/types';

// =============================================================================
// Terraforming Track Operations
// =============================================================================

/**
 * Initialize terraforming tracks for a new game
 */
export function initializeTerraformTracks(): Record<TerraformTrackType, TerraformTrack> {
  return {
    temperature: {
      type: 'temperature',
      current: 0,
      max: TERRAFORM_CONFIG.temperature.max,
      contributions: {},
    },
    oxygen: {
      type: 'oxygen',
      current: 0,
      max: TERRAFORM_CONFIG.oxygen.max,
      contributions: {},
    },
    water: {
      type: 'water',
      current: 0,
      max: TERRAFORM_CONFIG.water.max,
      contributions: {},
    },
  };
}

/**
 * Check if a terraforming track can be advanced
 */
export function canAdvanceTrack(track: TerraformTrack): boolean {
  return track.current < track.max;
}

/**
 * Advance a terraforming track by 1
 * Returns VP earned (1 if advancing, 0 if track is full)
 */
export function advanceTrack(
  state: SettlersGameState,
  trackType: TerraformTrackType,
  playerId: string
): { advanced: boolean; vpEarned: number; trackComplete: boolean } {
  const track = state.terraformTracks[trackType];

  if (!canAdvanceTrack(track)) {
    return { advanced: false, vpEarned: 0, trackComplete: true };
  }

  // Advance the track
  track.current += 1;

  // Record contribution
  if (!track.contributions[playerId]) {
    track.contributions[playerId] = 0;
  }
  track.contributions[playerId] += 1;

  // Award VP to player
  const player = state.players.find((p) => p.id === playerId);
  if (player) {
    player.victoryPoints += TERRAFORM_VP_PER_CONTRIBUTION;
  }

  const trackComplete = track.current >= track.max;

  return {
    advanced: true,
    vpEarned: TERRAFORM_VP_PER_CONTRIBUTION,
    trackComplete,
  };
}

/**
 * Get total terraforming contributions for a player
 */
export function getPlayerTerraformContributions(
  state: SettlersGameState,
  playerId: string
): { temperature: number; oxygen: number; water: number; total: number } {
  const temp = state.terraformTracks.temperature.contributions[playerId] || 0;
  const oxy = state.terraformTracks.oxygen.contributions[playerId] || 0;
  const water = state.terraformTracks.water.contributions[playerId] || 0;

  return {
    temperature: temp,
    oxygen: oxy,
    water: water,
    total: temp + oxy + water,
  };
}

/**
 * Get overall terraforming progress (percentage)
 */
export function getTerraformProgress(state: SettlersGameState): {
  temperature: number;
  oxygen: number;
  water: number;
  overall: number;
} {
  const { terraformTracks } = state;

  const tempPercent = (terraformTracks.temperature.current / terraformTracks.temperature.max) * 100;
  const oxyPercent = (terraformTracks.oxygen.current / terraformTracks.oxygen.max) * 100;
  const waterPercent = (terraformTracks.water.current / terraformTracks.water.max) * 100;

  return {
    temperature: tempPercent,
    oxygen: oxyPercent,
    water: waterPercent,
    overall: (tempPercent + oxyPercent + waterPercent) / 3,
  };
}

/**
 * Check if Mars is fully terraformed
 */
export function isFullyTerraformed(state: SettlersGameState): boolean {
  const { terraformTracks } = state;

  return (
    terraformTracks.temperature.current >= terraformTracks.temperature.max &&
    terraformTracks.oxygen.current >= terraformTracks.oxygen.max &&
    terraformTracks.water.current >= terraformTracks.water.max
  );
}

/**
 * Get terraforming leader (player with most contributions)
 */
export function getTerraformLeader(state: SettlersGameState): { playerId: string; contributions: number } | null {
  const contributions: Record<string, number> = {};

  // Sum up all contributions
  for (const track of Object.values(state.terraformTracks)) {
    for (const [playerId, count] of Object.entries(track.contributions)) {
      contributions[playerId] = (contributions[playerId] || 0) + count;
    }
  }

  // Find leader
  let leader: { playerId: string; contributions: number } | null = null;

  for (const [playerId, count] of Object.entries(contributions)) {
    if (!leader || count > leader.contributions) {
      leader = { playerId, contributions: count };
    }
  }

  return leader;
}

// =============================================================================
// Terraforming Bonuses (Optional Rule)
// =============================================================================

/**
 * Calculate production bonus based on terraforming level
 * Higher terraforming = more productive hexes
 * This is an optional enhancement rule
 */
export function getTerraformProductionBonus(state: SettlersGameState): number {
  const progress = getTerraformProgress(state);

  // Every 25% overall progress gives +1 to resource production
  // (This could be applied as a chance for bonus resources)
  return Math.floor(progress.overall / 25);
}

/**
 * Get terraforming milestone rewards
 * Players who reach certain thresholds first get bonuses
 */
export function checkTerraformMilestones(
  state: SettlersGameState,
  trackType: TerraformTrackType,
  playerId: string
): { milestone: number; vpBonus: number } | null {
  const track = state.terraformTracks[trackType];
  const milestones = [3, 5, 8]; // Track positions that give bonuses

  // Check if player just reached a milestone
  if (milestones.includes(track.current)) {
    // First player to reach this milestone on this track
    const contributions = Object.entries(track.contributions);
    const playerContribution = track.contributions[playerId] || 0;

    // Check if this player is the one who just contributed
    // (simplified - in practice you'd track who reached each milestone first)
    return {
      milestone: track.current,
      vpBonus: track.current === 8 ? 2 : 1, // Final milestone gives more VP
    };
  }

  return null;
}
