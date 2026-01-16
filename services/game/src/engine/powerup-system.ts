// Power-up System - Spawning and collection of power-ups

import type { GameState, PowerUp, PowerUpType, PlayerState } from '@commune/types';
import { POWERUP_SPAWN_CHANCE, GAME_CONSTANTS } from '@commune/types';

/**
 * Spawn a power-up at a position (called when block is destroyed)
 * Returns null if no power-up should spawn
 */
export function spawnPowerUp(x: number, y: number): PowerUp | null {
  // Random chance to spawn
  if (Math.random() > POWERUP_SPAWN_CHANCE) {
    return null;
  }

  // Random power-up type with weighted distribution
  const typeRoll = Math.random();
  let type: PowerUpType;

  if (typeRoll < 0.4) {
    type = 'bomb'; // 40% chance
  } else if (typeRoll < 0.8) {
    type = 'range'; // 40% chance
  } else {
    type = 'speed'; // 20% chance
  }

  return {
    id: crypto.randomUUID(),
    x,
    y,
    type,
  };
}

/**
 * Check and process power-up collection for all players
 */
export function collectPowerUps(state: GameState): Array<{ player: PlayerState; powerUp: PowerUp }> {
  const collected: Array<{ player: PlayerState; powerUp: PowerUp }> = [];
  const remainingPowerUps: PowerUp[] = [];

  for (const powerUp of state.powerUps) {
    let wasCollected = false;

    for (const player of state.players) {
      if (!player.alive) {
        continue;
      }

      // Check if player is close enough to collect
      const dist = Math.sqrt(
        (player.x - powerUp.x) ** 2 + (player.y - powerUp.y) ** 2
      );

      if (dist < 0.5) {
        // Apply power-up effect
        applyPowerUp(player, powerUp);
        collected.push({ player, powerUp });
        wasCollected = true;
        break; // Only one player can collect each power-up
      }
    }

    if (!wasCollected) {
      remainingPowerUps.push(powerUp);
    }
  }

  state.powerUps = remainingPowerUps;
  return collected;
}

/**
 * Apply power-up effect to a player
 */
function applyPowerUp(player: PlayerState, powerUp: PowerUp): void {
  switch (powerUp.type) {
    case 'bomb':
      // Increase max bombs
      player.maxBombs = Math.min(player.maxBombs + 1, GAME_CONSTANTS.MAX_BOMBS);
      player.bombs = Math.min(player.bombs + 1, player.maxBombs);
      break;

    case 'range':
      // Increase explosion range
      player.range = Math.min(player.range + 1, GAME_CONSTANTS.MAX_RANGE);
      break;

    case 'speed':
      // Increase movement speed
      player.speed = Math.min(
        player.speed + GAME_CONSTANTS.SPEED_BOOST,
        GAME_CONSTANTS.MAX_SPEED
      );
      break;
  }
}

/**
 * Get power-up at a specific position
 */
export function getPowerUpAt(state: GameState, x: number, y: number): PowerUp | null {
  const gridX = Math.round(x);
  const gridY = Math.round(y);

  for (const powerUp of state.powerUps) {
    if (powerUp.x === gridX && powerUp.y === gridY) {
      return powerUp;
    }
  }

  return null;
}

/**
 * Remove a power-up from the game
 */
export function removePowerUp(state: GameState, powerUpId: string): void {
  state.powerUps = state.powerUps.filter((p) => p.id !== powerUpId);
}
