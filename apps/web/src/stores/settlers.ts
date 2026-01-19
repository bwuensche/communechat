// Settlers of Mars game state management

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  SettlersGameLobby,
  SettlersGameState,
  SettlersLobbyPlayer,
  SettlersGameSettings,
  SettlersMapInfo,
  SettlersResourceHand,
  SettlersResourceType,
  SettlersStructureType,
  HexCoord,
  VertexCoord,
  EdgeCoord,
  TradeOffer,
  TechCard,
  TerraformTrackType,
} from "@commune/types";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";

// =============================================================================
// Types
// =============================================================================

interface SettlersSettings {
  soundEnabled: boolean;
  soundVolume: number; // 0-100
  showResourceCounts: boolean;
  showTradeRatios: boolean;
}

type SettlersPhase = "none" | "lobby" | "setup" | "playing" | "ended";

interface SettlersState extends SettlersSettings {
  // Current game phase
  phase: SettlersPhase;

  // Lobby state (before game starts)
  lobby: SettlersGameLobby | null;

  // Game state (during gameplay)
  gameState: SettlersGameState | null;

  // Local player info
  localPlayerId: string | null;

  // Available maps (cached)
  availableMaps: SettlersMapInfo[];

  // Modal state
  modalOpen: boolean;

  // Error state
  error: string | null;

  // Loading states
  creating: boolean;
  joining: boolean;

  // Join dialog state (for GameJoinDialog)
  joinDialogOpen: boolean;
  joinDialogChannelId: string | null;

  // Placement mode
  placementMode: "outpost" | "dome" | "tube" | "dust_storm" | null;
  validPlacements: VertexCoord[] | EdgeCoord[] | HexCoord[];

  // Trading state
  pendingTrade: TradeOffer | null;

  // Tech card being played
  playingTechCard: TechCard | null;

  // Actions - Game management
  createGame: (
    channelId: string,
    mapId?: string,
    settings?: Partial<SettlersGameSettings>,
  ) => Promise<void>;
  joinGame: (gameId: string) => Promise<void>;
  leaveGame: () => Promise<void>;
  setReady: (ready: boolean) => Promise<void>;
  startGame: () => Promise<void>;

  // Actions - Gameplay
  rollDice: () => void;
  build: (
    structureType: SettlersStructureType,
    location: VertexCoord | EdgeCoord,
  ) => void;
  moveDustStorm: (targetHex: HexCoord, stealFromPlayerId?: string) => void;
  discard: (resources: Partial<SettlersResourceHand>) => void;
  endTurn: () => void;

  // Actions - Trading
  proposeTrade: (
    offering: Partial<SettlersResourceHand>,
    requesting: Partial<SettlersResourceHand>,
  ) => void;
  respondToTrade: (tradeId: string, accept: boolean) => void;
  completeTrade: (tradeId: string, acceptingPlayerId: string) => void;
  cancelTrade: (tradeId: string) => void;
  bankTrade: (
    giving: Partial<SettlersResourceHand>,
    receiving: Partial<SettlersResourceHand>,
  ) => void;

  // Actions - Tech Cards
  buyTechCard: () => void;
  playTechCard: (
    cardId: string,
    cardType: string,
    data?: {
      targetResource?: SettlersResourceType;
      resources?: [SettlersResourceType, SettlersResourceType];
    },
  ) => void;

  // Actions - State updates (from WebSocket)
  handleGameCreated: (game: SettlersGameLobby) => void;
  handlePlayerJoined: (gameId: string, player: SettlersLobbyPlayer) => void;
  handlePlayerLeft: (gameId: string, playerId: string) => void;
  handlePlayerReady: (gameId: string, playerId: string, ready: boolean) => void;
  handleGameStarted: (gameId: string, state: SettlersGameState) => void;
  handleStateUpdate: (gameId: string, state: SettlersGameState) => void;
  handleDiceRolled: (
    gameId: string,
    dice: [number, number],
    total: number,
    resourcesDistributed: Record<string, Partial<SettlersResourceHand>>,
  ) => void;
  handleTradeProposed: (gameId: string, trade: TradeOffer) => void;
  handleTradeResponded: (
    gameId: string,
    tradeId: string,
    playerId: string,
    response: "accepted" | "rejected",
  ) => void;
  handleTradeCompleted: (gameId: string, tradeId: string) => void;
  handleTradeCancelled: (gameId: string, tradeId: string) => void;
  handleTerraformProgress: (
    gameId: string,
    track: TerraformTrackType,
    playerId: string,
    newValue: number,
  ) => void;
  handleVictory: (
    gameId: string,
    winnerId: string,
    finalScores: Record<
      string,
      { visible: number; hidden: number; total: number }
    >,
  ) => void;
  handleGameError: (code: string, message: string) => void;

  // Actions - UI
  openModal: () => void;
  closeModal: () => void;
  openJoinDialog: (channelId: string) => void;
  closeJoinDialog: () => void;
  setPlacementMode: (
    mode: SettlersState["placementMode"],
    validPlacements?: SettlersState["validPlacements"],
  ) => void;
  clearPlacementMode: () => void;
  setPlayingTechCard: (card: TechCard | null) => void;
  fetchMaps: (serverId?: string) => Promise<void>;
  clearError: () => void;
  reset: () => void;

  // Actions - Settings
  setSoundEnabled: (enabled: boolean) => void;
  setSoundVolume: (volume: number) => void;
  setShowResourceCounts: (show: boolean) => void;
  setShowTradeRatios: (show: boolean) => void;

  // Helpers
  isLocalPlayer: (playerId: string) => boolean;
  getLocalPlayer: () => SettlersLobbyPlayer | null;
  getLocalPlayerState: () => SettlersGameState["players"][0] | null;
  canStart: () => boolean;
  isMyTurn: () => boolean;
}

const DEFAULT_SETTINGS: SettlersSettings = {
  soundEnabled: true,
  soundVolume: 70,
  showResourceCounts: true,
  showTradeRatios: true,
};

// =============================================================================
// Store
// =============================================================================

export const useSettlersStore = create<SettlersState>()(
  persist(
    (set, get) => ({
      // Initial state
      ...DEFAULT_SETTINGS,
      phase: "none",
      lobby: null,
      gameState: null,
      localPlayerId: null,
      availableMaps: [],
      modalOpen: false,
      error: null,
      creating: false,
      joining: false,
      joinDialogOpen: false,
      joinDialogChannelId: null,
      placementMode: null,
      validPlacements: [],
      pendingTrade: null,
      playingTechCard: null,

      // =======================================================================
      // Game Management Actions
      // =======================================================================

      createGame: async (channelId, mapId, settings) => {
        const { send } = useWebSocketStore.getState();

        set({ creating: true, error: null });

        try {
          send({
            type: "settlers:create",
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
            type: "settlers:join",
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
          type: "settlers:leave",
          gameId: lobby.id,
        });

        set({
          phase: "none",
          lobby: null,
          gameState: null,
          localPlayerId: null,
          placementMode: null,
          validPlacements: [],
          pendingTrade: null,
        });
      },

      setReady: async (ready) => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: "settlers:ready",
          gameId: lobby.id,
          ready,
        });
      },

      startGame: async () => {
        const { send } = useWebSocketStore.getState();
        const { lobby } = get();

        if (!lobby) return;

        send({
          type: "settlers:start",
          gameId: lobby.id,
        });
      },

      // =======================================================================
      // Gameplay Actions
      // =======================================================================

      rollDice: () => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState || gameState.phase !== "roll_dice") return;

        send({
          type: "settlers:roll_dice",
          gameId: gameState.id,
        });
      },

      build: (structureType, location) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:build",
          gameId: gameState.id,
          structureType,
          location,
        });

        set({ placementMode: null, validPlacements: [] });
      },

      moveDustStorm: (targetHex, stealFromPlayerId) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:move_dust_storm",
          gameId: gameState.id,
          targetHex,
          stealFromPlayerId,
        });

        set({ placementMode: null, validPlacements: [] });
      },

      discard: (resources) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:discard",
          gameId: gameState.id,
          resources,
        });
      },

      endTurn: () => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:end_turn",
          gameId: gameState.id,
        });
      },

      // =======================================================================
      // Trading Actions
      // =======================================================================

      proposeTrade: (offering, requesting) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:trade_propose",
          gameId: gameState.id,
          offering,
          requesting,
        });
      },

      respondToTrade: (tradeId, accept) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:trade_respond",
          gameId: gameState.id,
          tradeId,
          accept,
        });
      },

      completeTrade: (tradeId, acceptingPlayerId) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:trade_complete",
          gameId: gameState.id,
          tradeId,
          acceptingPlayerId,
        });
      },

      cancelTrade: (tradeId) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:trade_cancel",
          gameId: gameState.id,
          tradeId,
        });
      },

      bankTrade: (giving, receiving) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:bank_trade",
          gameId: gameState.id,
          giving,
          receiving,
        });
      },

      // =======================================================================
      // Tech Card Actions
      // =======================================================================

      buyTechCard: () => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:buy_tech_card",
          gameId: gameState.id,
        });
      },

      playTechCard: (cardId, cardType, data) => {
        const { send } = useWebSocketStore.getState();
        const { gameState } = get();

        if (!gameState) return;

        send({
          type: "settlers:play_tech_card",
          gameId: gameState.id,
          cardId,
          cardType,
          data,
        });

        set({ playingTechCard: null });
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

      handlePlayerJoined: (gameId, player) => {
        const { user } = useAuthStore.getState();
        set((state) => {
          if (!state.lobby || state.lobby.id !== gameId) return state;

          const updates: Partial<SettlersState> = {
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

      handleGameStarted: (gameId, state) => {
        set({
          phase:
            state.phase === "setup_initial_placement" ? "setup" : "playing",
          gameState: state,
        });
      },

      handleStateUpdate: (gameId, state) => {
        set((currentState) => {
          if (!currentState.gameState || currentState.gameState.id !== gameId) {
            return currentState;
          }

          // Update phase based on game state
          let phase: SettlersPhase = "playing";
          if (state.phase === "setup_initial_placement") {
            phase = "setup";
          } else if (state.phase === "game_over") {
            phase = "ended";
          }

          return {
            gameState: state,
            phase,
            pendingTrade: state.currentTrade,
          };
        });
      },

      handleDiceRolled: (_gameId, dice, total, _resourcesDistributed) => {
        // Could show animation or notification here
        console.log(`Dice rolled: ${dice[0]} + ${dice[1]} = ${total}`);
      },

      handleTradeProposed: (gameId, trade) => {
        set((state) => {
          if (!state.gameState || state.gameState.id !== gameId) return state;

          return {
            pendingTrade: trade,
            gameState: {
              ...state.gameState,
              currentTrade: trade,
            },
          };
        });
      },

      handleTradeResponded: (gameId, tradeId, playerId, response) => {
        set((state) => {
          if (!state.pendingTrade || state.pendingTrade.id !== tradeId)
            return state;

          return {
            pendingTrade: {
              ...state.pendingTrade,
              responses: {
                ...state.pendingTrade.responses,
                [playerId]: response,
              },
            },
          };
        });
      },

      handleTradeCompleted: (_gameId, _tradeId) => {
        set({ pendingTrade: null });
      },

      handleTradeCancelled: (_gameId, _tradeId) => {
        set({ pendingTrade: null });
      },

      handleTerraformProgress: (gameId, track, playerId, newValue) => {
        // Could show notification here
        console.log(`${track} track advanced to ${newValue}`);
      },

      handleVictory: (_gameId, _winnerId, _finalScores) => {
        set({ phase: "ended" });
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
        set({ joinDialogOpen: true, joinDialogChannelId: channelId }),
      closeJoinDialog: () =>
        set({ joinDialogOpen: false, joinDialogChannelId: null }),

      setPlacementMode: (mode, validPlacements = []) => {
        set({ placementMode: mode, validPlacements });
      },

      clearPlacementMode: () => {
        set({ placementMode: null, validPlacements: [] });
      },

      setPlayingTechCard: (card) => {
        set({ playingTechCard: card });
      },

      fetchMaps: async (serverId) => {
        try {
          const url = serverId
            ? `/api/settlers/maps?serverId=${serverId}`
            : "/api/settlers/maps";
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
          lobby: null,
          gameState: null,
          localPlayerId: null,
          error: null,
          creating: false,
          joining: false,
          joinDialogOpen: false,
          joinDialogChannelId: null,
          placementMode: null,
          validPlacements: [],
          pendingTrade: null,
          playingTechCard: null,
        }),

      // =======================================================================
      // Settings Actions
      // =======================================================================

      setSoundEnabled: (enabled) => set({ soundEnabled: enabled }),
      setSoundVolume: (volume) =>
        set({ soundVolume: Math.max(0, Math.min(100, volume)) }),
      setShowResourceCounts: (show) => set({ showResourceCounts: show }),
      setShowTradeRatios: (show) => set({ showTradeRatios: show }),

      // =======================================================================
      // Helpers
      // =======================================================================

      isLocalPlayer: (playerId) => get().localPlayerId === playerId,

      getLocalPlayer: () => {
        const { lobby, localPlayerId } = get();
        if (!lobby || !localPlayerId) return null;
        return lobby.players.find((p) => p.id === localPlayerId) || null;
      },

      getLocalPlayerState: () => {
        const { gameState, localPlayerId } = get();
        if (!gameState || !localPlayerId) return null;
        return gameState.players.find((p) => p.id === localPlayerId) || null;
      },

      canStart: () => {
        const { lobby, localPlayerId } = get();
        if (!lobby || !localPlayerId) return false;

        // Only host can start
        if (lobby.hostId !== localPlayerId) return false;

        // Need at least 3 players
        if (lobby.players.length < 3) return false;

        // All players must be ready
        return lobby.players.every((p) => p.ready);
      },

      isMyTurn: () => {
        const { gameState, localPlayerId } = get();
        if (!gameState || !localPlayerId) return false;
        return gameState.activePlayerId === localPlayerId;
      },
    }),
    {
      name: "settlers-settings",
      partialize: (state) => ({
        soundEnabled: state.soundEnabled,
        soundVolume: state.soundVolume,
        showResourceCounts: state.showResourceCounts,
        showTradeRatios: state.showTradeRatios,
      }),
    },
  ),
);

// =============================================================================
// WebSocket Event Handler Setup
// =============================================================================

export function setupSettlersHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useSettlersStore.getState();

  const handleSettlersEvent = (data: unknown) => {
    const eventData = data as Record<string, unknown>;
    const type = eventData.type as string;

    switch (type) {
      case "settlers:created":
        store.handleGameCreated(eventData.game as SettlersGameLobby);
        break;

      case "settlers:player_joined":
        store.handlePlayerJoined(
          eventData.gameId as string,
          eventData.player as SettlersLobbyPlayer,
        );
        break;

      case "settlers:player_left":
        store.handlePlayerLeft(
          eventData.gameId as string,
          eventData.playerId as string,
        );
        break;

      case "settlers:player_ready":
        store.handlePlayerReady(
          eventData.gameId as string,
          eventData.playerId as string,
          eventData.ready as boolean,
        );
        break;

      case "settlers:started":
        store.handleGameStarted(
          eventData.gameId as string,
          eventData.state as SettlersGameState,
        );
        break;

      case "settlers:state":
        store.handleStateUpdate(
          eventData.gameId as string,
          eventData.state as SettlersGameState,
        );
        break;

      case "settlers:dice_rolled":
        store.handleDiceRolled(
          eventData.gameId as string,
          eventData.dice as [number, number],
          eventData.total as number,
          eventData.resourcesDistributed as Record<
            string,
            Partial<SettlersResourceHand>
          >,
        );
        break;

      case "settlers:trade_proposed":
        store.handleTradeProposed(
          eventData.gameId as string,
          eventData.trade as TradeOffer,
        );
        break;

      case "settlers:trade_responded":
        store.handleTradeResponded(
          eventData.gameId as string,
          eventData.tradeId as string,
          eventData.playerId as string,
          eventData.response as "accepted" | "rejected",
        );
        break;

      case "settlers:trade_completed":
        store.handleTradeCompleted(
          eventData.gameId as string,
          eventData.tradeId as string,
        );
        break;

      case "settlers:trade_cancelled":
        store.handleTradeCancelled(
          eventData.gameId as string,
          eventData.tradeId as string,
        );
        break;

      case "settlers:terraform_progress":
        store.handleTerraformProgress(
          eventData.gameId as string,
          eventData.track as TerraformTrackType,
          eventData.playerId as string,
          eventData.newValue as number,
        );
        break;

      case "settlers:victory":
        store.handleVictory(
          eventData.gameId as string,
          eventData.winnerId as string,
          eventData.finalScores as Record<
            string,
            { visible: number; hidden: number; total: number }
          >,
        );
        break;

      case "settlers:error":
        store.handleGameError(
          eventData.code as string,
          eventData.message as string,
        );
        break;
    }
  };

  // Register handlers for all settlers events
  const settlersEventTypes = [
    "settlers:created",
    "settlers:joined",
    "settlers:player_joined",
    "settlers:player_left",
    "settlers:player_ready",
    "settlers:started",
    "settlers:state",
    "settlers:dice_rolled",
    "settlers:structure_built",
    "settlers:dust_storm_moved",
    "settlers:trade_proposed",
    "settlers:trade_responded",
    "settlers:trade_completed",
    "settlers:trade_cancelled",
    "settlers:terraform_progress",
    "settlers:victory",
    "settlers:ended",
    "settlers:error",
  ];

  for (const eventType of settlersEventTypes) {
    addHandler(eventType, handleSettlersEvent);
  }

  // Return cleanup function
  return () => {
    for (const eventType of settlersEventTypes) {
      removeHandler(eventType, handleSettlersEvent);
    }
  };
}
