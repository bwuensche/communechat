// SettlersGame Component - Main game modal for Settlers of Mars

import React, { useEffect, useCallback, useState } from "react";
import type { VertexCoord, EdgeCoord, HexCoord } from "@commune/types";
import { useSettlersStore } from "../../stores/settlers";
import { HexGrid } from "./board/HexGrid";
import { ResourcePanel } from "./ui/ResourcePanel";
import { TerraformingTrack } from "./ui/TerraformingTrack";
import { PlayerList, CurrentPlayerIndicator } from "./ui/PlayerList";
import { ActionBar } from "./ui/ActionBar";
import { DiceDisplay } from "./ui/DiceDisplay";
import { SettlersLobby } from "./SettlersLobby";
import { GameJoinDialog } from "../GameJoinDialog";

interface SettlersGameProps {
  onClose: () => void;
}

export const SettlersGame: React.FC<SettlersGameProps> = ({ onClose }) => {
  const {
    lobby,
    localPlayerId,
    gameState,
    placementMode,
    validPlacements,
    error,
    // Join dialog state
    joinDialogOpen,
    joinDialogChannelId,
    // Actions
    createGame,
    joinGame,
    leaveGame,
    setReady,
    startGame,
    rollDice,
    build,
    moveDustStorm,
    endTurn,
    setPlacementMode,
    clearError,
    closeJoinDialog,
  } = useSettlersStore();

  // Derive sessionId and lobbyState from store data
  const sessionId = lobby?.id || gameState?.id;
  const lobbyState = lobby;
  // Use last dice roll from game state
  const lastDiceRoll = gameState?.lastDiceRoll
    ? { dice1: gameState.lastDiceRoll[0], dice2: gameState.lastDiceRoll[1] }
    : null;
  const isRolling = false; // Could be a UI state if needed

  const [showTrade, setShowTrade] = useState(false);

  // Get current player info
  const localPlayer = gameState?.players.find((p) => p.id === localPlayerId);
  const currentPlayer = gameState?.players.find(
    (p) => p.id === gameState?.activePlayerId,
  );
  const isCurrentPlayer = localPlayerId === gameState?.activePlayerId;

  // Handle vertex click (for outpost/dome placement)
  const handleVertexClick = useCallback(
    (vertex: VertexCoord) => {
      if (placementMode === "outpost" || placementMode === "dome") {
        build(placementMode, vertex);
        setPlacementMode(null);
      }
    },
    [placementMode, build, setPlacementMode],
  );

  // Handle edge click (for tube placement)
  const handleEdgeClick = useCallback(
    (edge: EdgeCoord) => {
      if (placementMode === "tube") {
        build("tube", edge);
        setPlacementMode(null);
      }
    },
    [placementMode, build, setPlacementMode],
  );

  // Handle hex click (for dust storm movement)
  const handleHexClick = useCallback(
    (hex: HexCoord) => {
      if (placementMode === "dust_storm") {
        moveDustStorm(hex);
        setPlacementMode(null);
      }
    },
    [placementMode, moveDustStorm, setPlacementMode],
  );

  // Auto-clear errors after 5 seconds
  useEffect(() => {
    if (error) {
      const timer = setTimeout(clearError, 5000);
      return () => clearTimeout(timer);
    }
  }, [error, clearError]);

  // Handle join game from dialog
  const handleJoinGame = useCallback(
    (gameId: string) => {
      joinGame(gameId);
      closeJoinDialog();
    },
    [joinGame, closeJoinDialog],
  );

  // Handle create game from dialog
  const handleCreateGame = useCallback(() => {
    if (joinDialogChannelId) {
      createGame(joinDialogChannelId);
      closeJoinDialog();
    }
  }, [createGame, joinDialogChannelId, closeJoinDialog]);

  // If join dialog is open, render it
  if (joinDialogOpen && joinDialogChannelId) {
    return (
      <GameJoinDialog
        open={joinDialogOpen}
        onClose={closeJoinDialog}
        pluginType="settlers"
        channelId={joinDialogChannelId}
        onJoinGame={handleJoinGame}
        onCreateGame={handleCreateGame}
        title="Settlers of Mars"
        icon={<span style={{ fontSize: "24px" }}>🔴</span>}
        maxPlayersLabel="3-6 players"
      />
    );
  }

  // If no session, show create/join screen
  if (!sessionId) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0, 0, 0, 0.8)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 1000,
        }}
      >
        <div
          style={{
            background: "var(--color-bg-base)",
            borderRadius: "var(--radius-lg)",
            padding: "var(--space-8)",
            maxWidth: "400px",
            width: "90%",
          }}
        >
          <h2
            style={{
              fontSize: "var(--text-2xl)",
              fontWeight: "var(--font-bold)",
              fontFamily: "var(--font-display)",
              color: "var(--color-text-primary)",
              textAlign: "center",
              marginBottom: "var(--space-6)",
            }}
          >
            🔴 Settlers of Mars
          </h2>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-3)",
            }}
          >
            <button
              onClick={() => createGame("default")}
              style={{
                padding: "var(--space-3) var(--space-4)",
                background: "var(--color-primary-500)",
                color: "var(--color-neutral-100)",
                border: "none",
                borderRadius: "var(--radius-default)",
                fontFamily: "var(--font-display)",
                fontWeight: "var(--font-semibold)",
                fontSize: "var(--text-base)",
                cursor: "pointer",
              }}
            >
              Create New Game
            </button>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--space-2)",
              }}
            >
              <div
                style={{
                  flex: 1,
                  height: "1px",
                  background: "var(--color-border-subtle)",
                }}
              />
              <span
                style={{
                  fontSize: "var(--text-xs)",
                  color: "var(--color-text-muted)",
                }}
              >
                or
              </span>
              <div
                style={{
                  flex: 1,
                  height: "1px",
                  background: "var(--color-border-subtle)",
                }}
              />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.target as HTMLFormElement;
                const input = form.elements.namedItem(
                  "sessionId",
                ) as HTMLInputElement;
                if (input.value) {
                  joinGame(input.value);
                }
              }}
              style={{
                display: "flex",
                gap: "var(--space-2)",
              }}
            >
              <input
                name="sessionId"
                placeholder="Session ID"
                style={{
                  flex: 1,
                  padding: "var(--space-2) var(--space-3)",
                  background: "var(--color-bg-surface)",
                  color: "var(--color-text-primary)",
                  border: "1px solid var(--color-border-subtle)",
                  borderRadius: "var(--radius-default)",
                  fontFamily: "var(--font-mono)",
                  fontSize: "var(--text-sm)",
                }}
              />
              <button
                type="submit"
                style={{
                  padding: "var(--space-2) var(--space-4)",
                  background: "var(--color-bg-elevated)",
                  color: "var(--color-text-primary)",
                  border: "1px solid var(--color-border-subtle)",
                  borderRadius: "var(--radius-default)",
                  fontFamily: "var(--font-body)",
                  fontWeight: "var(--font-medium)",
                  fontSize: "var(--text-sm)",
                  cursor: "pointer",
                }}
              >
                Join
              </button>
            </form>

            <button
              onClick={onClose}
              style={{
                marginTop: "var(--space-4)",
                padding: "var(--space-2) var(--space-4)",
                background: "transparent",
                color: "var(--color-text-muted)",
                border: "none",
                fontFamily: "var(--font-body)",
                fontSize: "var(--text-sm)",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  // If in lobby, show lobby screen
  if (lobbyState && !gameState) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "var(--color-bg-base)",
          overflow: "auto",
          zIndex: 1000,
        }}
      >
        <button
          onClick={onClose}
          style={{
            position: "absolute",
            top: "var(--space-4)",
            right: "var(--space-4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 32,
            height: 32,
            padding: 0,
            background: "var(--color-bg-surface)",
            color: "var(--color-text-secondary)",
            border: "1px solid var(--color-border-subtle)",
            borderRadius: "var(--radius-default)",
            cursor: "pointer",
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            style={{ width: 16, height: 16 }}
          >
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>

        <SettlersLobby
          sessionId={sessionId || ""}
          players={lobbyState.players.map((p) => ({
            id: p.id,
            name: p.username,
            color: p.color,
            isReady: p.ready,
            isHost: p.id === lobbyState.hostId,
          }))}
          localPlayerId={localPlayerId || ""}
          isHost={lobbyState.hostId === localPlayerId}
          isReady={
            lobbyState.players.find(
              (p: { id: string }) => p.id === localPlayerId,
            )?.ready || false
          }
          onReady={() => {
            const currentReady =
              lobbyState?.players.find(
                (p: { id: string }) => p.id === localPlayerId,
              )?.ready || false;
            setReady(!currentReady);
          }}
          onStart={startGame}
          onLeave={leaveGame}
        />
      </div>
    );
  }

  // Main game view
  if (!gameState || !localPlayer) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "var(--color-bg-base)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 1000,
        }}
      >
        <div style={{ color: "var(--color-text-muted)" }}>Loading game...</div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "var(--color-bg-base)",
        display: "grid",
        gridTemplateColumns: "280px 1fr 280px",
        gridTemplateRows: "auto 1fr auto",
        gap: "var(--space-3)",
        padding: "var(--space-3)",
        zIndex: 1000,
      }}
    >
      {/* Error toast */}
      {error && (
        <div
          style={{
            position: "absolute",
            top: "var(--space-4)",
            left: "50%",
            transform: "translateX(-50%)",
            padding: "var(--space-2) var(--space-4)",
            background: "var(--color-error-500)",
            color: "var(--color-neutral-100)",
            borderRadius: "var(--radius-default)",
            fontSize: "var(--text-sm)",
            zIndex: 1001,
          }}
        >
          {error}
        </div>
      )}

      {/* Header */}
      <div
        style={{
          gridColumn: "1 / -1",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "var(--space-2) var(--space-3)",
          background: "var(--color-bg-elevated)",
          borderRadius: "var(--radius-default)",
        }}
      >
        <h1
          style={{
            fontSize: "var(--text-lg)",
            fontWeight: "var(--font-bold)",
            fontFamily: "var(--font-display)",
            color: "var(--color-text-primary)",
          }}
        >
          🔴 Settlers of Mars
        </h1>

        {currentPlayer && (
          <CurrentPlayerIndicator
            player={currentPlayer}
            isLocal={isCurrentPlayer}
          />
        )}

        <button
          onClick={onClose}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 28,
            height: 28,
            padding: 0,
            background: "transparent",
            color: "var(--color-text-muted)",
            border: "none",
            cursor: "pointer",
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            style={{ width: 16, height: 16 }}
          >
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </div>

      {/* Left sidebar - Player info */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-3)",
          overflow: "auto",
        }}
      >
        <PlayerList
          players={gameState.players}
          currentPlayerId={gameState.activePlayerId}
          localPlayerId={localPlayerId || ""}
          longestRoadPlayerId={gameState.longestRoadHolder || undefined}
          largestArmyPlayerId={gameState.largestArmyHolder || undefined}
        />

        <TerraformingTrack
          track={{
            temperature: gameState.terraformTracks.temperature.current,
            oxygen: gameState.terraformTracks.oxygen.current,
            water: gameState.terraformTracks.water.current,
          }}
        />
      </div>

      {/* Main game board */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-3)",
          minHeight: 0,
        }}
      >
        {/* Dice display */}
        {lastDiceRoll && (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
            }}
          >
            <DiceDisplay
              dice1={lastDiceRoll.dice1}
              dice2={lastDiceRoll.dice2}
              isRolling={isRolling}
              size="md"
            />
          </div>
        )}

        {/* Hex grid */}
        <div
          style={{
            flex: 1,
            background: "var(--color-bg-elevated)",
            borderRadius: "var(--radius-default)",
            border: "1px solid var(--color-border-subtle)",
            overflow: "hidden",
          }}
        >
          <HexGrid
            gameState={gameState}
            localPlayerId={localPlayerId || ""}
            placementMode={placementMode}
            validPlacements={validPlacements}
            onVertexClick={handleVertexClick}
            onEdgeClick={handleEdgeClick}
            onHexClick={handleHexClick}
          />
        </div>
      </div>

      {/* Right sidebar - Resources and actions */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-3)",
          overflow: "auto",
        }}
      >
        <ResourcePanel resources={localPlayer.resources} showRatios={false} />

        <ActionBar
          phase={gameState.phase}
          isCurrentPlayer={isCurrentPlayer}
          resources={localPlayer.resources}
          canBuildOutpost={true} // TODO: Calculate from valid placements
          canBuildDome={true}
          canBuildTube={true}
          canBuyTechCard={true}
          onRollDice={rollDice}
          onBuildOutpost={() => setPlacementMode("outpost")}
          onBuildDome={() => setPlacementMode("dome")}
          onBuildTube={() => setPlacementMode("tube")}
          onBuyTechCard={() => {
            /* TODO */
          }}
          onTrade={() => setShowTrade(true)}
          onEndTurn={endTurn}
          onMoveDustStorm={() => setPlacementMode("dust_storm")}
          isRolling={isRolling}
        />

        {/* Tech cards */}
        {localPlayer.techCards.length > 0 && (
          <div
            style={{
              padding: "var(--space-3)",
              background: "var(--color-bg-elevated)",
              borderRadius: "var(--radius-default)",
              border: "1px solid var(--color-border-subtle)",
            }}
          >
            <h4
              style={{
                fontSize: "var(--text-sm)",
                fontWeight: "var(--font-semibold)",
                color: "var(--color-text-secondary)",
                marginBottom: "var(--space-2)",
              }}
            >
              Technology Cards ({localPlayer.techCards.length})
            </h4>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "var(--space-1)",
              }}
            >
              {localPlayer.techCards.map((card, i) => (
                <span
                  key={i}
                  style={{
                    padding: "var(--space-1) var(--space-2)",
                    background: "var(--color-bg-surface)",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "var(--text-xs)",
                    color: "var(--color-text-primary)",
                  }}
                >
                  🃏 {card.type}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom action bar */}
      <div
        style={{
          gridColumn: "1 / -1",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: "var(--space-4)",
          padding: "var(--space-2)",
          background: "var(--color-bg-elevated)",
          borderRadius: "var(--radius-default)",
        }}
      >
        <span
          style={{
            fontSize: "var(--text-sm)",
            color: "var(--color-text-muted)",
          }}
        >
          Turn {gameState.turn}
        </span>

        <span
          style={{
            fontSize: "var(--text-sm)",
            color: "var(--color-text-muted)",
          }}
        >
          |
        </span>

        <span
          style={{
            fontSize: "var(--text-sm)",
            color: "var(--color-text-muted)",
          }}
        >
          Target: {gameState.players.length > 4 ? "12" : "10"} VP
        </span>

        {placementMode && (
          <>
            <span
              style={{
                fontSize: "var(--text-sm)",
                color: "var(--color-text-muted)",
              }}
            >
              |
            </span>
            <span
              style={{
                fontSize: "var(--text-sm)",
                color: "var(--color-primary-500)",
              }}
            >
              Placing: {placementMode}
            </span>
            <button
              onClick={() => setPlacementMode(null)}
              style={{
                padding: "var(--space-1) var(--space-2)",
                background: "var(--color-bg-surface)",
                color: "var(--color-text-secondary)",
                border: "1px solid var(--color-border-subtle)",
                borderRadius: "var(--radius-sm)",
                fontSize: "var(--text-xs)",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default SettlersGame;
