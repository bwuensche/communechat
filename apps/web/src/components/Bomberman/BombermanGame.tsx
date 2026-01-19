// Bomberman game main container (F029)
// Modal overlay containing lobby, game canvas, and HUD

import { useEffect, useCallback } from "react";
import {
  useBombermanStore,
  setupBombermanHandlers,
} from "../../stores/bomberman";
import { useAuthStore } from "../../stores/auth";
import { BombermanLobby } from "./BombermanLobby";
import { BombermanCanvas } from "./BombermanCanvas";
import { BombermanHUD } from "./BombermanHUD";
import { BombermanEndScreen } from "./BombermanEndScreen";
import { GameJoinDialog } from "../GameJoinDialog";
import styles from "./BombermanGame.module.css";

export function BombermanGame() {
  const { user } = useAuthStore();
  const {
    phase,
    modalOpen,
    closeModal,
    leaveGame,
    move,
    stopMove,
    placeBomb,
    gameState,
    joinDialogOpen,
    joinDialogChannelId,
    closeJoinDialog,
    joinGame,
    createGame,
  } = useBombermanStore();

  // Set up WebSocket handlers on mount
  useEffect(() => {
    const cleanup = setupBombermanHandlers();
    return cleanup;
  }, []);

  // Set local player ID when user is available
  useEffect(() => {
    if (user) {
      useBombermanStore.setState({ localPlayerId: user.id });
    }
  }, [user]);

  // Handle keyboard input during gameplay
  useEffect(() => {
    if (phase !== "playing") return;

    const keyState = new Map<string, boolean>();

    const handleKeyDown = (e: KeyboardEvent) => {
      // Prevent default for game keys
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "w",
          "a",
          "s",
          "d",
          " ",
        ].includes(e.key)
      ) {
        e.preventDefault();
      }

      // Ignore if key already pressed (held down)
      if (keyState.get(e.key)) return;
      keyState.set(e.key, true);

      switch (e.key) {
        case "ArrowUp":
        case "w":
        case "W":
          move("up");
          break;
        case "ArrowDown":
        case "s":
        case "S":
          move("down");
          break;
        case "ArrowLeft":
        case "a":
        case "A":
          move("left");
          break;
        case "ArrowRight":
        case "d":
        case "D":
          move("right");
          break;
        case " ":
          placeBomb();
          break;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keyState.set(e.key, false);

      switch (e.key) {
        case "ArrowUp":
        case "w":
        case "W":
          stopMove("up");
          break;
        case "ArrowDown":
        case "s":
        case "S":
          stopMove("down");
          break;
        case "ArrowLeft":
        case "a":
        case "A":
          stopMove("left");
          break;
        case "ArrowRight":
        case "d":
        case "D":
          stopMove("right");
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [phase, move, stopMove, placeBomb]);

  // Handle modal close
  const handleClose = useCallback(() => {
    if (phase === "playing") {
      // Confirm before leaving mid-game
      if (!window.confirm("Leave the game? You will forfeit the match.")) {
        return;
      }
    }
    leaveGame();
    closeModal();
  }, [phase, leaveGame, closeModal]);

  // Handle backdrop click
  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) {
        handleClose();
      }
    },
    [handleClose],
  );

  // Handle escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && modalOpen) {
        handleClose();
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [modalOpen, handleClose]);

  // Handle joining a game from the dialog
  const handleJoinGame = useCallback(
    (gameId: string) => {
      joinGame(gameId);
    },
    [joinGame],
  );

  // Handle creating a game from the dialog
  const handleCreateGame = useCallback(() => {
    if (joinDialogChannelId) {
      createGame(joinDialogChannelId);
    }
  }, [createGame, joinDialogChannelId]);

  // Render join dialog if open
  if (joinDialogOpen && joinDialogChannelId) {
    return (
      <GameJoinDialog
        open={joinDialogOpen}
        onClose={closeJoinDialog}
        pluginType="bomberman"
        channelId={joinDialogChannelId}
        onJoinGame={handleJoinGame}
        onCreateGame={handleCreateGame}
        title="Bomberman"
        icon="💣"
        maxPlayersLabel="Up to 8 players"
      />
    );
  }

  if (!modalOpen) {
    return null;
  }

  return (
    <div className={styles.backdrop} onClick={handleBackdropClick}>
      <div className={styles.modal}>
        {/* Header */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.gameIcon}>💣</span>
            <h2 className={styles.title}>Bomberman</h2>
          </div>
          <button
            className={styles.closeButton}
            onClick={handleClose}
            aria-label="Close"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </div>

        {/* Content based on phase */}
        <div className={styles.content}>
          {phase === "lobby" && <BombermanLobby />}

          {(phase === "countdown" || phase === "playing") && gameState && (
            <div className={styles.gameArea}>
              <BombermanCanvas />
              <BombermanHUD />
            </div>
          )}

          {phase === "ended" && <BombermanEndScreen />}

          {phase === "none" && (
            <div className={styles.placeholder}>
              <p>No active game</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
