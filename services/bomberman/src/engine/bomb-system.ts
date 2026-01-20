// Bomb System - Bomb placement, countdown, and explosion logic

import type {
  GameState,
  Bomb,
  Explosion,
  ExplosionCell,
  PowerUp,
  SpawnPoint,
  GameCellType,
} from "@commune/types";
import {
  GAME_CONSTANTS,
  CELL_EMPTY,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
  CELL_SPAWN,
} from "@commune/types";
import { isPlayerAt } from "./physics";
import { spawnPowerUp } from "./powerup-system";

/**
 * Process all bombs (countdown)
 * Returns bombs that should explode
 */
export function processBombs(state: GameState): Bomb[] {
  const explodedBombs: Bomb[] = [];
  const remainingBombs: Bomb[] = [];

  for (const bomb of state.bombs) {
    bomb.ticksRemaining--;

    if (bomb.ticksRemaining <= 0) {
      explodedBombs.push(bomb);
      // Return bomb to player's pool
      const player = state.players.find((p) => p.id === bomb.ownerId);
      if (player) {
        player.bombs = Math.min(player.bombs + 1, player.maxBombs);
      }
    } else {
      remainingBombs.push(bomb);
    }
  }

  state.bombs = remainingBombs;
  return explodedBombs;
}

/**
 * Create explosion from a bomb
 */
export function createExplosion(
  state: GameState,
  bomb: Bomb,
): {
  explosion: Explosion;
  destroyedBlocks: SpawnPoint[];
  killedPlayers: string[];
  spawnedPowerUps: PowerUp[];
} {
  const { map } = state;
  const cells: ExplosionCell[] = [];
  const destroyedBlocks: SpawnPoint[] = [];
  const killedPlayers: string[] = [];
  const spawnedPowerUps: PowerUp[] = [];

  // Center cell
  cells.push({
    x: bomb.x,
    y: bomb.y,
    type: "center",
    ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
  });

  // Check for player at center
  const centerPlayer = isPlayerAt(state, bomb.x, bomb.y);
  if (centerPlayer) {
    killedPlayers.push(centerPlayer.id);
  }

  // Expand in each direction
  const directions: Array<{ dx: number; dy: number; isHorizontal: boolean }> = [
    { dx: 0, dy: -1, isHorizontal: false }, // Up
    { dx: 0, dy: 1, isHorizontal: false }, // Down
    { dx: -1, dy: 0, isHorizontal: true }, // Left
    { dx: 1, dy: 0, isHorizontal: true }, // Right
  ];

  for (const dir of directions) {
    for (let i = 1; i <= bomb.range; i++) {
      const x = bomb.x + dir.dx * i;
      const y = bomb.y + dir.dy * i;

      // Bounds check
      if (x < 0 || x >= map.width || y < 0 || y >= map.height) {
        break;
      }

      const cell = map.cells[y]![x]!;

      // Stop at indestructible walls
      if (cell === CELL_INDESTRUCTIBLE) {
        break;
      }

      // Determine cell type
      const isEnd = i === bomb.range;
      const cellType = isEnd
        ? "end"
        : dir.isHorizontal
          ? "horizontal"
          : "vertical";

      cells.push({
        x,
        y,
        type: cellType,
        ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
      });

      // Check for player
      const player = isPlayerAt(state, x, y);
      if (player && !killedPlayers.includes(player.id)) {
        killedPlayers.push(player.id);
      }

      // Destroy destructible blocks
      if (cell === CELL_DESTRUCTIBLE) {
        map.cells[y]![x] = CELL_EMPTY;
        destroyedBlocks.push({ x, y });

        // Maybe spawn power-up
        const powerUp = spawnPowerUp(x, y);
        if (powerUp) {
          spawnedPowerUps.push(powerUp);
        }

        // Explosion stops at destructible blocks (after destroying them)
        break;
      }

      // Trigger chain reactions with other bombs
      const chainBomb = state.bombs.find((b) => b.x === x && b.y === y);
      if (chainBomb) {
        chainBomb.ticksRemaining = 0; // Explode immediately on next tick
      }
    }
  }

  const explosion: Explosion = {
    id: crypto.randomUUID(),
    cells,
    ticksRemaining: GAME_CONSTANTS.EXPLOSION_DURATION_TICKS,
  };

  return { explosion, destroyedBlocks, killedPlayers, spawnedPowerUps };
}

/**
 * Process active explosions (countdown, damage players)
 */
export function processExplosions(
  state: GameState,
): Array<{ playerId: string; killedBy: string }> {
  const kills: Array<{ playerId: string; killedBy: string }> = [];
  const remainingExplosions: Explosion[] = [];

  for (const explosion of state.explosions) {
    explosion.ticksRemaining--;

    // Update cell ticks
    for (const cell of explosion.cells) {
      cell.ticksRemaining--;
    }

    // Check for players in explosion cells
    for (const cell of explosion.cells) {
      const player = isPlayerAt(state, cell.x, cell.y);
      if (player && player.alive) {
        player.alive = false;
        // Find bomb owner (for kill credit)
        // Note: In a more complex system, we'd track the explosion owner
        kills.push({ playerId: player.id, killedBy: "explosion" });
      }
    }

    if (explosion.ticksRemaining > 0) {
      remainingExplosions.push(explosion);
    }
  }

  state.explosions = remainingExplosions;
  return kills;
}

/**
 * Check if a position is dangerous (has active explosion)
 */
export function isPositionDangerous(
  state: GameState,
  x: number,
  y: number,
): boolean {
  const gridX = Math.round(x);
  const gridY = Math.round(y);

  for (const explosion of state.explosions) {
    for (const cell of explosion.cells) {
      if (cell.x === gridX && cell.y === gridY) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Check if a position will be dangerous soon (bomb nearby)
 */
export function willPositionBeDangerous(
  state: GameState,
  x: number,
  y: number,
): boolean {
  const gridX = Math.round(x);
  const gridY = Math.round(y);

  for (const bomb of state.bombs) {
    // Check if position is in bomb's range
    if (bomb.x === gridX) {
      // Same column
      if (Math.abs(bomb.y - gridY) <= bomb.range) {
        return true;
      }
    }
    if (bomb.y === gridY) {
      // Same row
      if (Math.abs(bomb.x - gridX) <= bomb.range) {
        return true;
      }
    }
  }

  return false;
}
