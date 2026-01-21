// Physics - Movement and collision detection

import type {
  GameState,
  PlayerState,
  GameCellType,
  Direction,
} from "@commune/types";
import {
  GAME_CONSTANTS,
  CELL_EMPTY,
  CELL_SPAWN,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
} from "@commune/types";

const { BASE_SPEED, TILE_SIZE } = GAME_CONSTANTS;

/**
 * Check if a cell is walkable
 */
function isWalkable(cellType: GameCellType): boolean {
  return cellType === CELL_EMPTY || cellType === CELL_SPAWN;
}

/**
 * Get velocity components for a direction
 */
function getVelocity(direction: Direction): { vx: number; vy: number } {
  switch (direction) {
    case "up":
      return { vx: 0, vy: -1 };
    case "down":
      return { vx: 0, vy: 1 };
    case "left":
      return { vx: -1, vy: 0 };
    case "right":
      return { vx: 1, vy: 0 };
    default:
      return { vx: 0, vy: 0 };
  }
}

/**
 * Process movement for all players
 */
export function processMovement(state: GameState, deltaTime: number): void {
  for (const player of state.players) {
    if (!player.alive || !player.moving) {
      continue;
    }

    const speed = BASE_SPEED * player.speed;
    const { vx, vy } = getVelocity(player.direction);
    const moveDistance = speed * deltaTime;

    // Calculate new position
    let newX = player.x + vx * moveDistance;
    let newY = player.y + vy * moveDistance;

    // Apply collision detection
    const collision = checkWallCollision(state, player, newX, newY);
    newX = collision.x;
    newY = collision.y;

    // Check bomb collision (can't walk through bombs except the one you're standing on)
    const bombCollision = checkBombCollision(state, player, newX, newY);
    newX = bombCollision.x;
    newY = bombCollision.y;

    // Update player position
    player.x = newX;
    player.y = newY;
  }
}

/**
 * Check wall collision and return adjusted position
 */
function checkWallCollision(
  state: GameState,
  _player: PlayerState,
  newX: number,
  newY: number,
): { x: number; y: number } {
  const { map } = state;
  const playerRadius = 0.4; // Player collision radius (slightly smaller than tile)

  let adjustedX = newX;
  let adjustedY = newY;

  // Iterate until no more collisions (max iterations to prevent infinite loop)
  for (let iteration = 0; iteration < 4; iteration++) {
    let hadCollision = false;

    // Calculate corners based on CURRENT adjusted position
    const corners = [
      { x: adjustedX - playerRadius, y: adjustedY - playerRadius }, // Top-left
      { x: adjustedX + playerRadius, y: adjustedY - playerRadius }, // Top-right
      { x: adjustedX - playerRadius, y: adjustedY + playerRadius }, // Bottom-left
      { x: adjustedX + playerRadius, y: adjustedY + playerRadius }, // Bottom-right
    ];

    for (const corner of corners) {
      const gridX = Math.floor(corner.x);
      const gridY = Math.floor(corner.y);

      // Bounds check
      if (gridX < 0 || gridX >= map.width || gridY < 0 || gridY >= map.height) {
        // Out of bounds - clamp to map edges
        adjustedX = Math.max(
          playerRadius,
          Math.min(map.width - playerRadius, adjustedX),
        );
        adjustedY = Math.max(
          playerRadius,
          Math.min(map.height - playerRadius, adjustedY),
        );
        hadCollision = true;
        break; // Recalculate corners with new position
      }

      const cell = map.cells[gridY]![gridX]!;
      if (!isWalkable(cell)) {
        // Hit a wall - resolve collision with map bounds awareness
        const resolved = resolveCollision(
          adjustedX,
          adjustedY,
          gridX,
          gridY,
          playerRadius,
          map.width,
          map.height,
        );
        adjustedX = resolved.x;
        adjustedY = resolved.y;
        hadCollision = true;
        break; // Recalculate corners with new position
      }
    }

    // If no collision this iteration, we're done
    if (!hadCollision) break;
  }

  return { x: adjustedX, y: adjustedY };
}

/**
 * Resolve collision with a solid cell, respecting map boundaries
 */
function resolveCollision(
  newX: number,
  newY: number,
  cellX: number,
  cellY: number,
  radius: number,
  mapWidth: number,
  mapHeight: number,
): { x: number; y: number } {
  // Calculate overlap on each axis
  const cellCenterX = cellX + 0.5;
  const cellCenterY = cellY + 0.5;

  const overlapX = 0.5 + radius - Math.abs(newX - cellCenterX);
  const overlapY = 0.5 + radius - Math.abs(newY - cellCenterY);

  // Push back on the axis with the smallest overlap
  if (overlapX < overlapY) {
    // Push back on X axis
    if (newX < cellCenterX) {
      // Would normally push left
      const pushedLeft = cellX - radius;
      if (pushedLeft < radius) {
        // Would go outside left boundary, push right instead
        newX = cellX + 1 + radius;
      } else {
        newX = pushedLeft;
      }
    } else {
      // Would normally push right
      const pushedRight = cellX + 1 + radius;
      if (pushedRight > mapWidth - radius) {
        // Would go outside right boundary, push left instead
        newX = cellX - radius;
      } else {
        newX = pushedRight;
      }
    }
  } else {
    // Push back on Y axis
    if (newY < cellCenterY) {
      // Would normally push up
      const pushedUp = cellY - radius;
      if (pushedUp < radius) {
        // Would go outside top boundary, push down instead
        newY = cellY + 1 + radius;
      } else {
        newY = pushedUp;
      }
    } else {
      // Would normally push down
      const pushedDown = cellY + 1 + radius;
      if (pushedDown > mapHeight - radius) {
        // Would go outside bottom boundary, push up instead
        newY = cellY - radius;
      } else {
        newY = pushedDown;
      }
    }
  }

  return { x: newX, y: newY };
}

/**
 * Check bomb collision
 */
function checkBombCollision(
  state: GameState,
  player: PlayerState,
  newX: number,
  newY: number,
): { x: number; y: number } {
  const { map } = state;
  const playerRadius = 0.4;
  const playerGridX = Math.round(player.x);
  const playerGridY = Math.round(player.y);

  for (const bomb of state.bombs) {
    // Skip if player is standing on this bomb (they can walk off but not back on)
    if (bomb.x === playerGridX && bomb.y === playerGridY) {
      continue;
    }

    // Check if new position would collide with bomb
    const distX = Math.abs(newX - bomb.x);
    const distY = Math.abs(newY - bomb.y);

    if (distX < 0.5 + playerRadius && distY < 0.5 + playerRadius) {
      // Would collide - resolve
      const resolved = resolveCollision(
        newX,
        newY,
        bomb.x,
        bomb.y,
        playerRadius,
        map.width,
        map.height,
      );
      newX = resolved.x;
      newY = resolved.y;
    }
  }

  return { x: newX, y: newY };
}

/**
 * Check if any players are colliding (for possible future power-ups like kick)
 */
export function checkPlayerCollisions(
  state: GameState,
): Array<{ player1: string; player2: string }> {
  const collisions: Array<{ player1: string; player2: string }> = [];
  const players = state.players.filter((p) => p.alive);

  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const p1 = players[i]!;
      const p2 = players[j]!;

      const dist = Math.sqrt((p1.x - p2.x) ** 2 + (p1.y - p2.y) ** 2);
      if (dist < 0.8) {
        // Players are colliding
        collisions.push({ player1: p1.id, player2: p2.id });
      }
    }
  }

  return collisions;
}

/**
 * Check if a player is at a specific grid position
 */
export function isPlayerAt(
  state: GameState,
  gridX: number,
  gridY: number,
): PlayerState | null {
  const tolerance = 0.5;
  for (const player of state.players) {
    if (
      player.alive &&
      Math.abs(player.x - gridX) < tolerance &&
      Math.abs(player.y - gridY) < tolerance
    ) {
      return player;
    }
  }
  return null;
}
