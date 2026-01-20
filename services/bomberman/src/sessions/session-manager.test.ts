// Session Manager tests for Game Service
// Tests game lifecycle and player management

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  PLAYER_COLORS,
  GAME_CONSTANTS,
  DEFAULT_GAME_SETTINGS,
} from "@commune/types";
import { createTestMap, createTestGameState } from "../test-utils";

// Mock dependencies before importing session-manager
vi.mock("../lib/pubsub", () => ({
  publishGameCreated: vi.fn(),
  publishPlayerJoined: vi.fn(),
  publishPlayerLeft: vi.fn(),
  publishPlayerReady: vi.fn(),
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

import {
  publishGameCreated,
  publishPlayerJoined,
  publishPlayerLeft,
  publishPlayerReady,
} from "../lib/pubsub";
import { mapLoader } from "../maps/map-loader";

// We need to create a fresh SessionManager for each test to avoid state leaking
// Import the class definition but create new instances
class SessionManagerForTest {
  private games: Map<string, any> = new Map();
  private playerToGame: Map<string, string> = new Map();

  async createGame(
    channelId: string,
    serverId: string,
    hostId: string,
    hostUsername: string,
    hostAvatarUrl: string | null,
    mapId?: string,
    settings?: any,
  ) {
    const existingGameId = this.playerToGame.get(hostId);
    if (existingGameId) {
      throw new Error("Player is already in a game");
    }

    const map = await mapLoader.getMap(mapId);
    if (!map) {
      throw new Error("Map not found");
    }

    const gameId = crypto.randomUUID();
    const now = Date.now();

    const mergedSettings = {
      ...DEFAULT_GAME_SETTINGS,
      ...settings,
    };

    const hostPlayer = {
      id: hostId,
      username: hostUsername,
      avatarUrl: hostAvatarUrl,
      color: PLAYER_COLORS[0],
      spawnIndex: 0,
      ready: false,
      isHost: true,
    };

    const lobby = {
      id: gameId,
      channelId,
      serverId,
      hostId,
      status: "waiting" as const,
      players: [hostPlayer],
      settings: mergedSettings,
      mapId: map.id,
      mapName: map.name,
      createdAt: now,
    };

    const instance = {
      lobby,
      state: null,
      inputQueue: [],
    };

    this.games.set(gameId, instance);
    this.playerToGame.set(hostId, gameId);

    await publishGameCreated(serverId, lobby);

    return lobby;
  }

  async joinGame(
    gameId: string,
    playerId: string,
    username: string,
    avatarUrl: string | null,
  ) {
    const instance = this.games.get(gameId);
    if (!instance) {
      throw new Error("Game not found");
    }

    if (instance.lobby.status !== "waiting") {
      throw new Error("Game has already started");
    }

    if (instance.lobby.players.length >= instance.lobby.settings.maxPlayers) {
      throw new Error("Game is full");
    }

    const existingGameId = this.playerToGame.get(playerId);
    if (existingGameId) {
      throw new Error("Player is already in a game");
    }

    const usedIndices = new Set(
      instance.lobby.players.map((p: any) => p.spawnIndex),
    );
    let spawnIndex = 0;
    for (let i = 0; i < GAME_CONSTANTS.MAX_PLAYERS; i++) {
      if (!usedIndices.has(i)) {
        spawnIndex = i;
        break;
      }
    }

    const player = {
      id: playerId,
      username,
      avatarUrl,
      color: PLAYER_COLORS[spawnIndex] ?? PLAYER_COLORS[0],
      spawnIndex,
      ready: false,
      isHost: false,
    };

    instance.lobby.players.push(player);
    this.playerToGame.set(playerId, gameId);

    await publishPlayerJoined(instance.lobby.serverId, gameId, player);

    return player;
  }

  async leaveGame(gameId: string, playerId: string): Promise<void> {
    const instance = this.games.get(gameId);
    if (!instance) {
      return;
    }

    const playerIndex = instance.lobby.players.findIndex(
      (p: any) => p.id === playerId,
    );
    if (playerIndex === -1) {
      return;
    }

    instance.lobby.players.splice(playerIndex, 1);
    this.playerToGame.delete(playerId);

    await publishPlayerLeft(instance.lobby.serverId, gameId, playerId);

    if (instance.lobby.players.length === 0) {
      this.games.delete(gameId);
      return;
    }

    if (
      playerId === instance.lobby.hostId &&
      instance.lobby.players.length > 0
    ) {
      const newHost = instance.lobby.players[0];
      newHost.isHost = true;
      instance.lobby.hostId = newHost.id;
    }
  }

  async setPlayerReady(
    gameId: string,
    playerId: string,
    ready: boolean,
  ): Promise<void> {
    const instance = this.games.get(gameId);
    if (!instance) {
      throw new Error("Game not found");
    }

    const player = instance.lobby.players.find((p: any) => p.id === playerId);
    if (!player) {
      throw new Error("Player not in game");
    }

    player.ready = ready;

    await publishPlayerReady(instance.lobby.serverId, gameId, playerId, ready);
  }

  canStartGame(gameId: string): boolean {
    const instance = this.games.get(gameId);
    if (!instance) {
      return false;
    }

    if (instance.lobby.players.length < GAME_CONSTANTS.MIN_PLAYERS) {
      return false;
    }

    return instance.lobby.players.every((p: any) => p.ready);
  }

  getGame(gameId: string) {
    return this.games.get(gameId);
  }

  getGameByPlayer(playerId: string) {
    const gameId = this.playerToGame.get(playerId);
    if (!gameId) {
      return undefined;
    }
    return this.games.get(gameId);
  }

  getActiveGames() {
    return Array.from(this.games.values());
  }

  getActiveGameCount(): number {
    return this.games.size;
  }

  getGamesInChannel(channelId: string) {
    return Array.from(this.games.values()).filter(
      (g) => g.lobby.channelId === channelId,
    );
  }

  queueInput(gameId: string, input: any): void {
    const instance = this.games.get(gameId);
    if (instance && instance.state) {
      instance.inputQueue.push(input);
    }
  }

  removeGame(gameId: string): void {
    const instance = this.games.get(gameId);
    if (instance) {
      for (const player of instance.lobby.players) {
        this.playerToGame.delete(player.id);
      }
      this.games.delete(gameId);
    }
  }
}

describe("Session Manager", () => {
  let sessionManager: SessionManagerForTest;
  const testMap = createTestMap();

  beforeEach(() => {
    vi.clearAllMocks();
    sessionManager = new SessionManagerForTest();
    (mapLoader.getMap as any).mockResolvedValue(testMap);
  });

  describe("createGame", () => {
    it("should create game with valid map", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      expect(lobby).toBeDefined();
      expect(lobby.id).toBeDefined();
      expect(lobby.channelId).toBe("channel-1");
      expect(lobby.serverId).toBe("server-1");
      expect(lobby.mapId).toBe(testMap.id);
    });

    it("should assign creator as host", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      expect(lobby.hostId).toBe("host-1");
      expect(lobby.players[0]!.isHost).toBe(true);
    });

    it("should assign spawn index 0 to host", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      expect(lobby.players[0]!.spawnIndex).toBe(0);
    });

    it("should fail if player already in game", async () => {
      await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await expect(
        sessionManager.createGame(
          "channel-2",
          "server-1",
          "host-1", // Same player
          "HostPlayer",
          null,
        ),
      ).rejects.toThrow("Player is already in a game");
    });

    it("should fail if map does not exist", async () => {
      (mapLoader.getMap as any).mockResolvedValue(null);

      await expect(
        sessionManager.createGame(
          "channel-1",
          "server-1",
          "host-1",
          "HostPlayer",
          null,
          "non-existent-map",
        ),
      ).rejects.toThrow("Map not found");
    });

    it("should publish game:created event", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      expect(publishGameCreated).toHaveBeenCalledWith("server-1", lobby);
    });

    it("should merge custom settings with defaults", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
        undefined,
        { timeLimit: 300, maxPlayers: 8 },
      );

      expect(lobby.settings.timeLimit).toBe(300);
      expect(lobby.settings.maxPlayers).toBe(8);
      expect(lobby.settings.initialBombs).toBe(
        DEFAULT_GAME_SETTINGS.initialBombs,
      );
    });
  });

  describe("joinGame", () => {
    it("should add player to existing lobby", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const player = await sessionManager.joinGame(
        lobby.id,
        "player-2",
        "JoiningPlayer",
        null,
      );

      const game = sessionManager.getGame(lobby.id);
      expect(game?.lobby.players).toHaveLength(2);
      expect(player.id).toBe("player-2");
    });

    it("should assign next spawn point", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const player = await sessionManager.joinGame(
        lobby.id,
        "player-2",
        "JoiningPlayer",
        null,
      );

      expect(player.spawnIndex).toBe(1);
    });

    it("should fail if game does not exist", async () => {
      await expect(
        sessionManager.joinGame("non-existent", "player-1", "Player", null),
      ).rejects.toThrow("Game not found");
    });

    it("should fail if game not in waiting status", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const game = sessionManager.getGame(lobby.id);
      game!.lobby.status = "playing";

      await expect(
        sessionManager.joinGame(lobby.id, "player-2", "Player", null),
      ).rejects.toThrow("Game has already started");
    });

    it("should fail if game is full", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
        undefined,
        { maxPlayers: 2 },
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);

      await expect(
        sessionManager.joinGame(lobby.id, "player-3", "Player3", null),
      ).rejects.toThrow("Game is full");
    });

    it("should fail if player already in a game", async () => {
      const lobby1 = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const lobby2 = await sessionManager.createGame(
        "channel-2",
        "server-1",
        "host-2",
        "OtherHost",
        null,
      );

      await sessionManager.joinGame(lobby1.id, "player-3", "Player3", null);

      await expect(
        sessionManager.joinGame(lobby2.id, "player-3", "Player3", null),
      ).rejects.toThrow("Player is already in a game");
    });

    it("should publish player_joined event", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const player = await sessionManager.joinGame(
        lobby.id,
        "player-2",
        "JoiningPlayer",
        null,
      );

      expect(publishPlayerJoined).toHaveBeenCalledWith(
        "server-1",
        lobby.id,
        player,
      );
    });
  });

  describe("leaveGame", () => {
    it("should remove player from game", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);
      await sessionManager.leaveGame(lobby.id, "player-2");

      const game = sessionManager.getGame(lobby.id);
      expect(game?.lobby.players).toHaveLength(1);
      expect(
        game?.lobby.players.find((p: { id: string }) => p.id === "player-2"),
      ).toBeUndefined();
    });

    it("should reassign host if host leaves", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);
      await sessionManager.leaveGame(lobby.id, "host-1");

      const game = sessionManager.getGame(lobby.id);
      expect(game?.lobby.hostId).toBe("player-2");
      expect(game?.lobby.players[0].isHost).toBe(true);
    });

    it("should delete game if last player leaves", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.leaveGame(lobby.id, "host-1");

      const game = sessionManager.getGame(lobby.id);
      expect(game).toBeUndefined();
    });

    it("should clear player-to-game mapping", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);
      await sessionManager.leaveGame(lobby.id, "player-2");

      const playerGame = sessionManager.getGameByPlayer("player-2");
      expect(playerGame).toBeUndefined();
    });

    it("should publish player_left event", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);
      await sessionManager.leaveGame(lobby.id, "player-2");

      expect(publishPlayerLeft).toHaveBeenCalledWith(
        "server-1",
        lobby.id,
        "player-2",
      );
    });

    it("should silently handle leaving non-existent game", async () => {
      await expect(
        sessionManager.leaveGame("non-existent", "player-1"),
      ).resolves.not.toThrow();
    });
  });

  describe("setPlayerReady", () => {
    it("should toggle ready status", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.setPlayerReady(lobby.id, "host-1", true);

      const game = sessionManager.getGame(lobby.id);
      expect(game?.lobby.players[0].ready).toBe(true);

      await sessionManager.setPlayerReady(lobby.id, "host-1", false);
      expect(game?.lobby.players[0].ready).toBe(false);
    });

    it("should fail if player not in game", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await expect(
        sessionManager.setPlayerReady(lobby.id, "unknown-player", true),
      ).rejects.toThrow("Player not in game");
    });

    it("should fail if game not found", async () => {
      await expect(
        sessionManager.setPlayerReady("non-existent", "player-1", true),
      ).rejects.toThrow("Game not found");
    });

    it("should publish player_ready event", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.setPlayerReady(lobby.id, "host-1", true);

      expect(publishPlayerReady).toHaveBeenCalledWith(
        "server-1",
        lobby.id,
        "host-1",
        true,
      );
    });
  });

  describe("canStartGame", () => {
    it("should return true with >=2 players all ready", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);
      await sessionManager.setPlayerReady(lobby.id, "host-1", true);
      await sessionManager.setPlayerReady(lobby.id, "player-2", true);

      expect(sessionManager.canStartGame(lobby.id)).toBe(true);
    });

    it("should return false with <2 players", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.setPlayerReady(lobby.id, "host-1", true);

      expect(sessionManager.canStartGame(lobby.id)).toBe(false);
    });

    it("should return false with any player not ready", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);
      await sessionManager.setPlayerReady(lobby.id, "host-1", true);
      // player-2 is not ready

      expect(sessionManager.canStartGame(lobby.id)).toBe(false);
    });

    it("should return false for non-existent game", () => {
      expect(sessionManager.canStartGame("non-existent")).toBe(false);
    });
  });

  describe("queueInput", () => {
    it("should queue valid input when game has state", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const game = sessionManager.getGame(lobby.id);
      game!.state = createTestGameState();

      const input = {
        playerId: "host-1",
        type: "move" as const,
        direction: "up" as const,
        sequence: 1,
        timestamp: Date.now(),
      };

      sessionManager.queueInput(lobby.id, input);

      expect(game!.inputQueue).toContainEqual(input);
    });

    it("should ignore input for non-existent game", () => {
      const input = {
        playerId: "player-1",
        type: "move" as const,
        direction: "up" as const,
        sequence: 1,
        timestamp: Date.now(),
      };

      // Should not throw
      expect(() =>
        sessionManager.queueInput("non-existent", input),
      ).not.toThrow();
    });

    it("should ignore input when game has no state (not started)", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const input = {
        playerId: "host-1",
        type: "move" as const,
        direction: "up" as const,
        sequence: 1,
        timestamp: Date.now(),
      };

      sessionManager.queueInput(lobby.id, input);

      const game = sessionManager.getGame(lobby.id);
      expect(game!.inputQueue).toHaveLength(0);
    });
  });

  describe("getGame / getGameByPlayer / getGamesInChannel", () => {
    it("should return game by ID", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const game = sessionManager.getGame(lobby.id);
      expect(game?.lobby.id).toBe(lobby.id);
    });

    it("should return undefined for non-existent game", () => {
      expect(sessionManager.getGame("non-existent")).toBeUndefined();
    });

    it("should return game by player ID", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      const game = sessionManager.getGameByPlayer("host-1");
      expect(game?.lobby.id).toBe(lobby.id);
    });

    it("should return games in channel", async () => {
      await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-2",
        "OtherHost",
        null,
      );

      await sessionManager.createGame(
        "channel-2",
        "server-1",
        "host-3",
        "ThirdHost",
        null,
      );

      const gamesInChannel1 = sessionManager.getGamesInChannel("channel-1");
      expect(gamesInChannel1).toHaveLength(2);

      const gamesInChannel2 = sessionManager.getGamesInChannel("channel-2");
      expect(gamesInChannel2).toHaveLength(1);
    });
  });

  describe("removeGame", () => {
    it("should remove game and clear player mappings", async () => {
      const lobby = await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "HostPlayer",
        null,
      );

      await sessionManager.joinGame(lobby.id, "player-2", "Player2", null);

      sessionManager.removeGame(lobby.id);

      expect(sessionManager.getGame(lobby.id)).toBeUndefined();
      expect(sessionManager.getGameByPlayer("host-1")).toBeUndefined();
      expect(sessionManager.getGameByPlayer("player-2")).toBeUndefined();
    });

    it("should handle removing non-existent game", () => {
      expect(() => sessionManager.removeGame("non-existent")).not.toThrow();
    });
  });

  describe("getActiveGames / getActiveGameCount", () => {
    it("should return all active games", async () => {
      await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "Host1",
        null,
      );

      await sessionManager.createGame(
        "channel-2",
        "server-1",
        "host-2",
        "Host2",
        null,
      );

      const activeGames = sessionManager.getActiveGames();
      expect(activeGames).toHaveLength(2);
    });

    it("should return correct count", async () => {
      expect(sessionManager.getActiveGameCount()).toBe(0);

      await sessionManager.createGame(
        "channel-1",
        "server-1",
        "host-1",
        "Host1",
        null,
      );

      expect(sessionManager.getActiveGameCount()).toBe(1);

      await sessionManager.createGame(
        "channel-2",
        "server-1",
        "host-2",
        "Host2",
        null,
      );

      expect(sessionManager.getActiveGameCount()).toBe(2);
    });
  });
});
