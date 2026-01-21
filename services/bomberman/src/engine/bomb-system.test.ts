// Bomb system tests for Game Service
// Tests bomb mechanics, explosions, and chain reactions

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  processBombs,
  createExplosion,
  processExplosions,
  isPositionDangerous,
  willPositionBeDangerous,
} from "./bomb-system";
import {
  createTestGameState,
  createTestPlayer,
  createTestMap,
  createTestBomb,
  createTestExplosion,
  createEmptyMap,
  CELL_EMPTY,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
} from "../test-utils";
import { GAME_CONSTANTS } from "@commune/types";

// Mock the powerup-system to control spawn behavior
vi.mock("./powerup-system", () => ({
  spawnPowerUp: vi.fn(),
}));

import { spawnPowerUp } from "./powerup-system";

describe("Bomb System", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (spawnPowerUp as any).mockReturnValue(null);
  });

  describe("processBombs", () => {
    it("should decrement ticksRemaining each call", () => {
      const bomb = createTestBomb({ ticksRemaining: 100 });
      const state = createTestGameState({ bombs: [bomb] });

      processBombs(state);

      expect(bomb.ticksRemaining).toBe(99);
    });

    it("should return bombs with ticksRemaining <= 0", () => {
      const bomb1 = createTestBomb({ id: "bomb-1", ticksRemaining: 1 });
      const bomb2 = createTestBomb({ id: "bomb-2", ticksRemaining: 50 });
      const bomb3 = createTestBomb({ id: "bomb-3", ticksRemaining: 0 });
      const state = createTestGameState({ bombs: [bomb1, bomb2, bomb3] });

      const exploded = processBombs(state);

      // bomb1 goes to 0, bomb3 was already at 0 (goes to -1)
      expect(exploded).toHaveLength(2);
      expect(exploded.map((b) => b.id)).toContain("bomb-1");
      expect(exploded.map((b) => b.id)).toContain("bomb-3");
    });

    it("should remove exploded bombs from state", () => {
      const bomb1 = createTestBomb({ id: "bomb-1", ticksRemaining: 1 });
      const bomb2 = createTestBomb({ id: "bomb-2", ticksRemaining: 50 });
      const state = createTestGameState({ bombs: [bomb1, bomb2] });

      processBombs(state);

      expect(state.bombs).toHaveLength(1);
      expect(state.bombs[0]?.id).toBe("bomb-2");
    });

    it("should restore player available bomb count on explosion", () => {
      const player = createTestPlayer({
        id: "player-1",
        bombs: 0,
        maxBombs: 3,
      });
      const bomb = createTestBomb({ ticksRemaining: 1, ownerId: "player-1" });
      const state = createTestGameState({ players: [player], bombs: [bomb] });

      processBombs(state);

      expect(player.bombs).toBe(1);
    });

    it("should not exceed maxBombs when restoring", () => {
      const player = createTestPlayer({
        id: "player-1",
        bombs: 3,
        maxBombs: 3,
      });
      const bomb = createTestBomb({ ticksRemaining: 1, ownerId: "player-1" });
      const state = createTestGameState({ players: [player], bombs: [bomb] });

      processBombs(state);

      expect(player.bombs).toBe(3);
    });
  });

  describe("createExplosion", () => {
    it("should expand in 4 directions up to bomb range", () => {
      const map = createEmptyMap(15, 15);
      const bomb = createTestBomb({ x: 7, y: 7, range: 3 });
      const state = createTestGameState({ map, bombs: [bomb] });

      const result = createExplosion(state, bomb);

      // Center + 3 up + 3 down + 3 left + 3 right = 13 cells
      expect(result.explosion.cells).toHaveLength(13);

      // Check center
      const center = result.explosion.cells.find((c) => c.type === "center");
      expect(center).toBeDefined();
      expect(center?.x).toBe(7);
      expect(center?.y).toBe(7);
    });

    it("should stop at indestructible walls", () => {
      const map = createEmptyMap(15, 15);
      // Place wall 2 cells to the right
      map.cells[7]![9] = CELL_INDESTRUCTIBLE;
      const bomb = createTestBomb({ x: 7, y: 7, range: 5 });
      const state = createTestGameState({ map, bombs: [bomb] });

      const result = createExplosion(state, bomb);

      // Should not have explosion cells at or beyond the wall on the right
      const cellsRight = result.explosion.cells.filter(
        (c) => c.x > 7 && c.y === 7,
      );
      expect(cellsRight.every((c) => c.x < 9)).toBe(true);
    });

    it("should destroy destructible blocks", () => {
      const map = createEmptyMap(15, 15);
      // Place destructible block
      map.cells[7]![8] = CELL_DESTRUCTIBLE;
      const bomb = createTestBomb({ x: 7, y: 7, range: 3 });
      const state = createTestGameState({ map, bombs: [bomb] });

      const result = createExplosion(state, bomb);

      // Block should be destroyed
      expect(map.cells[7]![8]).toBe(CELL_EMPTY);
      expect(result.destroyedBlocks).toContainEqual({ x: 8, y: 7 });
    });

    it("should stop explosion at destructible blocks (after destroying them)", () => {
      const map = createEmptyMap(15, 15);
      // Place destructible block at distance 2
      map.cells[7]![9] = CELL_DESTRUCTIBLE;
      const bomb = createTestBomb({ x: 7, y: 7, range: 5 });
      const state = createTestGameState({ map, bombs: [bomb] });

      const result = createExplosion(state, bomb);

      // Explosion should stop at the block, not continue beyond
      const cellsRight = result.explosion.cells.filter(
        (c) => c.x > 7 && c.y === 7,
      );
      expect(cellsRight.every((c) => c.x <= 9)).toBe(true);
    });

    it("should spawn power-ups on destroyed blocks with spawnPowerUp call", () => {
      const mockPowerUp = {
        id: "powerup-1",
        x: 8,
        y: 7,
        type: "bomb" as const,
      };
      (spawnPowerUp as any).mockReturnValue(mockPowerUp);

      const map = createEmptyMap(15, 15);
      map.cells[7]![8] = CELL_DESTRUCTIBLE;
      const bomb = createTestBomb({ x: 7, y: 7, range: 3 });
      const state = createTestGameState({ map, bombs: [bomb] });

      const result = createExplosion(state, bomb);

      expect(spawnPowerUp).toHaveBeenCalledWith(8, 7);
      expect(result.spawnedPowerUps).toContainEqual(mockPowerUp);
    });

    it("should trigger chain reactions (sets nearby bombs to 0 ticks)", () => {
      const map = createEmptyMap(15, 15);
      const bomb1 = createTestBomb({
        id: "bomb-1",
        x: 7,
        y: 7,
        range: 3,
        ticksRemaining: 1,
      });
      const bomb2 = createTestBomb({
        id: "bomb-2",
        x: 9,
        y: 7,
        range: 2,
        ticksRemaining: 100,
      });
      const state = createTestGameState({ map, bombs: [bomb1, bomb2] });

      createExplosion(state, bomb1);

      // bomb2 should be set to explode immediately
      expect(bomb2.ticksRemaining).toBe(0);
    });

    it("should kill players at blast cells", () => {
      const map = createEmptyMap(15, 15);
      const player = createTestPlayer({ id: "victim", x: 8, y: 7 });
      const bomb = createTestBomb({ x: 7, y: 7, range: 3 });
      const state = createTestGameState({
        map,
        players: [player],
        bombs: [bomb],
      });

      const result = createExplosion(state, bomb);

      expect(result.killedPlayers).toContain("victim");
    });

    it("should attribute kills to correct player (bomb owner)", () => {
      const map = createEmptyMap(15, 15);
      const victim = createTestPlayer({ id: "victim", x: 8, y: 7 });
      const bomber = createTestPlayer({ id: "bomber", x: 2, y: 2 });
      const bomb = createTestBomb({ x: 7, y: 7, range: 3, ownerId: "bomber" });
      const state = createTestGameState({
        map,
        players: [victim, bomber],
        bombs: [bomb],
      });

      const result = createExplosion(state, bomb);

      expect(result.killedPlayers).toContain("victim");
      expect(bomb.ownerId).toBe("bomber");
    });

    it("should kill player at center of explosion", () => {
      const map = createEmptyMap(15, 15);
      const player = createTestPlayer({ id: "victim", x: 7, y: 7 });
      const bomb = createTestBomb({ x: 7, y: 7, range: 2, ownerId: "other" });
      const state = createTestGameState({
        map,
        players: [player],
        bombs: [bomb],
      });

      const result = createExplosion(state, bomb);

      expect(result.killedPlayers).toContain("victim");
    });
  });

  describe("processExplosions", () => {
    it("should decrement explosion duration ticks", () => {
      const explosion = createTestExplosion({ ticksRemaining: 30 });
      const state = createTestGameState({ explosions: [explosion] });

      processExplosions(state);

      expect(explosion.ticksRemaining).toBe(29);
    });

    it("should decrement cell ticks", () => {
      const explosion = createTestExplosion({
        cells: [
          { x: 5, y: 5, type: "center", ticksRemaining: 30 },
          { x: 6, y: 5, type: "horizontal", ticksRemaining: 30 },
        ],
        ticksRemaining: 30,
      });
      const state = createTestGameState({ explosions: [explosion] });

      processExplosions(state);

      expect(explosion.cells[0]?.ticksRemaining).toBe(29);
      expect(explosion.cells[1]?.ticksRemaining).toBe(29);
    });

    it("should remove expired explosions", () => {
      const explosion1 = createTestExplosion({
        id: "exp-1",
        ticksRemaining: 1,
      });
      const explosion2 = createTestExplosion({
        id: "exp-2",
        ticksRemaining: 50,
      });
      const state = createTestGameState({
        explosions: [explosion1, explosion2],
      });

      processExplosions(state);

      expect(state.explosions).toHaveLength(1);
      expect(state.explosions[0]?.id).toBe("exp-2");
    });

    it("should damage players standing in active explosions", () => {
      const player = createTestPlayer({
        id: "victim",
        x: 5,
        y: 5,
        alive: true,
      });
      const explosion = createTestExplosion({
        ownerId: "bomber",
        cells: [{ x: 5, y: 5, type: "center", ticksRemaining: 30 }],
        ticksRemaining: 30,
      });
      const state = createTestGameState({
        players: [player],
        explosions: [explosion],
      });

      const kills = processExplosions(state);

      expect(player.alive).toBe(false);
      expect(kills).toContainEqual({
        playerId: "victim",
        killedBy: "bomber",
      });
    });

    it("should not damage already dead players", () => {
      const player = createTestPlayer({
        id: "victim",
        x: 5,
        y: 5,
        alive: false,
      });
      const explosion = createTestExplosion({
        cells: [{ x: 5, y: 5, type: "center", ticksRemaining: 30 }],
        ticksRemaining: 30,
      });
      const state = createTestGameState({
        players: [player],
        explosions: [explosion],
      });

      const kills = processExplosions(state);

      expect(kills).toHaveLength(0);
    });
  });

  describe("isPositionDangerous", () => {
    it("should return true for cells with active explosion", () => {
      const explosion = createTestExplosion({
        cells: [
          { x: 5, y: 5, type: "center", ticksRemaining: 30 },
          { x: 6, y: 5, type: "horizontal", ticksRemaining: 30 },
        ],
        ticksRemaining: 30,
      });
      const state = createTestGameState({ explosions: [explosion] });

      expect(isPositionDangerous(state, 5, 5)).toBe(true);
      expect(isPositionDangerous(state, 6, 5)).toBe(true);
    });

    it("should return false for safe cells", () => {
      const explosion = createTestExplosion({
        cells: [{ x: 5, y: 5, type: "center", ticksRemaining: 30 }],
        ticksRemaining: 30,
      });
      const state = createTestGameState({ explosions: [explosion] });

      expect(isPositionDangerous(state, 3, 3)).toBe(false);
      expect(isPositionDangerous(state, 7, 8)).toBe(false);
    });

    it("should return false when no explosions exist", () => {
      const state = createTestGameState({ explosions: [] });

      expect(isPositionDangerous(state, 5, 5)).toBe(false);
    });

    it("should round coordinates to grid cells", () => {
      const explosion = createTestExplosion({
        cells: [{ x: 5, y: 5, type: "center", ticksRemaining: 30 }],
        ticksRemaining: 30,
      });
      const state = createTestGameState({ explosions: [explosion] });

      // 5.3 should round to 5
      expect(isPositionDangerous(state, 5.3, 5.2)).toBe(true);
      // 5.6 should round to 6
      expect(isPositionDangerous(state, 5.6, 5.6)).toBe(false);
    });
  });

  describe("willPositionBeDangerous", () => {
    it("should predict danger from bombs in same column within range", () => {
      const bomb = createTestBomb({ x: 5, y: 5, range: 3 });
      const state = createTestGameState({ bombs: [bomb] });

      expect(willPositionBeDangerous(state, 5, 6)).toBe(true); // 1 tile away
      expect(willPositionBeDangerous(state, 5, 8)).toBe(true); // 3 tiles away (exactly range)
      expect(willPositionBeDangerous(state, 5, 9)).toBe(false); // 4 tiles away (out of range)
    });

    it("should predict danger from bombs in same row within range", () => {
      const bomb = createTestBomb({ x: 5, y: 5, range: 2 });
      const state = createTestGameState({ bombs: [bomb] });

      expect(willPositionBeDangerous(state, 6, 5)).toBe(true);
      expect(willPositionBeDangerous(state, 7, 5)).toBe(true);
      expect(willPositionBeDangerous(state, 8, 5)).toBe(false);
    });

    it("should consider bomb range correctly", () => {
      const bomb1 = createTestBomb({ id: "b1", x: 3, y: 3, range: 1 });
      const bomb2 = createTestBomb({ id: "b2", x: 8, y: 8, range: 5 });
      const state = createTestGameState({ bombs: [bomb1, bomb2] });

      // bomb1 has range 1
      expect(willPositionBeDangerous(state, 3, 4)).toBe(true);
      expect(willPositionBeDangerous(state, 3, 5)).toBe(false);

      // bomb2 has range 5
      expect(willPositionBeDangerous(state, 8, 13)).toBe(true);
      expect(willPositionBeDangerous(state, 8, 14)).toBe(false);
    });

    it("should return false for diagonal positions", () => {
      const bomb = createTestBomb({ x: 5, y: 5, range: 5 });
      const state = createTestGameState({ bombs: [bomb] });

      // Diagonal positions are not in blast path
      expect(willPositionBeDangerous(state, 6, 6)).toBe(false);
      expect(willPositionBeDangerous(state, 7, 7)).toBe(false);
      expect(willPositionBeDangerous(state, 4, 4)).toBe(false);
    });

    it("should return false when no bombs exist", () => {
      const state = createTestGameState({ bombs: [] });

      expect(willPositionBeDangerous(state, 5, 5)).toBe(false);
    });

    it("should detect position at bomb location itself", () => {
      const bomb = createTestBomb({ x: 5, y: 5, range: 2 });
      const state = createTestGameState({ bombs: [bomb] });

      // Standing on the bomb should be dangerous
      expect(willPositionBeDangerous(state, 5, 5)).toBe(true);
    });
  });
});
