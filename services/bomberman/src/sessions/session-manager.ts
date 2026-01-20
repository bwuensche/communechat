// Session Manager - Manages active game instances

import type {
  GameLobby,
  GameState,
  LobbyPlayer,
  BombermanGameSettings,
  PlayerColor,
  PluginLobbyInfo,
} from "@commune/types";
import {
  DEFAULT_GAME_SETTINGS,
  PLAYER_COLORS,
  GAME_CONSTANTS,
} from "@commune/types";
import { mapLoader } from "../maps/map-loader";
import {
  publishGameCreated,
  publishPlayerJoined,
  publishPlayerLeft,
  publishPlayerReady,
} from "../lib/pubsub";

/**
 * Active game instance (either in lobby or playing)
 */
export interface GameInstance {
  lobby: GameLobby;
  state: GameState | null; // null while in lobby
  inputQueue: PlayerInput[];
}

/**
 * Player input from WebSocket
 */
export interface PlayerInput {
  playerId: string;
  type: "move" | "stop_move" | "bomb";
  direction?: "up" | "down" | "left" | "right";
  sequence: number;
  timestamp: number;
}

/**
 * Session Manager - Singleton that tracks all active games
 */
class SessionManager {
  private games: Map<string, GameInstance> = new Map();
  private playerToGame: Map<string, string> = new Map(); // userId -> gameId

  /**
   * Create a new game lobby
   */
  async createGame(
    channelId: string,
    serverId: string,
    hostId: string,
    hostUsername: string,
    hostAvatarUrl: string | null,
    mapId?: string,
    settings?: Partial<BombermanGameSettings>,
  ): Promise<GameLobby> {
    // Check if player is already in a game
    const existingGameId = this.playerToGame.get(hostId);
    if (existingGameId) {
      throw new Error("Player is already in a game");
    }

    // Load map (default to Classic if not specified)
    const map = await mapLoader.getMap(mapId);
    if (!map) {
      throw new Error("Map not found");
    }

    const gameId = crypto.randomUUID();
    const now = Date.now();

    const mergedSettings: BombermanGameSettings = {
      ...DEFAULT_GAME_SETTINGS,
      ...settings,
    };

    const hostPlayer: LobbyPlayer = {
      id: hostId,
      username: hostUsername,
      avatarUrl: hostAvatarUrl,
      color: PLAYER_COLORS[0],
      spawnIndex: 0,
      ready: false,
      isHost: true,
    };

    const lobby: GameLobby = {
      id: gameId,
      channelId,
      serverId,
      hostId,
      status: "waiting",
      players: [hostPlayer],
      settings: mergedSettings,
      mapId: map.id,
      mapName: map.name,
      createdAt: now,
    };

    const instance: GameInstance = {
      lobby,
      state: null,
      inputQueue: [],
    };

    this.games.set(gameId, instance);
    this.playerToGame.set(hostId, gameId);

    // Publish event
    await publishGameCreated(serverId, lobby);

    return lobby;
  }

  /**
   * Join an existing game lobby
   */
  async joinGame(
    gameId: string,
    playerId: string,
    username: string,
    avatarUrl: string | null,
  ): Promise<LobbyPlayer> {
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

    // Check if player is already in a game
    const existingGameId = this.playerToGame.get(playerId);
    if (existingGameId) {
      throw new Error("Player is already in a game");
    }

    // Find available spawn index and color
    const usedIndices = new Set(
      instance.lobby.players.map((p) => p.spawnIndex),
    );
    let spawnIndex = 0;
    for (let i = 0; i < GAME_CONSTANTS.MAX_PLAYERS; i++) {
      if (!usedIndices.has(i)) {
        spawnIndex = i;
        break;
      }
    }

    const player: LobbyPlayer = {
      id: playerId,
      username,
      avatarUrl,
      color: PLAYER_COLORS[spawnIndex] as PlayerColor,
      spawnIndex,
      ready: false,
      isHost: false,
    };

    instance.lobby.players.push(player);
    this.playerToGame.set(playerId, gameId);

    // Publish event
    await publishPlayerJoined(instance.lobby.serverId, gameId, player);

    return player;
  }

  /**
   * Leave a game
   */
  async leaveGame(gameId: string, playerId: string): Promise<void> {
    const instance = this.games.get(gameId);
    if (!instance) {
      return; // Game doesn't exist, nothing to do
    }

    const playerIndex = instance.lobby.players.findIndex(
      (p) => p.id === playerId,
    );
    if (playerIndex === -1) {
      return; // Player not in game
    }

    instance.lobby.players.splice(playerIndex, 1);
    this.playerToGame.delete(playerId);

    // Publish event
    await publishPlayerLeft(instance.lobby.serverId, gameId, playerId);

    // If no players left, remove the game
    if (instance.lobby.players.length === 0) {
      this.games.delete(gameId);
      return;
    }

    // If host left, assign new host
    if (
      playerId === instance.lobby.hostId &&
      instance.lobby.players.length > 0
    ) {
      const newHost = instance.lobby.players[0]!;
      newHost.isHost = true;
      instance.lobby.hostId = newHost.id;
    }
  }

  /**
   * Set player ready status
   */
  async setPlayerReady(
    gameId: string,
    playerId: string,
    ready: boolean,
  ): Promise<void> {
    const instance = this.games.get(gameId);
    if (!instance) {
      throw new Error("Game not found");
    }

    const player = instance.lobby.players.find((p) => p.id === playerId);
    if (!player) {
      throw new Error("Player not in game");
    }

    player.ready = ready;

    // Publish event
    await publishPlayerReady(instance.lobby.serverId, gameId, playerId, ready);
  }

  /**
   * Change the map for a lobby (host only)
   */
  async changeMap(
    gameId: string,
    playerId: string,
    mapId: string,
  ): Promise<{ mapId: string; mapName: string }> {
    const instance = this.games.get(gameId);
    if (!instance) {
      throw new Error("Game not found");
    }

    if (instance.lobby.status !== "waiting") {
      throw new Error("Cannot change map after game has started");
    }

    if (instance.lobby.hostId !== playerId) {
      throw new Error("Only host can change the map");
    }

    // Load new map
    const map = await mapLoader.getMap(mapId);
    if (!map) {
      throw new Error("Map not found");
    }

    // Update lobby
    instance.lobby.mapId = map.id;
    instance.lobby.mapName = map.name;

    return { mapId: map.id, mapName: map.name };
  }

  /**
   * Check if game can start (all players ready, minimum players)
   */
  canStartGame(gameId: string): boolean {
    const instance = this.games.get(gameId);
    if (!instance) {
      return false;
    }

    if (instance.lobby.players.length < GAME_CONSTANTS.MIN_PLAYERS) {
      return false;
    }

    return instance.lobby.players.every((p) => p.ready);
  }

  /**
   * Get a game instance
   */
  getGame(gameId: string): GameInstance | undefined {
    return this.games.get(gameId);
  }

  /**
   * Get game by player ID
   */
  getGameByPlayer(playerId: string): GameInstance | undefined {
    const gameId = this.playerToGame.get(playerId);
    if (!gameId) {
      return undefined;
    }
    return this.games.get(gameId);
  }

  /**
   * Get all active games
   */
  getActiveGames(): GameInstance[] {
    return Array.from(this.games.values());
  }

  /**
   * Get count of active games
   */
  getActiveGameCount(): number {
    return this.games.size;
  }

  /**
   * Get games in a specific channel
   */
  getGamesInChannel(channelId: string): GameInstance[] {
    return Array.from(this.games.values()).filter(
      (g) => g.lobby.channelId === channelId,
    );
  }

  /**
   * Get open lobbies in a channel (waiting status, not full)
   * Returns generic PluginLobbyInfo format for the gateway
   */
  getOpenLobbiesForChannel(channelId: string): PluginLobbyInfo[] {
    return Array.from(this.games.values())
      .filter(
        (g) =>
          g.lobby.channelId === channelId &&
          g.lobby.status === "waiting" &&
          g.lobby.players.length < g.lobby.settings.maxPlayers,
      )
      .map((g) => {
        const host = g.lobby.players.find((p) => p.id === g.lobby.hostId);
        return {
          id: g.lobby.id,
          pluginType: "bomberman" as const,
          channelId: g.lobby.channelId,
          serverId: g.lobby.serverId,
          hostId: g.lobby.hostId,
          hostName: host?.username || "Unknown",
          hostAvatarUrl: host?.avatarUrl || null,
          status: g.lobby.status,
          playerCount: g.lobby.players.length,
          maxPlayers: g.lobby.settings.maxPlayers,
          mapName: g.lobby.mapName,
          createdAt: g.lobby.createdAt,
        };
      });
  }

  /**
   * Add input to a game's input queue
   */
  queueInput(gameId: string, input: PlayerInput): void {
    const instance = this.games.get(gameId);
    if (instance && instance.state) {
      instance.inputQueue.push(input);
    }
  }

  /**
   * Remove a game
   */
  removeGame(gameId: string): void {
    const instance = this.games.get(gameId);
    if (instance) {
      // Remove all players from tracking
      for (const player of instance.lobby.players) {
        this.playerToGame.delete(player.id);
      }
      this.games.delete(gameId);
    }
  }
}

// Export singleton instance
export const sessionManager = new SessionManager();
