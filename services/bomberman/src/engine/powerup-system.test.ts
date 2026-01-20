// Power-up system tests for Game Service
// Tests power-up spawning and collection

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  spawnPowerUp,
  collectPowerUps,
  getPowerUpAt,
  removePowerUp,
} from "./powerup-system";
import {
  createTestGameState,
  createTestPlayer,
  createTestPowerUp,
} from "../test-utils";
import { GAME_CONSTANTS, POWERUP_SPAWN_CHANCE } from "@commune/types";

describe("Power-up System", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("spawnPowerUp", () => {
    it("should spawn power-up approximately 25% of the time", () => {
      // Run many iterations to test probability
      const iterations = 1000;
      let spawned = 0;

      for (let i = 0; i < iterations; i++) {
        const powerUp = spawnPowerUp(5, 5);
        if (powerUp !== null) {
          spawned++;
        }
      }

      // With 25% chance, expect roughly 250 spawns (+/- margin)
      const expectedMin = iterations * POWERUP_SPAWN_CHANCE * 0.7;
      const expectedMax = iterations * POWERUP_SPAWN_CHANCE * 1.3;

      expect(spawned).toBeGreaterThanOrEqual(expectedMin);
      expect(spawned).toBeLessThanOrEqual(expectedMax);
    });

    it("should return null when spawn fails (random > POWERUP_SPAWN_CHANCE)", () => {
      // Mock Math.random to always return > 0.25
      vi.spyOn(Math, "random").mockReturnValue(0.5);

      const powerUp = spawnPowerUp(5, 5);

      expect(powerUp).toBeNull();
    });

    it("should return power-up when spawn succeeds", () => {
      // Mock Math.random to always succeed spawn check, then type check
      vi.spyOn(Math, "random")
        .mockReturnValueOnce(0.1) // Pass spawn chance
        .mockReturnValueOnce(0.2); // Type selection (bomb)

      const powerUp = spawnPowerUp(5, 5);

      expect(powerUp).not.toBeNull();
      expect(powerUp?.x).toBe(5);
      expect(powerUp?.y).toBe(5);
    });

    it("should have weighted distribution (40% bomb, 40% range, 20% speed)", () => {
      const iterations = 1000;
      const counts = { bomb: 0, range: 0, speed: 0 };

      // Always pass spawn check
      vi.spyOn(Math, "random").mockImplementation(() => {
        // First call is spawn check (always pass), second is type
        const value = Math.random();
        return value;
      });

      // Restore and test distribution
      vi.restoreAllMocks();

      for (let i = 0; i < iterations; i++) {
        // Force spawn
        vi.spyOn(Math, "random")
          .mockReturnValueOnce(0.1) // Pass spawn check
          .mockReturnValueOnce(Math.random()); // Random for type

        const powerUp = spawnPowerUp(5, 5);
        if (powerUp) {
          counts[powerUp.type]++;
        }

        vi.restoreAllMocks();
      }

      // All should have spawned since we forced spawn check
      const total = counts.bomb + counts.range + counts.speed;

      // bomb should be ~40%
      expect(counts.bomb / total).toBeCloseTo(0.4, 1);
      // range should be ~40%
      expect(counts.range / total).toBeCloseTo(0.4, 1);
      // speed should be ~20%
      expect(counts.speed / total).toBeCloseTo(0.2, 1);
    });

    it("should assign unique IDs", () => {
      const ids = new Set<string>();

      for (let i = 0; i < 100; i++) {
        vi.spyOn(Math, "random")
          .mockReturnValueOnce(0.1) // Pass spawn check
          .mockReturnValueOnce(0.5); // Type

        const powerUp = spawnPowerUp(5, 5);
        if (powerUp) {
          expect(ids.has(powerUp.id)).toBe(false);
          ids.add(powerUp.id);
        }

        vi.restoreAllMocks();
      }
    });

    it("should spawn bomb type when typeRoll < 0.4", () => {
      vi.spyOn(Math, "random")
        .mockReturnValueOnce(0.1) // Pass spawn check
        .mockReturnValueOnce(0.2); // Type selection

      const powerUp = spawnPowerUp(5, 5);

      expect(powerUp?.type).toBe("bomb");
    });

    it("should spawn range type when 0.4 <= typeRoll < 0.8", () => {
      vi.spyOn(Math, "random")
        .mockReturnValueOnce(0.1) // Pass spawn check
        .mockReturnValueOnce(0.5); // Type selection (0.5 is in range 0.4-0.8)

      const powerUp = spawnPowerUp(5, 5);

      expect(powerUp?.type).toBe("range");
    });

    it("should spawn speed type when typeRoll >= 0.8", () => {
      vi.spyOn(Math, "random")
        .mockReturnValueOnce(0.1) // Pass spawn check
        .mockReturnValueOnce(0.9); // Type selection

      const powerUp = spawnPowerUp(5, 5);

      expect(powerUp?.type).toBe("speed");
    });
  });

  describe("collectPowerUps", () => {
    it("should collect when player distance < 0.5", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5.2,
        y: 5.2,
        alive: true,
      });
      const powerUp = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "bomb",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      const collected = collectPowerUps(state);

      expect(collected).toHaveLength(1);
      expect(collected[0]!.player.id).toBe("p1");
      expect(collected[0]!.powerUp.id).toBe("pu1");
    });

    it("should not collect when distance >= 0.5", () => {
      const player = createTestPlayer({ id: "p1", x: 6, y: 6, alive: true });
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      const collected = collectPowerUps(state);

      expect(collected).toHaveLength(0);
    });

    it("should only allow one player to collect each power-up", () => {
      const player1 = createTestPlayer({ id: "p1", x: 5.1, y: 5, alive: true });
      const player2 = createTestPlayer({ id: "p2", x: 5.2, y: 5, alive: true });
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({
        players: [player1, player2],
        powerUps: [powerUp],
      });

      const collected = collectPowerUps(state);

      // Only one should collect
      expect(collected).toHaveLength(1);
      // First player in array collects (p1)
      expect(collected[0]!.player.id).toBe("p1");
    });

    it("should remove power-up after collection", () => {
      const player = createTestPlayer({ id: "p1", x: 5, y: 5, alive: true });
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      collectPowerUps(state);

      expect(state.powerUps).toHaveLength(0);
    });

    it("should not collect if player is dead", () => {
      const player = createTestPlayer({ id: "p1", x: 5, y: 5, alive: false });
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      const collected = collectPowerUps(state);

      expect(collected).toHaveLength(0);
      expect(state.powerUps).toHaveLength(1);
    });

    it("should apply bomb power-up effect", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        alive: true,
        bombs: 1,
        maxBombs: 1,
      });
      const powerUp = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "bomb",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      collectPowerUps(state);

      expect(player.maxBombs).toBe(2);
      expect(player.bombs).toBe(2);
    });

    it("should apply range power-up effect", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        alive: true,
        range: 2,
      });
      const powerUp = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "range",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      collectPowerUps(state);

      expect(player.range).toBe(3);
    });

    it("should apply speed power-up effect", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        alive: true,
        speed: 1.0,
      });
      const powerUp = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "speed",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      collectPowerUps(state);

      expect(player.speed).toBeCloseTo(1.0 + GAME_CONSTANTS.SPEED_BOOST);
    });

    it("should not exceed max bombs cap", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        alive: true,
        bombs: GAME_CONSTANTS.MAX_BOMBS,
        maxBombs: GAME_CONSTANTS.MAX_BOMBS,
      });
      const powerUp = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "bomb",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      collectPowerUps(state);

      expect(player.maxBombs).toBe(GAME_CONSTANTS.MAX_BOMBS);
      expect(player.bombs).toBe(GAME_CONSTANTS.MAX_BOMBS);
    });

    it("should not exceed max range cap", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        alive: true,
        range: GAME_CONSTANTS.MAX_RANGE,
      });
      const powerUp = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "range",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      collectPowerUps(state);

      expect(player.range).toBe(GAME_CONSTANTS.MAX_RANGE);
    });

    it("should not exceed max speed cap", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        alive: true,
        speed: GAME_CONSTANTS.MAX_SPEED,
      });
      const powerUp = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "speed",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp],
      });

      collectPowerUps(state);

      expect(player.speed).toBe(GAME_CONSTANTS.MAX_SPEED);
    });

    it("should handle multiple power-ups", () => {
      const player = createTestPlayer({ id: "p1", x: 5, y: 5, alive: true });
      const powerUp1 = createTestPowerUp({
        id: "pu1",
        x: 5,
        y: 5,
        type: "bomb",
      });
      const powerUp2 = createTestPowerUp({
        id: "pu2",
        x: 8,
        y: 8,
        type: "range",
      });
      const state = createTestGameState({
        players: [player],
        powerUps: [powerUp1, powerUp2],
      });

      const collected = collectPowerUps(state);

      // Should only collect pu1 (player is at 5,5)
      expect(collected).toHaveLength(1);
      expect(state.powerUps).toHaveLength(1);
      expect(state.powerUps[0]!.id).toBe("pu2");
    });
  });

  describe("getPowerUpAt", () => {
    it("should return power-up at specified position", () => {
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({ powerUps: [powerUp] });

      const result = getPowerUpAt(state, 5, 5);

      expect(result).not.toBeNull();
      expect(result?.id).toBe("pu1");
    });

    it("should return null if no power-up at position", () => {
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({ powerUps: [powerUp] });

      const result = getPowerUpAt(state, 3, 3);

      expect(result).toBeNull();
    });

    it("should round coordinates to grid cells", () => {
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({ powerUps: [powerUp] });

      // 5.3 rounds to 5
      expect(getPowerUpAt(state, 5.3, 5.3)).not.toBeNull();
      // 5.6 rounds to 6
      expect(getPowerUpAt(state, 5.6, 5.6)).toBeNull();
    });

    it("should return null when no power-ups exist", () => {
      const state = createTestGameState({ powerUps: [] });

      const result = getPowerUpAt(state, 5, 5);

      expect(result).toBeNull();
    });
  });

  describe("removePowerUp", () => {
    it("should remove power-up by ID", () => {
      const powerUp1 = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const powerUp2 = createTestPowerUp({ id: "pu2", x: 8, y: 8 });
      const state = createTestGameState({ powerUps: [powerUp1, powerUp2] });

      removePowerUp(state, "pu1");

      expect(state.powerUps).toHaveLength(1);
      expect(state.powerUps[0]!.id).toBe("pu2");
    });

    it("should handle removing non-existent power-up", () => {
      const powerUp = createTestPowerUp({ id: "pu1", x: 5, y: 5 });
      const state = createTestGameState({ powerUps: [powerUp] });

      removePowerUp(state, "non-existent");

      expect(state.powerUps).toHaveLength(1);
    });
  });
});
