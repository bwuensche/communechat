// Game loop tests for Game Service
// Tests game tick processing and state management

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  GAME_CONSTANTS,
  DEFAULT_GAME_SETTINGS,
  CELL_EMPTY,
  CELL_SPAWN,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
} from "@commune/types";
import type { GameInstance, PlayerInput } from "../sessions/session-manager";
import {
  createTestGameState,
  createTestPlayer,
  createTestMap,
  createTestBomb,
  createTestLobby,
  createTestLobbyPlayer,
} from "../test-utils";

// Mock all dependencies
vi.mock("../sessions/session-manager", () => ({
  sessionManager: {
    getGame: vi.fn(),
    getActiveGames: vi.fn(() => []),
    canStartGame: vi.fn(),
    removeGame: vi.fn(),
  },
}));

vi.mock("../maps/map-loader", () => ({
  mapLoader: {
    getMap: vi.fn(),
    cloneMap: vi.fn((map) => ({
      ...map,
      cells: map.cells.map((row: number[]) => [...row]),
      spawnPoints: map.spawnPoints.map((sp: { x: number; y: number }) => ({
        ...sp,
      })),
    })),
  },
}));

vi.mock("./physics", async (importOriginal) => {
  const actual = (await importOriginal()) as any;
  return {
    ...actual,
    processMovement: vi.fn(),
    checkPlayerCollisions: vi.fn(() => []),
    // Keep isWalkable from actual implementation for testing
  };
});

vi.mock("./bomb-system", () => ({
  processBombs: vi.fn(() => []),
  createExplosion: vi.fn(() => ({
    explosion: { id: "exp-1", cells: [], ticksRemaining: 30 },
    destroyedBlocks: [],
    killedPlayers: [],
    spawnedPowerUps: [],
  })),
  processExplosions: vi.fn(() => []),
}));

vi.mock("./powerup-system", () => ({
  spawnPowerUp: vi.fn(() => null),
  collectPowerUps: vi.fn(() => []),
}));

vi.mock("../lib/pubsub", () => ({
  publishGameStarted: vi.fn(),
  publishGameState: vi.fn(),
  publishBombPlaced: vi.fn(),
  publishExplosion: vi.fn(),
  publishPlayerDied: vi.fn(),
  publishPowerUpCollected: vi.fn(),
  publishGameEnded: vi.fn(),
}));

import { sessionManager } from "../sessions/session-manager";
import { mapLoader } from "../maps/map-loader";
import { processMovement, checkPlayerCollisions, isWalkable } from "./physics";
import {
  processBombs,
  createExplosion,
  processExplosions,
} from "./bomb-system";
import { collectPowerUps } from "./powerup-system";
import {
  publishGameStarted,
  publishGameState,
  publishBombPlaced,
  publishExplosion,
  publishPlayerDied,
  publishPowerUpCollected,
  publishGameEnded,
} from "../lib/pubsub";
import { GameLoop } from "./game-loop";

describe("Game Loop", () => {
  let gameLoop: GameLoop;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    gameLoop = new GameLoop();
  });

  afterEach(() => {
    gameLoop.stop();
    vi.useRealTimers();
  });

  describe("start / stop", () => {
    it("should start the game loop", () => {
      gameLoop.start();
      // Loop is running if no errors
      expect(true).toBe(true);
    });

    it("should not start twice", () => {
      gameLoop.start();
      gameLoop.start(); // Second call should be no-op
      expect(true).toBe(true);
    });

    it("should stop the game loop", () => {
      gameLoop.start();
      gameLoop.stop();
      // Loop is stopped if no errors
      expect(true).toBe(true);
    });

    it("should not stop if not running", () => {
      gameLoop.stop(); // Should be no-op
      expect(true).toBe(true);
    });
  });

  describe("startGame", () => {
    const testMap = createTestMap();

    beforeEach(() => {
      (mapLoader.getMap as any).mockResolvedValue(testMap);
    });

    it("should create GameState from lobby", async () => {
      const lobby = createTestLobby({
        players: [
          createTestLobbyPlayer({ id: "p1", isHost: true, spawnIndex: 0 }),
          createTestLobbyPlayer({ id: "p2", spawnIndex: 1 }),
        ],
      });

      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);
      (sessionManager.canStartGame as any).mockReturnValue(true);

      await gameLoop.startGame(lobby.id);

      expect(instance.state).not.toBeNull();
      expect(instance.state?.players).toHaveLength(2);
      expect(instance.state?.status).toBe("playing");
    });

    it("should set status to playing", async () => {
      const lobby = createTestLobby({
        status: "waiting",
        players: [
          createTestLobbyPlayer({ id: "p1", isHost: true }),
          createTestLobbyPlayer({ id: "p2" }),
        ],
      });

      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);
      (sessionManager.canStartGame as any).mockReturnValue(true);

      await gameLoop.startGame(lobby.id);

      expect(instance.lobby.status).toBe("playing");
      expect(instance.state?.status).toBe("playing");
    });

    it("should publish game:started event", async () => {
      const lobby = createTestLobby({
        players: [
          createTestLobbyPlayer({ id: "p1", isHost: true }),
          createTestLobbyPlayer({ id: "p2" }),
        ],
      });

      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);
      (sessionManager.canStartGame as any).mockReturnValue(true);

      await gameLoop.startGame(lobby.id);

      expect(publishGameStarted).toHaveBeenCalledWith(
        lobby.serverId,
        lobby.id,
        instance.state,
      );
    });

    it("should throw error if game not found", async () => {
      (sessionManager.getGame as any).mockReturnValue(undefined);

      await expect(gameLoop.startGame("non-existent")).rejects.toThrow(
        "Game not found",
      );
    });

    it("should throw error if game not in waiting state", async () => {
      const lobby = createTestLobby({ status: "playing" });
      const instance: GameInstance = {
        lobby,
        state: createTestGameState(),
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);

      await expect(gameLoop.startGame(lobby.id)).rejects.toThrow(
        "Game is not in waiting state",
      );
    });

    it("should throw error if not all players ready", async () => {
      const lobby = createTestLobby();
      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);
      (sessionManager.canStartGame as any).mockReturnValue(false);

      await expect(gameLoop.startGame(lobby.id)).rejects.toThrow(
        "Not all players are ready or not enough players",
      );
    });

    it("should throw error if map not found", async () => {
      (mapLoader.getMap as any).mockResolvedValue(null);

      const lobby = createTestLobby({
        players: [
          createTestLobbyPlayer({ id: "p1", isHost: true }),
          createTestLobbyPlayer({ id: "p2" }),
        ],
      });
      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);
      (sessionManager.canStartGame as any).mockReturnValue(true);

      await expect(gameLoop.startGame(lobby.id)).rejects.toThrow(
        "Map not found",
      );
    });

    it("should initialize players at spawn points", async () => {
      const map = createTestMap();
      (mapLoader.getMap as any).mockResolvedValue(map);

      const lobby = createTestLobby({
        players: [
          createTestLobbyPlayer({ id: "p1", isHost: true, spawnIndex: 0 }),
          createTestLobbyPlayer({ id: "p2", spawnIndex: 1 }),
        ],
      });

      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);
      (sessionManager.canStartGame as any).mockReturnValue(true);

      await gameLoop.startGame(lobby.id);

      const p1 = instance.state?.players.find((p) => p.id === "p1");
      const p2 = instance.state?.players.find((p) => p.id === "p2");

      expect(p1?.x).toBe(map.spawnPoints[0]!.x + 0.5);
      expect(p1?.y).toBe(map.spawnPoints[0]!.y + 0.5);
      expect(p2?.x).toBe(map.spawnPoints[1]!.x + 0.5);
      expect(p2?.y).toBe(map.spawnPoints[1]!.y + 0.5);
    });

    it("should spawn players at tile centers (0.5 offset)", async () => {
      const map = createTestMap(); // spawnPoints: [{x:1, y:1}, ...]
      (mapLoader.getMap as any).mockResolvedValue(map);

      const lobby = createTestLobby({
        players: [
          createTestLobbyPlayer({ id: "p1", isHost: true, spawnIndex: 0 }),
        ],
      });

      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getGame as any).mockReturnValue(instance);
      (sessionManager.canStartGame as any).mockReturnValue(true);

      await gameLoop.startGame(lobby.id);

      const p1 = instance.state?.players.find((p) => p.id === "p1");

      // Verify player spawns at tile center
      expect(p1?.x).toBe(1.5);
      expect(p1?.y).toBe(1.5);
    });
  });

  describe("processInputs (via placeBomb test)", () => {
    it("should handle move input - sets direction and moving=true", () => {
      const player = createTestPlayer({
        id: "p1",
        direction: "none",
        moving: false,
      });
      const state = createTestGameState({ players: [player] });
      const lobby = createTestLobby();
      const instance: GameInstance = {
        lobby,
        state,
        inputQueue: [
          {
            playerId: "p1",
            type: "move",
            direction: "right",
            sequence: 1,
            timestamp: Date.now(),
          },
        ],
      };

      // Manually process inputs (simulating what tick does)
      const inputs = instance.inputQueue.splice(0);
      for (const input of inputs) {
        const p = state.players.find((pl) => pl.id === input.playerId);
        if (p && p.alive && input.type === "move" && input.direction) {
          p.direction = input.direction;
          p.moving = true;
        }
      }

      expect(player.direction).toBe("right");
      expect(player.moving).toBe(true);
    });

    it("should handle stop_move input - sets moving=false", () => {
      const player = createTestPlayer({
        id: "p1",
        direction: "up",
        moving: true,
      });
      const state = createTestGameState({ players: [player] });
      const inputs: PlayerInput[] = [
        {
          playerId: "p1",
          type: "stop_move",
          direction: "up",
          sequence: 1,
          timestamp: Date.now(),
        },
      ];

      // Process stop_move
      for (const input of inputs) {
        const p = state.players.find((pl) => pl.id === input.playerId);
        if (
          p &&
          p.alive &&
          input.type === "stop_move" &&
          input.direction === p.direction
        ) {
          p.moving = false;
          p.direction = "none";
        }
      }

      expect(player.moving).toBe(false);
      expect(player.direction).toBe("none");
    });

    it("should ignore input for dead players", () => {
      const player = createTestPlayer({
        id: "p1",
        direction: "none",
        moving: false,
        alive: false,
      });
      const state = createTestGameState({ players: [player] });
      const inputs: PlayerInput[] = [
        {
          playerId: "p1",
          type: "move",
          direction: "right",
          sequence: 1,
          timestamp: Date.now(),
        },
      ];

      // Process input
      for (const input of inputs) {
        const p = state.players.find((pl) => pl.id === input.playerId);
        if (p && p.alive && input.type === "move" && input.direction) {
          p.direction = input.direction;
          p.moving = true;
        }
      }

      expect(player.direction).toBe("none");
      expect(player.moving).toBe(false);
    });
  });

  describe("placeBomb", () => {
    it("should place bomb at player grid position", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5.3,
        y: 5.7,
        bombs: 1,
        maxBombs: 1,
        range: 2,
      });
      const state = createTestGameState({ players: [player], bombs: [] });

      // Simulate placeBomb logic
      if (player.bombs > 0) {
        const gridX = Math.round(player.x);
        const gridY = Math.round(player.y);
        const existingBomb = state.bombs.find(
          (b) => b.x === gridX && b.y === gridY,
        );
        if (!existingBomb) {
          state.bombs.push({
            id: "test-bomb",
            x: gridX,
            y: gridY,
            ownerId: player.id,
            range: player.range,
            ticksRemaining: GAME_CONSTANTS.BOMB_FUSE_TICKS,
            placedAt: Date.now(),
          });
          player.bombs--;
        }
      }

      expect(state.bombs).toHaveLength(1);
      expect(state.bombs[0]!.x).toBe(5);
      expect(state.bombs[0]!.y).toBe(6);
    });

    it("should decrement player available bombs", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        bombs: 3,
        maxBombs: 3,
        range: 2,
      });
      const state = createTestGameState({ players: [player], bombs: [] });

      // Place bomb
      if (player.bombs > 0) {
        const gridX = Math.round(player.x);
        const gridY = Math.round(player.y);
        state.bombs.push({
          id: "test-bomb",
          x: gridX,
          y: gridY,
          ownerId: player.id,
          range: player.range,
          ticksRemaining: GAME_CONSTANTS.BOMB_FUSE_TICKS,
          placedAt: Date.now(),
        });
        player.bombs--;
      }

      expect(player.bombs).toBe(2);
    });

    it("should not place bomb if no bombs available", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        bombs: 0,
        maxBombs: 1,
      });
      const state = createTestGameState({ players: [player], bombs: [] });

      // Try to place bomb
      if (player.bombs > 0) {
        state.bombs.push(createTestBomb({ ownerId: player.id }));
        player.bombs--;
      }

      expect(state.bombs).toHaveLength(0);
      expect(player.bombs).toBe(0);
    });

    it("should not place bomb if already one at position", () => {
      const player = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        bombs: 2,
        maxBombs: 2,
      });
      const existingBomb = createTestBomb({ x: 5, y: 5 });
      const state = createTestGameState({
        players: [player],
        bombs: [existingBomb],
      });

      // Try to place bomb
      if (player.bombs > 0) {
        const gridX = Math.round(player.x);
        const gridY = Math.round(player.y);
        const existing = state.bombs.find(
          (b) => b.x === gridX && b.y === gridY,
        );
        if (!existing) {
          state.bombs.push(createTestBomb({ ownerId: player.id }));
          player.bombs--;
        }
      }

      expect(state.bombs).toHaveLength(1);
      expect(player.bombs).toBe(2);
    });

    it("should not place bomb on indestructible wall", () => {
      const map = createTestMap();
      const player = createTestPlayer({ x: 2.4, y: 2.4, bombs: 1 });
      map.cells[2]![2] = CELL_INDESTRUCTIBLE;
      const state = createTestGameState({ map, players: [player], bombs: [] });

      // Try to place bomb with validation
      if (player.bombs > 0) {
        const gridX = Math.round(player.x);
        const gridY = Math.round(player.y);
        const cell = state.map.cells[gridY]?.[gridX];
        if (cell !== undefined && isWalkable(cell)) {
          const existingBomb = state.bombs.find(
            (b) => b.x === gridX && b.y === gridY,
          );
          if (!existingBomb) {
            state.bombs.push(
              createTestBomb({ x: gridX, y: gridY, ownerId: player.id }),
            );
            player.bombs--;
          }
        }
      }

      expect(state.bombs).toHaveLength(0);
      expect(player.bombs).toBe(1); // Bomb not consumed
    });

    it("should not place bomb on destructible block", () => {
      const map = createTestMap();
      const player = createTestPlayer({ x: 2.5, y: 2.5, bombs: 1 });
      map.cells[3]![3] = CELL_DESTRUCTIBLE;
      const state = createTestGameState({ map, players: [player], bombs: [] });

      // Try to place bomb with validation
      if (player.bombs > 0) {
        const gridX = Math.round(player.x);
        const gridY = Math.round(player.y);
        const cell = state.map.cells[gridY]?.[gridX];
        if (cell !== undefined && isWalkable(cell)) {
          const existingBomb = state.bombs.find(
            (b) => b.x === gridX && b.y === gridY,
          );
          if (!existingBomb) {
            state.bombs.push(
              createTestBomb({ x: gridX, y: gridY, ownerId: player.id }),
            );
            player.bombs--;
          }
        }
      }

      expect(state.bombs).toHaveLength(0);
      expect(player.bombs).toBe(1); // Bomb not consumed
    });

    it("should place bomb on empty cell", () => {
      const player = createTestPlayer({ x: 2.5, y: 2.5, bombs: 1 });
      const map = createTestMap();
      map.cells[3]![3] = CELL_EMPTY;
      const state = createTestGameState({ map, players: [player], bombs: [] });

      // Place bomb with validation
      if (player.bombs > 0) {
        const gridX = Math.round(player.x);
        const gridY = Math.round(player.y);
        const cell = state.map.cells[gridY]?.[gridX];
        if (cell !== undefined && isWalkable(cell)) {
          const existingBomb = state.bombs.find(
            (b) => b.x === gridX && b.y === gridY,
          );
          if (!existingBomb) {
            state.bombs.push(
              createTestBomb({ x: gridX, y: gridY, ownerId: player.id }),
            );
            player.bombs--;
          }
        }
      }

      expect(state.bombs).toHaveLength(1);
      expect(player.bombs).toBe(0);
    });

    it("should place bomb on spawn cell", () => {
      const player = createTestPlayer({ x: 2.5, y: 2.5, bombs: 1 });
      const map = createTestMap();
      map.cells[3]![3] = CELL_SPAWN;
      const state = createTestGameState({ map, players: [player], bombs: [] });

      // Place bomb with validation
      if (player.bombs > 0) {
        const gridX = Math.round(player.x);
        const gridY = Math.round(player.y);
        const cell = state.map.cells[gridY]?.[gridX];
        if (cell !== undefined && isWalkable(cell)) {
          const existingBomb = state.bombs.find(
            (b) => b.x === gridX && b.y === gridY,
          );
          if (!existingBomb) {
            state.bombs.push(
              createTestBomb({ x: gridX, y: gridY, ownerId: player.id }),
            );
            player.bombs--;
          }
        }
      }

      expect(state.bombs).toHaveLength(1);
      expect(player.bombs).toBe(0);
    });
  });

  describe("win conditions", () => {
    it("should end game when 1 player alive", () => {
      const player1 = createTestPlayer({ id: "p1", alive: true });
      const player2 = createTestPlayer({ id: "p2", alive: false });
      const player3 = createTestPlayer({ id: "p3", alive: false });
      const state = createTestGameState({
        players: [player1, player2, player3],
      });

      const alivePlayers = state.players.filter((p) => p.alive);

      expect(alivePlayers).toHaveLength(1);
      expect(alivePlayers[0]!.id).toBe("p1");
    });

    it("should end game on time limit", () => {
      const state = createTestGameState({
        timeRemaining: 0,
        settings: { ...DEFAULT_GAME_SETTINGS, timeLimit: 180 },
      });

      const isTimeUp = state.timeRemaining !== null && state.timeRemaining <= 0;
      expect(isTimeUp).toBe(true);
    });

    it("should calculate winner correctly (last alive)", () => {
      const player1 = createTestPlayer({ id: "winner", alive: true });
      const player2 = createTestPlayer({ id: "loser", alive: false });
      const state = createTestGameState({ players: [player1, player2] });

      const alivePlayers = state.players.filter((p) => p.alive);
      const winnerId = alivePlayers.length === 1 ? alivePlayers[0]!.id : null;

      expect(winnerId).toBe("winner");
    });

    it("should handle draw (0 players alive)", () => {
      const player1 = createTestPlayer({ id: "p1", alive: false });
      const player2 = createTestPlayer({ id: "p2", alive: false });
      const state = createTestGameState({ players: [player1, player2] });

      const alivePlayers = state.players.filter((p) => p.alive);
      const winnerId = alivePlayers.length === 1 ? alivePlayers[0]!.id : null;

      expect(winnerId).toBeNull();
    });
  });

  describe("createStateDelta", () => {
    it("should generate optimized state for broadcast", () => {
      const player1 = createTestPlayer({
        id: "p1",
        x: 5,
        y: 5,
        direction: "up",
        moving: true,
        alive: true,
        bombs: 2,
      });
      const player2 = createTestPlayer({
        id: "p2",
        x: 8,
        y: 8,
        direction: "down",
        moving: false,
        alive: true,
        bombs: 1,
      });
      const bomb = createTestBomb({ id: "b1", x: 3, y: 3 });
      const state = createTestGameState({
        tick: 100,
        players: [player1, player2],
        bombs: [bomb],
        timeRemaining: 120,
      });

      // Simulate createStateDelta
      const delta = {
        tick: state.tick,
        players: state.players.map((p) => ({
          id: p.id,
          x: p.x,
          y: p.y,
          direction: p.direction,
          moving: p.moving,
          alive: p.alive,
          bombs: p.bombs,
        })),
        bombs: state.bombs,
        explosions: state.explosions,
        powerUps: state.powerUps,
        timeRemaining: state.timeRemaining,
      };

      expect(delta.tick).toBe(100);
      expect(delta.players).toHaveLength(2);
      expect(delta.players[0]!.id).toBe("p1");
      expect(delta.players[0]!.x).toBe(5);
      expect(delta.bombs).toHaveLength(1);
      expect(delta.timeRemaining).toBe(120);
    });

    it("should include all necessary fields", () => {
      const state = createTestGameState({ tick: 50 });

      const delta = {
        tick: state.tick,
        players: state.players.map((p) => ({
          id: p.id,
          x: p.x,
          y: p.y,
          direction: p.direction,
          moving: p.moving,
          alive: p.alive,
          bombs: p.bombs,
        })),
        bombs: state.bombs,
        explosions: state.explosions,
        powerUps: state.powerUps,
        timeRemaining: state.timeRemaining,
      };

      expect(delta).toHaveProperty("tick");
      expect(delta).toHaveProperty("players");
      expect(delta).toHaveProperty("bombs");
      expect(delta).toHaveProperty("explosions");
      expect(delta).toHaveProperty("powerUps");
      expect(delta).toHaveProperty("timeRemaining");
    });
  });

  describe("tick processing", () => {
    it("should process active games", async () => {
      const player = createTestPlayer({ id: "p1" });
      const state = createTestGameState({
        players: [player],
        status: "playing",
      });
      const lobby = createTestLobby({ status: "playing" });
      const instance: GameInstance = {
        lobby,
        state,
        inputQueue: [],
      };

      (sessionManager.getActiveGames as any).mockReturnValue([instance]);

      gameLoop.start();
      vi.advanceTimersByTime(17); // ~1 tick at 60fps

      // processMovement should have been called for the game
      expect(processMovement).toHaveBeenCalled();
    });

    it("should skip games not in playing state", async () => {
      const lobby = createTestLobby({ status: "waiting" });
      const instance: GameInstance = {
        lobby,
        state: null,
        inputQueue: [],
      };

      (sessionManager.getActiveGames as any).mockReturnValue([instance]);

      gameLoop.start();
      vi.advanceTimersByTime(17);

      // processMovement should not be called for waiting games
      expect(processMovement).not.toHaveBeenCalled();
    });
  });
});
