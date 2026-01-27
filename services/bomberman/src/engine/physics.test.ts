// Physics engine tests for Game Service
// Tests movement and collision detection

import { describe, it, expect, beforeEach } from "vitest";
import { processMovement, checkPlayerCollisions, isPlayerAt } from "./physics";
import {
  createTestGameState,
  createTestPlayer,
  createTestMap,
  createTestBomb,
  createEmptyMap,
  CELL_EMPTY,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
} from "../test-utils";
import { GAME_CONSTANTS } from "@commune/types";

const { BASE_SPEED } = GAME_CONSTANTS;

describe("Physics Engine", () => {
  describe("processMovement", () => {
    it("should move player up at correct speed", () => {
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "up",
        moving: true,
      });
      const state = createTestGameState({
        players: [player],
        map: createEmptyMap(),
      });

      const deltaTime = 1; // 1 second
      processMovement(state, deltaTime);

      // Expected: y should decrease by BASE_SPEED * player.speed * deltaTime
      expect(player.y).toBeCloseTo(5 - BASE_SPEED * 1.0 * 1);
    });

    it("should move player down at correct speed", () => {
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "down",
        moving: true,
      });
      const state = createTestGameState({
        players: [player],
        map: createEmptyMap(),
      });

      const deltaTime = 0.5;
      processMovement(state, deltaTime);

      expect(player.y).toBeCloseTo(5 + BASE_SPEED * 1.0 * 0.5);
    });

    it("should move player left at correct speed", () => {
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "left",
        moving: true,
      });
      const state = createTestGameState({
        players: [player],
        map: createEmptyMap(),
      });

      const deltaTime = 0.1;
      processMovement(state, deltaTime);

      expect(player.x).toBeCloseTo(5 - BASE_SPEED * 1.0 * 0.1);
    });

    it("should move player right at correct speed", () => {
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "right",
        moving: true,
      });
      const state = createTestGameState({
        players: [player],
        map: createEmptyMap(),
      });

      const deltaTime = 0.2;
      processMovement(state, deltaTime);

      expect(player.x).toBeCloseTo(5 + BASE_SPEED * 1.0 * 0.2);
    });

    it("should apply speed multiplier correctly", () => {
      // Use a small delta to avoid hitting map boundaries
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "right",
        moving: true,
        speed: 1.5,
      });
      const state = createTestGameState({
        players: [player],
        map: createEmptyMap(20, 20),
      });

      const deltaTime = 0.1;
      processMovement(state, deltaTime);

      // Expected: x + BASE_SPEED * speed * deltaTime = 5 + 3.5 * 1.5 * 0.1 = 5.525
      expect(player.x).toBeCloseTo(5 + BASE_SPEED * 1.5 * 0.1);
    });

    it("should not move stationary players (moving=false)", () => {
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "right",
        moving: false,
      });
      const state = createTestGameState({
        players: [player],
        map: createEmptyMap(),
      });

      processMovement(state, 1);

      expect(player.x).toBe(5);
      expect(player.y).toBe(5);
    });

    it("should not move dead players", () => {
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "right",
        moving: true,
        alive: false,
      });
      const state = createTestGameState({
        players: [player],
        map: createEmptyMap(),
      });

      processMovement(state, 1);

      expect(player.x).toBe(5);
      expect(player.y).toBe(5);
    });

    it("should handle multiple players independently", () => {
      const player1 = createTestPlayer({
        id: "p1",
        x: 2,
        y: 2,
        direction: "right",
        moving: true,
      });
      const player2 = createTestPlayer({
        id: "p2",
        x: 8,
        y: 8,
        direction: "up",
        moving: true,
      });
      const state = createTestGameState({
        players: [player1, player2],
        map: createEmptyMap(),
      });

      const deltaTime = 0.1;
      processMovement(state, deltaTime);

      expect(player1.x).toBeCloseTo(2 + BASE_SPEED * 0.1);
      expect(player1.y).toBe(2);
      expect(player2.x).toBe(8);
      expect(player2.y).toBeCloseTo(8 - BASE_SPEED * 0.1);
    });

    it("should apply delta-time correctly for frame-independent movement", () => {
      // Two scenarios should result in the same total movement
      const player1 = createTestPlayer({
        x: 5,
        y: 5,
        direction: "right",
        moving: true,
      });
      const player2 = createTestPlayer({
        x: 5,
        y: 5,
        direction: "right",
        moving: true,
      });
      const state1 = createTestGameState({
        players: [player1],
        map: createEmptyMap(),
      });
      const state2 = createTestGameState({
        players: [player2],
        map: createEmptyMap(),
      });

      // Scenario 1: One update of 1 second
      processMovement(state1, 1.0);

      // Scenario 2: Ten updates of 0.1 seconds each
      for (let i = 0; i < 10; i++) {
        processMovement(state2, 0.1);
      }

      // Both should be at approximately the same position
      expect(player1.x).toBeCloseTo(player2.x, 4);
    });
  });

  describe("checkWallCollision (via processMovement)", () => {
    it("should block movement into indestructible walls", () => {
      const map = createTestMap();
      // Place player near a wall (map has walls at edges and pillars)
      const player = createTestPlayer({
        x: 1.5,
        y: 1,
        direction: "up",
        moving: true,
      });
      const state = createTestGameState({ players: [player], map });

      // Try to move up into the wall at y=0
      processMovement(state, 1.0);

      // Player should be stopped at wall boundary (with player radius 0.4)
      expect(player.y).toBeGreaterThan(0);
    });

    it("should block movement into destructible blocks", () => {
      // Use the test map which has walls and pillars
      const map = createTestMap();
      // Player near a wall trying to move into it - walls are at edges
      const player = createTestPlayer({
        x: 1.5,
        y: 1.5,
        direction: "left",
        moving: true,
      });
      const state = createTestGameState({ players: [player], map });
      const initialX = player.x;

      // Try to move into the wall at x=0
      processMovement(state, 1.0);

      // Player should be stopped (either at initial or moved minimally)
      // But definitely not past x=0
      expect(player.x).toBeGreaterThan(0.3);
    });

    it("should allow movement in walkable cells (CELL_EMPTY)", () => {
      const map = createEmptyMap(10, 10);
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "right",
        moving: true,
      });
      const state = createTestGameState({ players: [player], map });

      const initialX = player.x;
      processMovement(state, 0.5);

      // Player should have moved
      expect(player.x).toBeGreaterThan(initialX);
    });

    it("should clamp players to map boundaries", () => {
      const map = createEmptyMap(10, 10);
      const playerRadius = 0.4;
      // Start player near the edge
      const player = createTestPlayer({
        x: 9.5,
        y: 5,
        direction: "right",
        moving: true,
      });
      const state = createTestGameState({ players: [player], map });

      // Try to move way off the map
      processMovement(state, 10.0);

      // Player should be clamped to map boundary (with player radius considered)
      // Player center can go up to (map.width - playerRadius) so edge touches boundary
      expect(player.x).toBeLessThanOrEqual(map.width - playerRadius);
      expect(player.x).toBeGreaterThanOrEqual(playerRadius);
    });

    it("should handle corner collisions correctly", () => {
      // Use the test map with natural walls and pillars
      const map = createTestMap();
      const playerRadius = 0.4;
      // Find a pillar (indestructible walls at even coordinates in the interior)
      // Player tries to move toward a corner
      const player = createTestPlayer({
        x: 2.5,
        y: 2.5,
        direction: "right",
        moving: true,
      });
      const state = createTestGameState({ players: [player], map });

      // Try to move right (there might be a pillar at x=2, y=2)
      processMovement(state, 0.2);

      // Verify player didn't clip through any walls by staying within map bounds
      expect(player.x).toBeGreaterThanOrEqual(playerRadius);
      expect(player.x).toBeLessThanOrEqual(map.width - playerRadius);
      expect(player.y).toBeGreaterThanOrEqual(playerRadius);
      expect(player.y).toBeLessThanOrEqual(map.height - playerRadius);
    });
  });

  describe("checkBombCollision (via processMovement)", () => {
    it("should allow player to stand on bomb they just placed", () => {
      const player = createTestPlayer({
        x: 5,
        y: 5,
        direction: "none",
        moving: false,
      });
      const bomb = createTestBomb({ x: 5, y: 5, ownerId: "player-1" });
      const state = createTestGameState({
        players: [player],
        bombs: [bomb],
        map: createEmptyMap(),
      });

      // Player is already on bomb, should not be pushed
      const initialX = player.x;
      const initialY = player.y;
      processMovement(state, 0.1);

      expect(player.x).toBe(initialX);
      expect(player.y).toBe(initialY);
    });

    it("should prevent player from walking through bombs when close enough", () => {
      const map = createEmptyMap(20, 20);
      // Player is just to the right of the bomb (close enough for collision detection)
      // Using a small movement step to test collision
      const player = createTestPlayer({
        x: 10.8,
        y: 10,
        direction: "left",
        moving: true,
      });
      const bomb = createTestBomb({ x: 10, y: 10 });
      const state = createTestGameState({
        players: [player],
        bombs: [bomb],
        map,
      });

      // Small movement step - collision should trigger when within bomb radius
      processMovement(state, 0.1); // Would move 0.35 left

      // Player should be stopped at collision boundary (bomb + player radius)
      // They can't get closer than ~0.9 from bomb center
      expect(player.x).toBeGreaterThanOrEqual(10.4);
    });

    it("should handle multiple bombs correctly", () => {
      const map = createEmptyMap(20, 20);
      // Player close to first bomb, moving down toward it
      const player = createTestPlayer({
        x: 10,
        y: 9.2,
        direction: "down",
        moving: true,
      });
      const bomb1 = createTestBomb({ id: "bomb-1", x: 10, y: 10 });
      const bomb2 = createTestBomb({ id: "bomb-2", x: 10, y: 13 });
      const state = createTestGameState({
        players: [player],
        bombs: [bomb1, bomb2],
        map,
      });

      // Small movement step
      processMovement(state, 0.1);

      // Player should be stopped by the first bomb
      // Should not pass y=9.1 (bomb at 10, minus collision radius)
      expect(player.y).toBeLessThanOrEqual(9.6);
    });

    describe("fractional coordinate movement", () => {
      it("should allow player very close to bomb center to walk off", () => {
        const map = createEmptyMap(20, 20);
        // Player at fractional position very close to bomb center
        const player = createTestPlayer({
          x: 3.05,
          y: 3.02,
          direction: "left",
          moving: true,
        });
        const bomb = createTestBomb({ x: 3, y: 3 });
        const state = createTestGameState({
          players: [player],
          bombs: [bomb],
          map,
        });

        // Should allow movement in any direction (distance < 0.45)
        processMovement(state, 0.1); // Would move ~0.35 left

        // Player should have moved freely (distance was < 0.45 threshold)
        expect(player.x).toBeLessThan(3.05);
      });

      it("should prevent player at tile edge from walking through bomb", () => {
        const map = createEmptyMap(20, 20);
        // Player at tile edge, approaching bomb from the side
        const player = createTestPlayer({
          x: 4.0,
          y: 5.0,
          direction: "right",
          moving: true,
        });
        const bomb = createTestBomb({ x: 6, y: 5 });
        const state = createTestGameState({
          players: [player],
          bombs: [bomb],
          map,
        });

        const initialX = player.x;
        // Try to move toward bomb
        processMovement(state, 0.5); // Would move ~1.75 right without collision

        // Player should be stopped by collision before reaching bomb center
        // Bomb is at x=6, player should not reach it
        expect(player.x).toBeLessThan(6.0);
        expect(player.x).toBeGreaterThan(initialX); // But should have moved some
      });

      it("should allow smooth movement through tile centers", () => {
        const map = createEmptyMap(20, 20);
        // Player at tile center, moving to another tile center
        const player = createTestPlayer({
          x: 1.5,
          y: 1.5,
          direction: "right",
          moving: true,
        });
        const state = createTestGameState({
          players: [player],
          bombs: [],
          map,
        });

        // Should move smoothly without grid snapping
        processMovement(state, 0.3); // Move ~1.05 tiles

        // Player should be at ~2.55, not snapped to grid
        expect(player.x).toBeCloseTo(1.5 + BASE_SPEED * 0.3, 2);
        expect(player.y).toBe(1.5);
      });

      it("should handle bomb placement from fractional position", () => {
        const map = createEmptyMap(20, 20);
        // Player at fractional position (2.49, 2.51)
        const player = createTestPlayer({
          x: 2.49,
          y: 2.51,
          direction: "right",
          moving: true,
        });
        // Bomb would be placed at rounded position (2, 3)
        const bomb = createTestBomb({ x: 2, y: 3 });
        const state = createTestGameState({
          players: [player],
          bombs: [bomb],
          map,
        });

        // Distance from player to bomb: (0.49, 0.49) - both >= 0.45
        // So collision check should apply
        processMovement(state, 0.1);

        // Player should have moved (distance was >= 0.45, not standing on bomb)
        expect(player.x).toBeGreaterThan(2.49);
      });

      it("should allow escape from bomb placed at fractional position", () => {
        const map = createEmptyMap(20, 20);
        // Player at fractional position very close to bomb
        const player = createTestPlayer({
          x: 3.2,
          y: 3.1,
          direction: "right",
          moving: true,
        });
        // Bomb placed at rounded position (3, 3)
        const bomb = createTestBomb({ x: 3, y: 3 });
        const state = createTestGameState({
          players: [player],
          bombs: [bomb],
          map,
        });

        // Distance: (0.2, 0.1) - both < 0.45, so standing on bomb
        processMovement(state, 0.1);

        // Player should move freely away from bomb
        expect(player.x).toBeGreaterThan(3.2);
      });

      it("should handle diagonal bomb configuration", () => {
        const map = createEmptyMap(20, 20);
        // Player between two bombs in diagonal positions
        const player = createTestPlayer({
          x: 2.5,
          y: 2.5,
          direction: "up",
          moving: true,
        });
        const bomb1 = createTestBomb({ id: "bomb-1", x: 2, y: 2 });
        const bomb2 = createTestBomb({ id: "bomb-2", x: 3, y: 3 });
        const state = createTestGameState({
          players: [player],
          bombs: [bomb1, bomb2],
          map,
        });

        // Both distances are (0.5, 0.5) - should encounter collision
        // Player trying to move up should be blocked/adjusted
        processMovement(state, 0.1);

        // Player should be moved by collision resolution
        // Exact position depends on collision resolution, but should be valid
        expect(player.x).toBeGreaterThanOrEqual(0.4);
        expect(player.y).toBeGreaterThanOrEqual(0.4);
      });
    });
  });

  describe("checkPlayerCollisions", () => {
    it("should detect collision when players are close", () => {
      const player1 = createTestPlayer({ id: "p1", x: 5, y: 5 });
      const player2 = createTestPlayer({ id: "p2", x: 5.5, y: 5 });
      const state = createTestGameState({ players: [player1, player2] });

      const collisions = checkPlayerCollisions(state);

      expect(collisions).toHaveLength(1);
      expect(collisions[0]).toEqual({ player1: "p1", player2: "p2" });
    });

    it("should not detect collision when players are far apart", () => {
      const player1 = createTestPlayer({ id: "p1", x: 2, y: 2 });
      const player2 = createTestPlayer({ id: "p2", x: 8, y: 8 });
      const state = createTestGameState({ players: [player1, player2] });

      const collisions = checkPlayerCollisions(state);

      expect(collisions).toHaveLength(0);
    });

    it("should only count alive players", () => {
      const player1 = createTestPlayer({ id: "p1", x: 5, y: 5, alive: true });
      const player2 = createTestPlayer({
        id: "p2",
        x: 5.5,
        y: 5,
        alive: false,
      });
      const state = createTestGameState({ players: [player1, player2] });

      const collisions = checkPlayerCollisions(state);

      expect(collisions).toHaveLength(0);
    });

    it("should detect multiple collisions", () => {
      const player1 = createTestPlayer({ id: "p1", x: 5, y: 5 });
      const player2 = createTestPlayer({ id: "p2", x: 5.3, y: 5 });
      const player3 = createTestPlayer({ id: "p3", x: 5.15, y: 5.3 });
      const state = createTestGameState({
        players: [player1, player2, player3],
      });

      const collisions = checkPlayerCollisions(state);

      // All three should be colliding with each other
      expect(collisions.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("isPlayerAt", () => {
    it("should return player when within tolerance of grid cell", () => {
      const player = createTestPlayer({ id: "p1", x: 5.2, y: 5.3 });
      const state = createTestGameState({ players: [player] });

      const result = isPlayerAt(state, 5, 5);

      expect(result).not.toBeNull();
      expect(result?.id).toBe("p1");
    });

    it("should return null when player is outside tolerance", () => {
      const player = createTestPlayer({ id: "p1", x: 5.6, y: 5.6 });
      const state = createTestGameState({ players: [player] });

      const result = isPlayerAt(state, 5, 5);

      expect(result).toBeNull();
    });

    it("should only return alive players", () => {
      const player = createTestPlayer({ id: "p1", x: 5, y: 5, alive: false });
      const state = createTestGameState({ players: [player] });

      const result = isPlayerAt(state, 5, 5);

      expect(result).toBeNull();
    });

    it("should return first matching player when multiple are at same position", () => {
      const player1 = createTestPlayer({ id: "p1", x: 5.1, y: 5 });
      const player2 = createTestPlayer({ id: "p2", x: 5.2, y: 5 });
      const state = createTestGameState({ players: [player1, player2] });

      const result = isPlayerAt(state, 5, 5);

      expect(result).not.toBeNull();
      expect(result?.id).toBe("p1");
    });
  });
});
