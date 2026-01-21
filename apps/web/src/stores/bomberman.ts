// Bomberman game state management (F029)

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  GameLobby,
  GameState,
  LobbyPlayer,
  GameStateDelta,
  BombermanGameSettings,
  MapInfo,
  Direction,
  Bomb,
  Explosion,
  PowerUp,
  GameCellType,
  PluginLobbyInfo,
} from "@commune/types";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";

// =============================================================================
// Types
// =============================================================================

interface BombermanSettings {
  soundEnabled: boolean;
  soundVolume: number; // 0-100
  showMinimap: boolean;
}

type GamePhase = "none" | "lobby" | "countdown" | "playing" | "ended";

interface BombermanState extends BombermanSettings {
  // Current game phase
  phase: GamePhase;

  // Countdown value (3, 2, 1, 0)
  countdownValue: number;

  // Lobby state (before game starts)
  lobby: GameLobby | null;

  // Game state (during gameplay)
  gameState: GameState | null;

  // Game end time (for duration display)
  gameEndedAt: number | null;

  // Local player info
  localPlayerId: string | null;

  // Input tracking for client-side prediction
  inputSequence: number;
  pendingInputs: Map<number, { direction: Direction; timestamp: number }>;

  // Available maps (cached)
  availableMaps: MapInfo[];

  // Modal state
  modalOpen: boolean;

  // Join dialog state (for listing/joining lobbies)
  joinDialogOpen: boolean;
  joinDialogChannelId: string | null;
  availableLobbies: PluginLobbyInfo[];
  loadingLobbies: boolean;

  // Error state
  error: string | null;

  // Loading states
  creating: boolean;
  joining: boolean;

  // Actions - Game management
  createGame: (
    channelId: string,
    mapId?: string,
    settings?: Partial<BombermanGameSettings>,
  ) => Promise<void>;
  joinGame: (gameId: string) => Promise<void>;
  leaveGame: () => Promise<void>;
  setReady: (ready: boolean) => Promise<void>;
  changeMap: (mapId: string) => Promise<void>;
  startGame: () => Promise<void>;

  // Actions - Gameplay
  move: (direction: Direction) => void;
  stopMove: (direction: Direction) => void;
  placeBomb: () => void;

  // Actions - State updates (from WebSocket)
  handleGameCreated: (game: GameLobby) => void;
  handleGameJoined: (player: LobbyPlayer, game: GameLobby) => void;
  handlePlayerJoined: (gameId: string, player: LobbyPlayer) => void;
  handlePlayerLeft: (gameId: string, playerId: string) => void;
  handlePlayerReady: (gameId: string, playerId: string, ready: boolean) => void;
  handleMapChanged: (gameId: string, mapId: string, mapName: string) => void;
  handleGameStarted: (gameId: string, state: GameState) => void;
  handleStateUpdate: (
    gameId: string,
    tick: number,
    delta: GameStateDelta,
  ) => void;
  handleBombPlaced: (gameId: string, bomb: Bomb) => void;
  handleExplosion: (
    gameId: string,
    explosion: Explosion,
    destroyedBlocks: { x: number; y: number }[],
    killedPlayers: string[],
    spawnedPowerUps: PowerUp[],
  ) => void;
  handlePlayerDied: (
    gameId: string,
    playerId: string,
    killedBy: string,
  ) => void;
  handlePowerUpCollected: (
    gameId: string,
    playerId: string,
    powerUp: PowerUp,
  ) => void;
  handleGameEnded: (
    gameId: string,
    winnerId: string | null,
    duration: number,
  ) => void;
  handleGameError: (code: string, message: string) => void;

  // Actions - UI
  openModal: () => void;
  closeModal: () => void;
  openJoinDialog: (channelId: string) => void;
  closeJoinDialog: () => void;
  fetchMaps: (serverId?: string) => Promise<void>;
  clearError: () => void;
  reset: () => void;

  // Actions - Settings
  setSoundEnabled: (enabled: boolean) => void;
  setSoundVolume: (volume: number) => void;
  setShowMinimap: (show: boolean) => void;

  // Helpers
  isLocalPlayer: (playerId: string) => boolean;
  getLocalPlayer: () => LobbyPlayer | null;
  canStart: () => boolean;
}

const DEFAULT_SETTINGS: BombermanSettings = {
  soundEnabled: true,
  soundVolume: 70,
  showMinimap: false,
};

// =============================================================================
// Store
// =============================================================================

export const useBombermanStore = create<BombermanState>()(
  persist(
    (set, get) => ({
      // Initial state
      ...DEFAULT_SETTINGS,
      phase: "none",
      countdownValue: 0,
      lobby: null,
      gameState: null,
      gameEndedAt: null,
      localPlayerId: null,
      inputSequence: 0,
      pendingInputs: new Map(),
      availableMaps: [],
      modalOpen: false,
      joinDialogOpen: false,
      joinDialogChannelId: null,
      availableLobbies: [],
      loadingLobbies: false,
      error: null,
      creating: false,
      joining: false,

      // =======================================================================
      // Game Management Actions
      // =======================================================================

      createGame: async (channelId, mapId, settings) => {
        const { send } = useWebSocketStore.getState();

        set({ creating: true, error: null });

        try {
          send({
            type: "game:create",
            channelId,
            mapId,
            settings,
          });
        } catch (error) {
          set({
            creating: false,
            error:
              error instanceof Error ? error.message : "Failed to create game",
          });
        }
      },

      joinGame: async (gameId) => {
        const { send } = useWebSocketStore.getState();

        set({ joining: true, error: null });

        try {
          send({
            type: "game:join",
            gameId,
          });
        } catch (error) {
          set({
            joining: false,
            error:
              error instanceof Error ? error.message : "Failed to join game",
          });
        }
      },

      leaveGame: async () => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: "game:leave",
          gameId: lobby.id,
        });

        set({
          phase: "none",
          lobby: null,
          gameState: null,
          localPlayerId: null,
        });
      },

      setReady: async (ready) => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: "game:ready",
          gameId: lobby.id,
          ready,
        });
      },

      changeMap: async (mapId) => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: "game:change_map",
          gameId: lobby.id,
          mapId,
        });
      },

      startGame: async () => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: "game:start",
          gameId: lobby.id,
        });
      },

      // =======================================================================
      // Gameplay Actions
      // =======================================================================

      move: (direction) => {
        const { send } = useWebSocketStore.getState();
        const { gameState, inputSequence } = get();

        if (!gameState || gameState.status !== "playing") return;

        const newSequence = inputSequence + 1;

        send({
          type: "game:move",
          gameId: gameState.id,
          direction,
          sequence: newSequence,
        });

        set((state) => ({
          inputSequence: newSequence,
          pendingInputs: new Map(state.pendingInputs).set(newSequence, {
            direction,
            timestamp: Date.now(),
          }),
        }));
      },

      stopMove: (direction) => {
        const { send } = useWebSocketStore.getState();
        const { gameState, inputSequence } = get();

        if (!gameState || gameState.status !== "playing") return;

        const newSequence = inputSequence + 1;

        send({
          type: "game:stop_move",
          gameId: gameState.id,
          direction,
          sequence: newSequence,
        });

        set({ inputSequence: newSequence });
      },

      placeBomb: () => {
        const { send } = useWebSocketStore.getState();
        const { gameState, inputSequence } = get();

        if (!gameState || gameState.status !== "playing") return;

        const newSequence = inputSequence + 1;

        send({
          type: "game:bomb",
          gameId: gameState.id,
          sequence: newSequence,
        });

        set({ inputSequence: newSequence });
      },

      // =======================================================================
      // WebSocket Event Handlers
      // =======================================================================

      handleGameCreated: (game) => {
        const { user } = useAuthStore.getState();
        set({
          phase: "lobby",
          lobby: game,
          localPlayerId: user?.id || null,
          creating: false,
          modalOpen: true,
        });
      },

      handleGameJoined: (player, game) => {
        set({
          phase: "lobby",
          lobby: game,
          localPlayerId: player.id,
          joining: false,
          modalOpen: true,
        });
      },

      handlePlayerJoined: (gameId, player) => {
        const { user } = useAuthStore.getState();
        set((state) => {
          if (!state.lobby || state.lobby.id !== gameId) return state;

          // De-duplicate: check if player already exists
          if (state.lobby.players.some((p) => p.id === player.id)) {
            return state; // Already in lobby, ignore duplicate event
          }

          const updates: Partial<BombermanState> = {
            lobby: {
              ...state.lobby,
              players: [...state.lobby.players, player],
            },
            joining: false,
          };

          // If this is the local player joining, set localPlayerId
          if (player.id === user?.id) {
            updates.localPlayerId = player.id;
            updates.modalOpen = true;
          }

          return updates;
        });
      },

      handlePlayerLeft: (gameId, playerId) => {
        set((state) => {
          if (!state.lobby || state.lobby.id !== gameId) return state;

          return {
            lobby: {
              ...state.lobby,
              players: state.lobby.players.filter((p) => p.id !== playerId),
            },
          };
        });
      },

      handlePlayerReady: (gameId, playerId, ready) => {
        set((state) => {
          if (!state.lobby || state.lobby.id !== gameId) return state;

          return {
            lobby: {
              ...state.lobby,
              players: state.lobby.players.map((p) =>
                p.id === playerId ? { ...p, ready } : p,
              ),
            },
          };
        });
      },

      handleMapChanged: (gameId, mapId, mapName) => {
        set((state) => {
          if (!state.lobby || state.lobby.id !== gameId) return state;

          return {
            lobby: {
              ...state.lobby,
              mapId,
              mapName,
            },
          };
        });
      },

      handleGameStarted: (gameId, state) => {
        // Start countdown phase
        set({
          phase: "countdown",
          countdownValue: 3,
          gameState: state,
          gameEndedAt: null,
          inputSequence: 0,
          pendingInputs: new Map(),
        });

        // Countdown timer: 3 -> 2 -> 1 -> playing
        const countdownInterval = setInterval(() => {
          const currentValue = get().countdownValue;
          if (currentValue > 1) {
            set({ countdownValue: currentValue - 1 });
          } else {
            clearInterval(countdownInterval);
            set({ phase: "playing", countdownValue: 0 });
          }
        }, 1000);
      },

      handleStateUpdate: (gameId, tick, delta) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          // Merge delta into state
          const newState = { ...state.gameState };
          newState.tick = tick;

          if (delta.players) {
            newState.players = state.gameState.players.map((player) => {
              const update = delta.players?.find((p) => p.id === player.id);
              return update ? { ...player, ...update } : player;
            });
          }

          if (delta.bombs) {
            newState.bombs = delta.bombs;
          }

          if (delta.explosions) {
            newState.explosions = delta.explosions;
          }

          if (delta.powerUps) {
            newState.powerUps = delta.powerUps;
          }

          if (delta.timeRemaining !== undefined) {
            newState.timeRemaining = delta.timeRemaining;
          }

          return { gameState: newState };
        });
      },

      handleBombPlaced: (gameId, bomb) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          return {
            gameState: {
              ...state.gameState,
              bombs: [...state.gameState.bombs, bomb],
            },
          };
        });
      },

      handleExplosion: (
        gameId,
        explosion,
        destroyedBlocks,
        killedPlayers,
        spawnedPowerUps,
      ) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          // Update map cells for destroyed blocks
          const newMap = { ...state.gameState.map };
          newMap.cells = newMap.cells.map((row) => [...row]);

          for (const block of destroyedBlocks) {
            const row: GameCellType[] | undefined = newMap.cells[block.y];
            if (row) row[block.x] = 0; // Empty
          }

          // Mark killed players as dead
          const newPlayers = state.gameState.players.map((player) =>
            killedPlayers.includes(player.id)
              ? { ...player, alive: false }
              : player,
          );

          return {
            gameState: {
              ...state.gameState,
              map: newMap,
              players: newPlayers,
              explosions: [...state.gameState.explosions, explosion],
              powerUps: [...state.gameState.powerUps, ...spawnedPowerUps],
            },
          };
        });

        // TODO: Play explosion sound
      },

      handlePlayerDied: (gameId, playerId, killedBy) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          return {
            gameState: {
              ...state.gameState,
              players: state.gameState.players.map((player) =>
                player.id === playerId ? { ...player, alive: false } : player,
              ),
            },
          };
        });

        // TODO: Play death sound
      },

      handlePowerUpCollected: (gameId, playerId, powerUp) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          return {
            gameState: {
              ...state.gameState,
              powerUps: state.gameState.powerUps.filter(
                (p) => p.id !== powerUp.id,
              ),
            },
          };
        });

        // TODO: Play power-up sound
      },

      handleGameEnded: (gameId, winnerId, duration) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          return {
            phase: "ended",
            gameEndedAt: state.gameState.startedAt + duration,
            gameState: {
              ...state.gameState,
              status: "ended",
            },
          };
        });
      },

      handleGameError: (code, message) => {
        set({
          error: message,
          creating: false,
          joining: false,
        });
      },

      // =======================================================================
      // UI Actions
      // =======================================================================

      openModal: () => set({ modalOpen: true }),
      closeModal: () => set({ modalOpen: false }),

      openJoinDialog: (channelId: string) =>
        set({
          joinDialogOpen: true,
          joinDialogChannelId: channelId,
          loadingLobbies: true,
          availableLobbies: [],
        }),

      closeJoinDialog: () =>
        set({
          joinDialogOpen: false,
          joinDialogChannelId: null,
          loadingLobbies: false,
        }),

      fetchMaps: async (serverId) => {
        try {
          const url = serverId
            ? `/api/v1/game/maps?serverId=${serverId}`
            : "/api/v1/game/maps";
          const response = await fetch(url);
          const data = await response.json();

          if (data.ok) {
            set({ availableMaps: data.maps });
          }
        } catch (error) {
          console.error("Failed to fetch maps:", error);
        }
      },

      clearError: () => set({ error: null }),

      reset: () =>
        set({
          phase: "none",
          countdownValue: 0,
          lobby: null,
          gameState: null,
          gameEndedAt: null,
          localPlayerId: null,
          inputSequence: 0,
          pendingInputs: new Map(),
          error: null,
          creating: false,
          joining: false,
          joinDialogOpen: false,
          joinDialogChannelId: null,
          availableLobbies: [],
          loadingLobbies: false,
        }),

      // =======================================================================
      // Settings Actions
      // =======================================================================

      setSoundEnabled: (enabled) => set({ soundEnabled: enabled }),
      setSoundVolume: (volume) =>
        set({ soundVolume: Math.max(0, Math.min(100, volume)) }),
      setShowMinimap: (show) => set({ showMinimap: show }),

      // =======================================================================
      // Helpers
      // =======================================================================

      isLocalPlayer: (playerId) => get().localPlayerId === playerId,

      getLocalPlayer: () => {
        const { lobby, localPlayerId } = get();
        if (!lobby || !localPlayerId) return null;
        return lobby.players.find((p) => p.id === localPlayerId) || null;
      },

      canStart: () => {
        const { lobby, localPlayerId } = get();
        if (!lobby || !localPlayerId) return false;

        // Only host can start
        if (lobby.hostId !== localPlayerId) return false;

        // Need at least 2 players
        if (lobby.players.length < 2) return false;

        // All players must be ready
        return lobby.players.every((p) => p.ready);
      },
    }),
    {
      name: "bomberman-settings",
      partialize: (state) => ({
        soundEnabled: state.soundEnabled,
        soundVolume: state.soundVolume,
        showMinimap: state.showMinimap,
      }),
    },
  ),
);

// =============================================================================
// WebSocket Event Handler Setup
// =============================================================================

export function setupBombermanHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useBombermanStore.getState();

  const handleGameEvent = (data: unknown) => {
    const eventData = data as Record<string, unknown>;
    const type = eventData.type as string;

    switch (type) {
      case "game:created":
        store.handleGameCreated(eventData.game as GameLobby);
        break;

      case "game:joined":
        store.handleGameJoined(
          eventData.player as LobbyPlayer,
          eventData.game as GameLobby,
        );
        break;

      case "game:player_joined":
        store.handlePlayerJoined(
          eventData.gameId as string,
          eventData.player as LobbyPlayer,
        );
        break;

      case "game:player_left":
        store.handlePlayerLeft(
          eventData.gameId as string,
          eventData.playerId as string,
        );
        break;

      case "game:player_ready":
        store.handlePlayerReady(
          eventData.gameId as string,
          eventData.playerId as string,
          eventData.ready as boolean,
        );
        break;

      case "game:map_changed":
        store.handleMapChanged(
          eventData.gameId as string,
          eventData.mapId as string,
          eventData.mapName as string,
        );
        break;

      case "game:started":
        store.handleGameStarted(
          eventData.gameId as string,
          eventData.state as GameState,
        );
        break;

      case "game:state":
        store.handleStateUpdate(
          eventData.gameId as string,
          eventData.tick as number,
          eventData.delta as GameStateDelta,
        );
        break;

      case "game:bomb_placed":
        store.handleBombPlaced(
          eventData.gameId as string,
          eventData.bomb as Bomb,
        );
        break;

      case "game:explosion":
        store.handleExplosion(
          eventData.gameId as string,
          eventData.explosion as Explosion,
          eventData.destroyedBlocks as { x: number; y: number }[],
          eventData.killedPlayers as string[],
          eventData.spawnedPowerUps as PowerUp[],
        );
        break;

      case "game:player_died":
        store.handlePlayerDied(
          eventData.gameId as string,
          eventData.playerId as string,
          eventData.killedBy as string,
        );
        break;

      case "game:powerup_collected":
        store.handlePowerUpCollected(
          eventData.gameId as string,
          eventData.playerId as string,
          eventData.powerUp as PowerUp,
        );
        break;

      case "game:ended":
        store.handleGameEnded(
          eventData.gameId as string,
          eventData.winnerId as string | null,
          (eventData.stats as { duration: number })?.duration ?? 0,
        );
        break;

      case "game:error":
        store.handleGameError(
          eventData.code as string,
          eventData.message as string,
        );
        break;
    }
  };

  // Register handlers for all game events
  const gameEventTypes = [
    "game:created",
    "game:joined",
    "game:player_joined",
    "game:player_left",
    "game:player_ready",
    "game:map_changed",
    "game:started",
    "game:state",
    "game:bomb_placed",
    "game:explosion",
    "game:player_died",
    "game:powerup_collected",
    "game:ended",
    "game:error",
  ];

  for (const eventType of gameEventTypes) {
    addHandler(eventType, handleGameEvent);
  }

  // Return cleanup function
  return () => {
    for (const eventType of gameEventTypes) {
      removeHandler(eventType, handleGameEvent);
    }
  };
}
