// Bomberman HUD overlay (F029)
// Shows player stats, time remaining, and game info

import { useBombermanStore } from "../../stores/bomberman";
import type { PlayerState } from "@commune/types";
import styles from "./BombermanHUD.module.css";

export function BombermanHUD() {
  const { gameState, localPlayerId, phase, countdownValue } =
    useBombermanStore();

  if (!gameState) return null;

  const localPlayer = gameState.players.find((p) => p.id === localPlayerId);
  const alivePlayers = gameState.players.filter((p) => p.alive);

  // Format time remaining
  const formatTime = (seconds: number | null): string => {
    if (seconds === null) return "--:--";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <div className={styles.hud}>
      {/* Top bar - Time and players alive */}
      <div className={styles.topBar}>
        <div className={styles.playersAlive}>
          <span className={styles.aliveIcon}>👥</span>
          <span className={styles.aliveCount}>
            {alivePlayers.length} / {gameState.players.length}
          </span>
        </div>

        {gameState.settings.timeLimit > 0 && (
          <div className={styles.timer}>
            <span className={styles.timerIcon}>⏱️</span>
            <span
              className={`${styles.timerValue} ${
                gameState.timeRemaining !== null && gameState.timeRemaining < 30
                  ? styles.timerWarning
                  : ""
              }`}
            >
              {formatTime(gameState.timeRemaining)}
            </span>
          </div>
        )}
      </div>

      {/* Countdown overlay */}
      {phase === "countdown" && (
        <div className={styles.countdown}>
          <span className={styles.countdownNumber}>{countdownValue}</span>
          <span className={styles.countdownText}>GET READY!</span>
        </div>
      )}

      {/* Local player stats */}
      {localPlayer && (
        <div className={styles.localStats}>
          {localPlayer.alive ? (
            <>
              <div className={styles.statItem}>
                <span className={styles.statIcon}>💣</span>
                <span className={styles.statValue}>
                  {localPlayer.bombs}/{localPlayer.maxBombs}
                </span>
              </div>
              <div className={styles.statItem}>
                <span className={styles.statIcon}>🔥</span>
                <span className={styles.statValue}>{localPlayer.range}</span>
              </div>
              <div className={styles.statItem}>
                <span className={styles.statIcon}>👟</span>
                <span className={styles.statValue}>
                  {localPlayer.speed.toFixed(1)}x
                </span>
              </div>
            </>
          ) : (
            <div className={styles.deadOverlay}>
              <span className={styles.deadText}>💀 ELIMINATED</span>
              <span className={styles.spectatingText}>Spectating...</span>
            </div>
          )}
        </div>
      )}

      {/* Player list (sidebar) */}
      <div className={styles.playerList}>
        {gameState.players.map((player) => (
          <PlayerListItem
            key={player.id}
            player={player}
            isLocal={player.id === localPlayerId}
          />
        ))}
      </div>
    </div>
  );
}

// =============================================================================
// Player List Item
// =============================================================================

interface PlayerListItemProps {
  player: PlayerState;
  isLocal: boolean;
}

function PlayerListItem({ player, isLocal }: PlayerListItemProps) {
  return (
    <div
      className={`${styles.playerItem} ${!player.alive ? styles.playerDead : ""} ${
        isLocal ? styles.playerLocal : ""
      }`}
    >
      <div
        className={styles.playerColor}
        style={{ backgroundColor: player.color }}
      />
      <span className={styles.playerName}>
        {player.username}
        {isLocal && " (You)"}
      </span>
      {!player.alive && <span className={styles.playerDeadIcon}>💀</span>}
    </div>
  );
}
