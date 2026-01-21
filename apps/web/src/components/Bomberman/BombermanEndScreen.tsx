// Bomberman end game screen (F029)
// Shows winner, final standings, and rematch option

import { useBombermanStore } from "../../stores/bomberman";
import styles from "./BombermanEndScreen.module.css";

export function BombermanEndScreen() {
  const { gameState, localPlayerId, gameEndedAt, leaveGame, closeModal } =
    useBombermanStore();

  if (!gameState) return null;

  // Sort players by whether they're alive (winner first)
  const sortedPlayers = [...gameState.players].sort((a, b) => {
    if (a.alive && !b.alive) return -1;
    if (!a.alive && b.alive) return 1;
    return 0;
  });

  const winner = sortedPlayers.find((p) => p.alive);
  const isLocalWinner = winner?.id === localPlayerId;
  const isDraw = !winner;

  const handlePlayAgain = () => {
    // For now, just close and let them create a new game
    leaveGame();
    // Keep modal open so they can see the lobby
  };

  const handleClose = () => {
    leaveGame();
    closeModal();
  };

  return (
    <div className={styles.container}>
      {/* Result banner */}
      <div className={styles.banner}>
        {isDraw ? (
          <>
            <span className={styles.bannerIcon}>🤝</span>
            <h2 className={styles.bannerText}>Draw!</h2>
          </>
        ) : isLocalWinner ? (
          <>
            <span className={styles.bannerIcon}>🏆</span>
            <h2 className={styles.bannerText}>Victory!</h2>
          </>
        ) : (
          <>
            <span className={styles.bannerIcon}>💀</span>
            <h2 className={styles.bannerText}>Defeat</h2>
          </>
        )}
      </div>

      {/* Winner info */}
      {winner && (
        <div className={styles.winnerCard}>
          <div
            className={styles.winnerAvatar}
            style={{ borderColor: winner.color }}
          >
            {winner.avatarUrl ? (
              <img src={winner.avatarUrl} alt={winner.username} />
            ) : (
              <div className={styles.avatarPlaceholder}>
                {winner.username.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          <span className={styles.winnerName}>{winner.username}</span>
          <span className={styles.winnerLabel}>Winner</span>
        </div>
      )}

      {/* Final standings */}
      <div className={styles.standings}>
        <h3 className={styles.standingsTitle}>Final Standings</h3>
        <div className={styles.standingsList}>
          {sortedPlayers.map((player, index) => (
            <div
              key={player.id}
              className={`${styles.standingItem} ${
                player.id === localPlayerId ? styles.localPlayer : ""
              }`}
            >
              <span className={styles.standingRank}>
                {index === 0 && player.alive ? "🥇" : `#${index + 1}`}
              </span>
              <div
                className={styles.playerColor}
                style={{ backgroundColor: player.color }}
              />
              <span className={styles.playerName}>
                {player.username}
                {player.id === localPlayerId && " (You)"}
              </span>
              <span className={styles.playerStatus}>
                {player.alive ? "Survived" : "Eliminated"}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Stats summary */}
      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{gameState.players.length}</span>
          <span className={styles.statLabel}>Players</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>
            {(() => {
              const endTime = gameEndedAt ?? Date.now();
              const durationSecs = Math.floor(
                (endTime - gameState.startedAt) / 1000,
              );
              const mins = Math.floor(durationSecs / 60);
              const secs = durationSecs % 60;
              return `${mins}:${String(secs).padStart(2, "0")}`;
            })()}
          </span>
          <span className={styles.statLabel}>Duration</span>
        </div>
      </div>

      {/* Action buttons */}
      <div className={styles.actions}>
        <button className={styles.playAgainButton} onClick={handlePlayAgain}>
          Play Again
        </button>
        <button className={styles.closeButton} onClick={handleClose}>
          Close
        </button>
      </div>
    </div>
  );
}
