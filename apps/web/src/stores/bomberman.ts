// Bomberman game state management (F029)

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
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
} from '@commune/types';
import { useWebSocketStore } from './websocket';

// =============================================================================
// Types
// =============================================================================

interface BombermanSettings {
  soundEnabled: boolean;
  soundVolume: number; // 0-100
  showMinimap: boolean;
}

type GamePhase = 'none' | 'lobby' | 'countdown' | 'playing' | 'ended';

interface BombermanState extends BombermanSettings {
  // Current game phase
  phase: GamePhase;

  // Lobby state (before game starts)
  lobby: GameLobby | null;

  // Game state (during gameplay)
  gameState: GameState | null;

  // Local player info
  localPlayerId: string | null;

  // Input tracking for client-side prediction
  inputSequence: number;
  pendingInputs: Map<number, { direction: Direction; timestamp: number }>;

  // Available maps (cached)
  availableMaps: MapInfo[];

  // Modal state
  modalOpen: boolean;

  // Error state
  error: string | null;

  // Loading states
  creating: boolean;
  joining: boolean;

  // Actions - Game management
  createGame: (
    channelId: string,
    mapId?: string,
    settings?: Partial<BombermanGameSettings>
  ) => Promise<void>;
  joinGame: (gameId: string) => Promise<void>;
  leaveGame: () => Promise<void>;
  setReady: (ready: boolean) => Promise<void>;
  startGame: () => Promise<void>;

  // Actions - Gameplay
  move: (direction: Direction) => void;
  stopMove: (direction: Direction) => void;
  placeBomb: () => void;

  // Actions - State updates (from WebSocket)
  handleGameCreated: (game: GameLobby) => void;
  handlePlayerJoined: (gameId: string, player: LobbyPlayer) => void;
  handlePlayerLeft: (gameId: string, playerId: string) => void;
  handlePlayerReady: (gameId: string, playerId: string, ready: boolean) => void;
  handleGameStarted: (gameId: string, state: GameState) => void;
  handleStateUpdate: (gameId: string, tick: number, delta: GameStateDelta) => void;
  handleBombPlaced: (gameId: string, bomb: Bomb) => void;
  handleExplosion: (
    gameId: string,
    explosion: Explosion,
    destroyedBlocks: { x: number; y: number }[],
    killedPlayers: string[],
    spawnedPowerUps: PowerUp[]
  ) => void;
  handlePlayerDied: (gameId: string, playerId: string, killedBy: string) => void;
  handlePowerUpCollected: (gameId: string, playerId: string, powerUp: PowerUp) => void;
  handleGameEnded: (gameId: string, winnerId: string | null) => void;
  handleGameError: (code: string, message: string) => void;

  // Actions - UI
  openModal: () => void;
  closeModal: () => void;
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
  showMinimap: true,
};

// =============================================================================
// Store
// =============================================================================

export const useBombermanStore = create<BombermanState>()(
  persist(
    (set, get) => ({
      // Initial state
      ...DEFAULT_SETTINGS,
      phase: 'none',
      lobby: null,
      gameState: null,
      localPlayerId: null,
      inputSequence: 0,
      pendingInputs: new Map(),
      availableMaps: [],
      modalOpen: false,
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
            type: 'game:create',
            channelId,
            mapId,
            settings,
          });
        } catch (error) {
          set({
            creating: false,
            error: error instanceof Error ? error.message : 'Failed to create game',
          });
        }
      },

      joinGame: async (gameId) => {
        const { send } = useWebSocketStore.getState();

        set({ joining: true, error: null });

        try {
          send({
            type: 'game:join',
            gameId,
          });
        } catch (error) {
          set({
            joining: false,
            error: error instanceof Error ? error.message : 'Failed to join game',
          });
        }
      },

      leaveGame: async () => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: 'game:leave',
          gameId: lobby.id,
        });

        set({
          phase: 'none',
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
          type: 'game:ready',
          gameId: lobby.id,
          ready,
        });
      },

      startGame: async () => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: 'game:start',
          gameId: lobby.id,
        });
      },

      // =======================================================================
      // Gameplay Actions
      // =======================================================================

      move: (direction) => {
        const { send } = useWebSocketStore.getState();
        const { gameState, inputSequence } = get();

        if (!gameState || gameState.status !== 'playing') return;

        const newSequence = inputSequence + 1;

        send({
          type: 'game:move',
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

        if (!gameState || gameState.status !== 'playing') return;

        const newSequence = inputSequence + 1;

        send({
          type: 'game:stop_move',
          gameId: gameState.id,
          direction,
          sequence: newSequence,
        });

        set({ inputSequence: newSequence });
      },

      placeBomb: () => {
        const { send } = useWebSocketStore.getState();
        const { gameState, inputSequence } = get();

        if (!gameState || gameState.status !== 'playing') return;

        const newSequence = inputSequence + 1;

        send({
          type: 'game:bomb',
          gameId: gameState.id,
          sequence: newSequence,
        });

        set({ inputSequence: newSequence });
      },

      // =======================================================================
      // WebSocket Event Handlers
      // =======================================================================

      handleGameCreated: (game) => {
        set({
          phase: 'lobby',
          lobby: game,
          creating: false,
          modalOpen: true,
        });
      },

      handlePlayerJoined: (gameId, player) => {
        set((state) => {
          if (!state.lobby || state.lobby.id !== gameId) return state;

          return {
            lobby: {
              ...state.lobby,
              players: [...state.lobby.players, player],
            },
            joining: false,
          };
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
                p.id === playerId ? { ...p, ready } : p
              ),
            },
          };
        });
      },

      handleGameStarted: (gameId, state) => {
        set({
          phase: 'playing',
          gameState: state,
          inputSequence: 0,
          pendingInputs: new Map(),
        });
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

      handleExplosion: (gameId, explosion, destroyedBlocks, killedPlayers, spawnedPowerUps) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          // Update map cells for destroyed blocks
          const newMap = { ...state.gameState.map };
          newMap.cells = newMap.cells.map((row) => [...row]);

          for (const block of destroyedBlocks) {
            newMap.cells[block.y][block.x] = 0; // Empty
          }

          // Mark killed players as dead
          const newPlayers = state.gameState.players.map((player) =>
            killedPlayers.includes(player.id) ? { ...player, alive: false } : player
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
                player.id === playerId ? { ...player, alive: false } : player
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
              powerUps: state.gameState.powerUps.filter((p) => p.id !== powerUp.id),
            },
          };
        });

        // TODO: Play power-up sound
      },

      handleGameEnded: (gameId, winnerId) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          return {
            phase: 'ended',
            gameState: {
              ...state.gameState,
              status: 'ended',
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

      fetchMaps: async (serverId) => {
        try {
          const url = serverId
            ? `/api/game/maps?serverId=${serverId}`
            : '/api/game/maps';
          const response = await fetch(url);
          const data = await response.json();

          if (data.ok) {
            set({ availableMaps: data.maps });
          }
        } catch (error) {
          console.error('Failed to fetch maps:', error);
        }
      },

      clearError: () => set({ error: null }),

      reset: () =>
        set({
          phase: 'none',
          lobby: null,
          gameState: null,
          localPlayerId: null,
          inputSequence: 0,
          pendingInputs: new Map(),
          error: null,
          creating: false,
          joining: false,
        }),

      // =======================================================================
      // Settings Actions
      // =======================================================================

      setSoundEnabled: (enabled) => set({ soundEnabled: enabled }),
      setSoundVolume: (volume) => set({ soundVolume: Math.max(0, Math.min(100, volume)) }),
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
      name: 'bomberman-settings',
      partialize: (state) => ({
        soundEnabled: state.soundEnabled,
        soundVolume: state.soundVolume,
        showMinimap: state.showMinimap,
      }),
    }
  )
);

// =============================================================================
// WebSocket Event Handler Setup
// =============================================================================

export function setupBombermanHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useBombermanStore.getState();

  const handleGameEvent = (data: Record<string, unknown>) => {
    const type = data.type as string;

    switch (type) {
      case 'game:created':
        store.handleGameCreated(data.game as GameLobby);
        break;

      case 'game:player_joined':
        store.handlePlayerJoined(
          data.gameId as string,
          data.player as LobbyPlayer
        );
        break;

      case 'game:player_left':
        store.handlePlayerLeft(
          data.gameId as string,
          data.playerId as string
        );
        break;

      case 'game:player_ready':
        store.handlePlayerReady(
          data.gameId as string,
          data.playerId as string,
          data.ready as boolean
        );
        break;

      case 'game:started':
        store.handleGameStarted(
          data.gameId as string,
          data.state as GameState
        );
        break;

      case 'game:state':
        store.handleStateUpdate(
          data.gameId as string,
          data.tick as number,
          data.delta as GameStateDelta
        );
        break;

      case 'game:bomb_placed':
        store.handleBombPlaced(
          data.gameId as string,
          data.bomb as Bomb
        );
        break;

      case 'game:explosion':
        store.handleExplosion(
          data.gameId as string,
          data.explosion as Explosion,
          data.destroyedBlocks as { x: number; y: number }[],
          data.killedPlayers as string[],
          data.spawnedPowerUps as PowerUp[]
        );
        break;

      case 'game:player_died':
        store.handlePlayerDied(
          data.gameId as string,
          data.playerId as string,
          data.killedBy as string
        );
        break;

      case 'game:powerup_collected':
        store.handlePowerUpCollected(
          data.gameId as string,
          data.playerId as string,
          data.powerUp as PowerUp
        );
        break;

      case 'game:ended':
        store.handleGameEnded(
          data.gameId as string,
          data.winnerId as string | null
        );
        break;

      case 'game:error':
        store.handleGameError(
          data.code as string,
          data.message as string
        );
        break;
    }
  };

  // Register handlers for all game events
  const gameEventTypes = [
    'game:created',
    'game:joined',
    'game:player_joined',
    'game:player_left',
    'game:player_ready',
    'game:started',
    'game:state',
    'game:bomb_placed',
    'game:explosion',
    'game:player_died',
    'game:powerup_collected',
    'game:ended',
    'game:error',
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
