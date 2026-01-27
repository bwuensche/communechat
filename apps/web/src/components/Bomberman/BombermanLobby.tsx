// Bomberman lobby component (F029)
// Pre-game UI showing players, map selection, and ready state

import { useEffect, useCallback } from "react";
import { useBombermanStore } from "../../stores/bomberman";
import type { LobbyPlayer, MapInfo } from "@commune/types";
import styles from "./BombermanLobby.module.css";

export function BombermanLobby() {
  const {
    lobby,
    localPlayerId,
    availableMaps,
    fetchMaps,
    setReady,
    changeMap,
    startGame,
    joinGame,
    canStart,
    error,
    clearError,
  } = useBombermanStore();

  // Fetch maps on mount
  useEffect(() => {
    if (lobby) {
      fetchMaps(lobby.serverId);
    }
  }, [lobby?.serverId, fetchMaps]);

  if (!lobby) {
    return (
      <div className={styles.container}>
        <div className={styles.loading}>Loading lobby...</div>
      </div>
    );
  }

  const isHost = lobby.hostId === localPlayerId;
  const localPlayer = lobby.players.find((p) => p.id === localPlayerId);
  const isReady = localPlayer?.ready ?? false;
  const allReady = lobby.players.every((p) => p.ready);
  const canStartGame = canStart();
  const isInLobby = !!localPlayer;

  // Handle map change
  const handleMapChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const newMapId = e.target.value;
      if (newMapId && newMapId !== lobby.mapId) {
        changeMap(newMapId);
      }
    },
    [lobby.mapId, changeMap],
  );

  return (
    <div className={styles.container}>
      {/* Map Preview */}
      <div className={styles.mapSection}>
        <h3 className={styles.sectionTitle}>Map: {lobby.mapName}</h3>
        <div className={styles.mapPreview}>
          <MapPreviewGrid mapId={lobby.mapId} maps={availableMaps} />
        </div>
        {isHost && availableMaps.length > 0 && (
          <div className={styles.mapSelector}>
            <label htmlFor="map-select" className={styles.mapSelectorLabel}>
              Select Map:
            </label>
            <select
              id="map-select"
              value={lobby.mapId}
              onChange={handleMapChange}
              className={styles.mapSelect}
            >
              {availableMaps.map((map) => (
                <option key={map.id} value={map.id}>
                  {map.name} ({map.width}x{map.height}, up to {map.maxPlayers}{" "}
                  players)
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Players List */}
      <div className={styles.playersSection}>
        <h3 className={styles.sectionTitle}>
          Players ({lobby.players.length}/{lobby.settings.maxPlayers})
        </h3>
        <div className={styles.playersList}>
          {lobby.players.map((player) => (
            <PlayerCard
              key={player.id}
              player={player}
              isLocal={player.id === localPlayerId}
              isHost={player.id === lobby.hostId}
            />
          ))}
          {/* Empty slots */}
          {Array.from({
            length: lobby.settings.maxPlayers - lobby.players.length,
          }).map((_, i) => (
            <div key={`empty-${i}`} className={styles.emptySlot}>
              <span className={styles.emptyText}>Waiting for player...</span>
            </div>
          ))}
        </div>
      </div>

      {/* Game Settings */}
      <div className={styles.settingsSection}>
        <h3 className={styles.sectionTitle}>Settings</h3>
        <div className={styles.settingsGrid}>
          <div className={styles.settingItem}>
            <span className={styles.settingLabel}>Time Limit</span>
            <span className={styles.settingValue}>
              {lobby.settings.timeLimit > 0
                ? `${Math.floor(lobby.settings.timeLimit / 60)}:${String(
                    lobby.settings.timeLimit % 60,
                  ).padStart(2, "0")}`
                : "None"}
            </span>
          </div>
          <div className={styles.settingItem}>
            <span className={styles.settingLabel}>Sudden Death</span>
            <span className={styles.settingValue}>
              {lobby.settings.suddenDeath ? "On" : "Off"}
            </span>
          </div>
          <div className={styles.settingItem}>
            <span className={styles.settingLabel}>Initial Bombs</span>
            <span className={styles.settingValue}>
              {lobby.settings.initialBombs}
            </span>
          </div>
          <div className={styles.settingItem}>
            <span className={styles.settingLabel}>Initial Range</span>
            <span className={styles.settingValue}>
              {lobby.settings.initialRange}
            </span>
          </div>
        </div>
      </div>

      {/* Error message */}
      {error && (
        <div className={styles.error}>
          <span>{error}</span>
          <button onClick={clearError} className={styles.errorDismiss}>
            Dismiss
          </button>
        </div>
      )}

      {/* Action buttons */}
      <div className={styles.actions}>
        {!isInLobby ? (
          /* User is NOT in lobby - show Join button */
          <button
            className={styles.joinButton}
            onClick={() => joinGame(lobby.id)}
            disabled={lobby.players.length >= lobby.settings.maxPlayers}
            title={
              lobby.players.length >= lobby.settings.maxPlayers
                ? "Lobby is full"
                : `Join game on ${lobby.mapName}`
            }
          >
            {lobby.players.length >= lobby.settings.maxPlayers
              ? "Lobby Full"
              : "Join Game"}
          </button>
        ) : (
          /* User IS in lobby - show existing Ready/Start buttons */
          <>
            {!isReady ? (
              <button
                className={styles.readyButton}
                onClick={() => setReady(true)}
              >
                Ready
              </button>
            ) : (
              <button
                className={styles.notReadyButton}
                onClick={() => setReady(false)}
              >
                Not Ready
              </button>
            )}

            {isHost && (
              <button
                className={styles.startButton}
                onClick={startGame}
                disabled={!canStartGame}
                title={
                  !canStartGame
                    ? lobby.players.length < 2
                      ? "Need at least 2 players"
                      : !allReady
                        ? "All players must be ready"
                        : ""
                    : ""
                }
              >
                Start Game
              </button>
            )}
          </>
        )}
      </div>

      {/* Instructions */}
      <div className={styles.instructions}>
        <p>
          <strong>Controls:</strong> WASD or Arrow Keys to move, Space to place
          bomb
        </p>
      </div>
    </div>
  );
}

// =============================================================================
// Player Card Component
// =============================================================================

interface PlayerCardProps {
  player: LobbyPlayer;
  isLocal: boolean;
  isHost: boolean;
}

function PlayerCard({ player, isLocal, isHost }: PlayerCardProps) {
  return (
    <div
      className={`${styles.playerCard} ${isLocal ? styles.localPlayer : ""}`}
      style={{ "--_player-color": player.color } as React.CSSProperties}
    >
      <div className={styles.playerAvatar}>
        {player.avatarUrl ? (
          <img src={player.avatarUrl} alt={player.username} />
        ) : (
          <div className={styles.avatarPlaceholder}>
            {player.username.charAt(0).toUpperCase()}
          </div>
        )}
        <div
          className={styles.playerColorIndicator}
          style={{ backgroundColor: player.color }}
        />
      </div>
      <div className={styles.playerInfo}>
        <span className={styles.playerName}>
          {player.username}
          {isLocal && <span className={styles.youBadge}>(You)</span>}
          {isHost && <span className={styles.hostBadge}>Host</span>}
        </span>
        <span
          className={`${styles.playerStatus} ${
            player.ready ? styles.ready : styles.notReady
          }`}
        >
          {player.ready ? "Ready" : "Not Ready"}
        </span>
      </div>
    </div>
  );
}

// =============================================================================
// Map Preview Grid
// =============================================================================

interface MapPreviewGridProps {
  mapId: string;
  maps: MapInfo[];
}

function MapPreviewGrid({ mapId, maps }: MapPreviewGridProps) {
  const map = maps.find((m) => m.id === mapId);

  if (!map) {
    return (
      <div className={styles.mapPlaceholder}>
        <div className={styles.miniGrid}>
          {/* Simple placeholder grid */}
          {Array.from({ length: 7 }).map((_, y) => (
            <div key={y} className={styles.miniRow}>
              {Array.from({ length: 9 }).map((_, x) => (
                <div
                  key={x}
                  className={`${styles.miniCell} ${
                    x === 0 || x === 8 || y === 0 || y === 6
                      ? styles.wall
                      : x % 2 === 0 && y % 2 === 0
                        ? styles.pillar
                        : ""
                  }`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.mapPlaceholder}>
      <span className={styles.mapDimensions}>
        {map.width} x {map.height}
      </span>
      <span className={styles.mapPlayers}>Up to {map.maxPlayers} players</span>
    </div>
  );
}
