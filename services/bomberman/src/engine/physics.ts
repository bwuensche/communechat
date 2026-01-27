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
export function isWalkable(cellType: GameCellType): boolean {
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
  player: PlayerState,
  newX: number,
  newY: number,
): { x: number; y: number } {
  const { map } = state;
  const playerRadius = 0.4; // Player collision radius (slightly smaller than tile)
  const epsilon = 0.001; // Prevent floating-point edge cases

  // Pre-clamp to map boundaries before corner calculation
  let adjustedX = Math.max(
    playerRadius,
    Math.min(map.width - playerRadius, newX),
  );
  let adjustedY = Math.max(
    playerRadius,
    Math.min(map.height - playerRadius, newY),
  );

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
      // Add epsilon to prevent negative floor issues
      const gridX = Math.floor(corner.x + epsilon);
      const gridY = Math.floor(corner.y + epsilon);

      // Bounds check
      if (gridX < 0 || gridX >= map.width || gridY < 0 || gridY >= map.height) {
        // Already clamped, but double-check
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

  // Before returning, validate final position
  if (!isPositionValid(state, adjustedX, adjustedY, playerRadius)) {
    // If still invalid, revert to original position
    return { x: player.x, y: player.y };
  }

  return { x: adjustedX, y: adjustedY };
}

/**
 * Validate that a position is truly walkable
 */
function isPositionValid(
  state: GameState,
  x: number,
  y: number,
  radius: number,
): boolean {
  const { map } = state;
  const epsilon = 0.001;

  // Check all four corners
  const corners = [
    { x: x - radius, y: y - radius },
    { x: x + radius, y: y - radius },
    { x: x - radius, y: y + radius },
    { x: x + radius, y: y + radius },
  ];

  for (const corner of corners) {
    const gridX = Math.floor(corner.x + epsilon);
    const gridY = Math.floor(corner.y + epsilon);

    if (gridX < 0 || gridX >= map.width || gridY < 0 || gridY >= map.height) {
      return false;
    }

    const cell = map.cells[gridY]?.[gridX];
    if (cell !== undefined && !isWalkable(cell)) {
      return false;
    }
  }

  return true;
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
  const epsilon = 0.001; // Prevent floating-point edge cases

  // Calculate overlap on each axis
  const cellCenterX = cellX + 0.5;
  const cellCenterY = cellY + 0.5;

  const overlapX = 0.5 + radius - Math.abs(newX - cellCenterX) + epsilon;
  const overlapY = 0.5 + radius - Math.abs(newY - cellCenterY) + epsilon;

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
  const STANDING_ON_THRESHOLD = 0.45; // Player is "standing on" bomb if within this distance

  for (const bomb of state.bombs) {
    // Calculate distance from player center to bomb center
    const distToBombX = Math.abs(player.x - bomb.x);
    const distToBombY = Math.abs(player.y - bomb.y);

    // Skip collision if player is standing on this bomb (grace period for walking off)
    // Use distance-based check instead of grid rounding to support fractional coordinates
    if (
      distToBombX < STANDING_ON_THRESHOLD &&
      distToBombY < STANDING_ON_THRESHOLD
    ) {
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
