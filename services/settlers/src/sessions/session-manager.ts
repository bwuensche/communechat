// Session Manager - Manages active Settlers of Mars game instances

import type {
  SettlersGameLobby,
  SettlersGameState,
  SettlersLobbyPlayer,
  SettlersGameSettings,
  SettlersPlayerColor,
  TradeOffer,
  PluginLobbyInfo,
} from "@commune/types";
import {
  DEFAULT_SETTLERS_SETTINGS,
  SETTLERS_PLAYER_COLORS,
  SETTLERS_CONSTANTS,
} from "@commune/types";
import {
  publishGameCreated,
  publishPlayerJoined,
  publishPlayerLeft,
  publishPlayerReady,
} from "../lib/pubsub";
import { cleanupTechDeck } from "../engine/tech-deck-storage";

/**
 * Disconnected player tracking
 */
export interface DisconnectedPlayer {
  playerId: string;
  gameId: string;
  disconnectedAt: number;
}

/**
 * Active game instance (either in lobby or playing)
 */
export interface SettlersGameInstance {
  lobby: SettlersGameLobby;
  state: SettlersGameState | null; // null while in lobby
  pendingTrade: TradeOffer | null; // Current active trade offer
  turnActions: TurnAction[]; // Actions taken this turn
  lastActivityAt: number; // Timestamp of last activity (for expiry)
  disconnectedPlayers: Map<string, number>; // playerId -> disconnectedAt timestamp
}

/**
 * Turn action types for validation
 */
export interface TurnAction {
  type: "roll_dice" | "build" | "trade" | "buy_tech" | "play_tech" | "end_turn";
  playerId: string;
  timestamp: number;
  data?: unknown;
}

/**
 * Session configuration constants
 */
const SESSION_CONFIG = {
  /** Time in ms before a disconnected player can no longer reconnect (5 minutes) */
  RECONNECT_TIMEOUT_MS: 5 * 60 * 1000,
  /** Time in ms before an inactive game is expired (30 minutes) */
  GAME_EXPIRY_MS: 30 * 60 * 1000,
  /** Interval for running cleanup tasks (1 minute) */
  CLEANUP_INTERVAL_MS: 60 * 1000,
} as const;

/**
 * Session Manager - Singleton that tracks all active Settlers games
 */
class SessionManager {
  private games: Map<string, SettlersGameInstance> = new Map();
  private playerToGame: Map<string, string> = new Map(); // userId -> gameId
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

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
    settings?: Partial<SettlersGameSettings>,
  ): Promise<SettlersGameLobby> {
    // Check if player is already in a game
    const existingGameId = this.playerToGame.get(hostId);
    if (existingGameId) {
      throw new Error("Player is already in a game");
    }

    const gameId = crypto.randomUUID();
    const now = Date.now();

    const mergedSettings: SettlersGameSettings = {
      ...DEFAULT_SETTLERS_SETTINGS,
      ...settings,
    };

    // Adjust victory points for 5-6 players
    if (mergedSettings.maxPlayers > 4) {
      mergedSettings.victoryPoints = SETTLERS_CONSTANTS.VP_EXTENDED;
      mergedSettings.enableSpecialBuild = true;
    }

    const hostPlayer: SettlersLobbyPlayer = {
      id: hostId,
      username: hostUsername,
      avatarUrl: hostAvatarUrl,
      color: SETTLERS_PLAYER_COLORS[0],
      ready: false,
      isHost: true,
    };

    const lobby: SettlersGameLobby = {
      id: gameId,
      channelId,
      serverId,
      hostId,
      status: "waiting",
      players: [hostPlayer],
      settings: mergedSettings,
      mapId: mapId || "standard_mars",
      mapName: mapId ? "Custom Map" : "Standard Mars",
      createdAt: now,
    };

    const instance: SettlersGameInstance = {
      lobby,
      state: null,
      pendingTrade: null,
      turnActions: [],
      lastActivityAt: now,
      disconnectedPlayers: new Map(),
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
  ): Promise<SettlersLobbyPlayer> {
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

    // Find available color index
    const usedColors = new Set(instance.lobby.players.map((p) => p.color));
    let colorIndex = 0;
    for (let i = 0; i < SETTLERS_CONSTANTS.MAX_PLAYERS; i++) {
      if (!usedColors.has(SETTLERS_PLAYER_COLORS[i]!)) {
        colorIndex = i;
        break;
      }
    }

    const player: SettlersLobbyPlayer = {
      id: playerId,
      username,
      avatarUrl,
      color: SETTLERS_PLAYER_COLORS[colorIndex] as SettlersPlayerColor,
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

    // If game was in progress and player was active, handle turn skip
    if (instance.state && instance.state.activePlayerId === playerId) {
      this.advanceToNextPlayer(gameId);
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
   * Check if game can start (all players ready, minimum players)
   */
  canStartGame(gameId: string): boolean {
    const instance = this.games.get(gameId);
    if (!instance) {
      return false;
    }

    if (instance.lobby.players.length < SETTLERS_CONSTANTS.MIN_PLAYERS) {
      return false;
    }

    return instance.lobby.players.every((p) => p.ready);
  }

  /**
   * Get a game instance
   */
  getGame(gameId: string): SettlersGameInstance | undefined {
    return this.games.get(gameId);
  }

  /**
   * Get game by player ID
   */
  getGameByPlayer(playerId: string): SettlersGameInstance | undefined {
    const gameId = this.playerToGame.get(playerId);
    if (!gameId) {
      return undefined;
    }
    return this.games.get(gameId);
  }

  /**
   * Get all active games
   */
  getActiveGames(): SettlersGameInstance[] {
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
  getGamesInChannel(channelId: string): SettlersGameInstance[] {
    return Array.from(this.games.values()).filter(
      (g) => g.lobby.channelId === channelId,
    );
  }

  /**
   * Get open lobbies for a channel (for join dialog)
   * Returns lobbies that are waiting and have space for more players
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
          pluginType: "settlers" as const,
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
   * Record a turn action
   */
  recordTurnAction(gameId: string, action: TurnAction): void {
    const instance = this.games.get(gameId);
    if (instance) {
      instance.turnActions.push(action);
    }
  }

  /**
   * Clear turn actions (called at end of turn)
   */
  clearTurnActions(gameId: string): void {
    const instance = this.games.get(gameId);
    if (instance) {
      instance.turnActions = [];
    }
  }

  /**
   * Check if player has performed an action this turn
   */
  hasPerformedAction(
    gameId: string,
    playerId: string,
    actionType: TurnAction["type"],
  ): boolean {
    const instance = this.games.get(gameId);
    if (!instance) {
      return false;
    }
    return instance.turnActions.some(
      (a) => a.playerId === playerId && a.type === actionType,
    );
  }

  /**
   * Set pending trade offer
   */
  setPendingTrade(gameId: string, trade: TradeOffer | null): void {
    const instance = this.games.get(gameId);
    if (instance) {
      instance.pendingTrade = trade;
    }
  }

  /**
   * Get pending trade offer
   */
  getPendingTrade(gameId: string): TradeOffer | null {
    const instance = this.games.get(gameId);
    return instance?.pendingTrade ?? null;
  }

  /**
   * Advance to the next player's turn
   */
  advanceToNextPlayer(gameId: string): string | null {
    const instance = this.games.get(gameId);
    if (!instance?.state) {
      return null;
    }

    const currentIndex = instance.state.turnOrder.indexOf(
      instance.state.activePlayerId,
    );
    const nextIndex = (currentIndex + 1) % instance.state.turnOrder.length;
    const nextPlayerId = instance.state.turnOrder[nextIndex]!;

    // Check if the next player is still connected
    const nextPlayer = instance.state.players.find(
      (p) => p.id === nextPlayerId,
    );
    if (!nextPlayer?.connected) {
      // Skip disconnected players (recursively find next connected player)
      instance.state.activePlayerId = nextPlayerId;
      return this.advanceToNextPlayer(gameId);
    }

    instance.state.activePlayerId = nextPlayerId;
    instance.state.turn += 1;

    // Clear turn actions for new turn
    this.clearTurnActions(gameId);

    return nextPlayerId;
  }

  /**
   * Update game state
   */
  updateGameState(gameId: string, state: SettlersGameState): void {
    const instance = this.games.get(gameId);
    if (instance) {
      instance.state = state;
      instance.lastActivityAt = Date.now();
    }
  }

  /**
   * Mark a player as disconnected (but keep them in the game)
   * Used when a player's connection drops during an active game.
   */
  handlePlayerDisconnect(gameId: string, playerId: string): void {
    const instance = this.games.get(gameId);
    if (!instance) return;

    // Only track disconnection for games in progress
    if (instance.state) {
      const player = instance.state.players.find((p) => p.id === playerId);
      if (player) {
        player.connected = false;
        instance.disconnectedPlayers.set(playerId, Date.now());
      }

      // If it was their turn, advance to next player
      if (instance.state.activePlayerId === playerId) {
        this.advanceToNextPlayer(gameId);
      }
    }
  }

  /**
   * Attempt to reconnect a player to their game
   * Returns the game instance if successful, null if reconnection failed
   */
  async reconnectPlayer(
    playerId: string,
    username: string,
    avatarUrl: string | null,
  ): Promise<{ instance: SettlersGameInstance; reconnected: boolean } | null> {
    // Check if player was in a game
    const gameId = this.playerToGame.get(playerId);
    if (!gameId) {
      return null;
    }

    const instance = this.games.get(gameId);
    if (!instance) {
      // Clean up stale mapping
      this.playerToGame.delete(playerId);
      return null;
    }

    // Check if player is in the disconnected list
    const disconnectedAt = instance.disconnectedPlayers.get(playerId);
    if (disconnectedAt) {
      const now = Date.now();
      const elapsed = now - disconnectedAt;

      // Check if reconnection window has expired
      if (elapsed > SESSION_CONFIG.RECONNECT_TIMEOUT_MS) {
        // Too late to reconnect - remove from game
        instance.disconnectedPlayers.delete(playerId);
        await this.leaveGame(gameId, playerId);
        return null;
      }

      // Reconnect the player
      instance.disconnectedPlayers.delete(playerId);

      // Update player state
      if (instance.state) {
        const player = instance.state.players.find((p) => p.id === playerId);
        if (player) {
          player.connected = true;
          player.username = username; // Update in case it changed
          player.avatarUrl = avatarUrl;
        }
      }

      // Also update lobby player info
      const lobbyPlayer = instance.lobby.players.find((p) => p.id === playerId);
      if (lobbyPlayer) {
        lobbyPlayer.username = username;
        lobbyPlayer.avatarUrl = avatarUrl;
      }

      instance.lastActivityAt = Date.now();

      return { instance, reconnected: true };
    }

    // Player is still in game and not disconnected
    return { instance, reconnected: false };
  }

  /**
   * Check if a player can reconnect to a game
   */
  canReconnect(playerId: string): {
    canReconnect: boolean;
    gameId?: string;
    timeRemaining?: number;
  } {
    const gameId = this.playerToGame.get(playerId);
    if (!gameId) {
      return { canReconnect: false };
    }

    const instance = this.games.get(gameId);
    if (!instance) {
      return { canReconnect: false };
    }

    const disconnectedAt = instance.disconnectedPlayers.get(playerId);
    if (!disconnectedAt) {
      // Player is in game but not disconnected
      return { canReconnect: true, gameId };
    }

    const now = Date.now();
    const elapsed = now - disconnectedAt;
    const timeRemaining = SESSION_CONFIG.RECONNECT_TIMEOUT_MS - elapsed;

    if (timeRemaining <= 0) {
      return { canReconnect: false };
    }

    return { canReconnect: true, gameId, timeRemaining };
  }

  /**
   * Update last activity timestamp for a game
   */
  touchGame(gameId: string): void {
    const instance = this.games.get(gameId);
    if (instance) {
      instance.lastActivityAt = Date.now();
    }
  }

  /**
   * Start the cleanup interval
   */
  startCleanup(): void {
    if (this.cleanupInterval) return;

    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredGames();
      this.cleanupExpiredDisconnects();
    }, SESSION_CONFIG.CLEANUP_INTERVAL_MS);
  }

  /**
   * Stop the cleanup interval
   */
  stopCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  /**
   * Clean up games that have been inactive for too long
   */
  private cleanupExpiredGames(): void {
    const now = Date.now();

    for (const [gameId, instance] of this.games) {
      const elapsed = now - instance.lastActivityAt;

      if (elapsed > SESSION_CONFIG.GAME_EXPIRY_MS) {
        // Game has expired - remove it
        console.log(
          `Removing expired game ${gameId} (inactive for ${elapsed}ms)`,
        );
        this.removeGame(gameId);
      }
    }
  }

  /**
   * Clean up players who have been disconnected for too long
   */
  private cleanupExpiredDisconnects(): void {
    const now = Date.now();

    for (const [gameId, instance] of this.games) {
      for (const [playerId, disconnectedAt] of instance.disconnectedPlayers) {
        const elapsed = now - disconnectedAt;

        if (elapsed > SESSION_CONFIG.RECONNECT_TIMEOUT_MS) {
          // Player's reconnect window has expired
          console.log(
            `Removing disconnected player ${playerId} from game ${gameId}`,
          );
          instance.disconnectedPlayers.delete(playerId);

          // Remove from turn order if game is in progress
          if (instance.state) {
            const playerIndex = instance.state.turnOrder.indexOf(playerId);
            if (playerIndex !== -1) {
              instance.state.turnOrder.splice(playerIndex, 1);
            }

            // Remove player from players array
            const playerStateIndex = instance.state.players.findIndex(
              (p) => p.id === playerId,
            );
            if (playerStateIndex !== -1) {
              instance.state.players.splice(playerStateIndex, 1);
            }
          }

          // Remove from lobby
          const lobbyIndex = instance.lobby.players.findIndex(
            (p) => p.id === playerId,
          );
          if (lobbyIndex !== -1) {
            instance.lobby.players.splice(lobbyIndex, 1);
          }

          // Clean up player mapping
          this.playerToGame.delete(playerId);

          // If no players left, remove the game
          if (instance.lobby.players.length === 0) {
            this.removeGame(gameId);
          }
        }
      }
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
      // Clean up tech deck to prevent memory leak
      cleanupTechDeck(gameId);
    }
  }
}

// Export singleton instance
export const sessionManager = new SessionManager();
