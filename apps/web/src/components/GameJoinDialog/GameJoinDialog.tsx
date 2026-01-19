// GameJoinDialog - Reusable dialog for joining or creating game lobbies
// Generic component that works with any game plugin (Bomberman, Settlers, etc.)

import { useState, useEffect, useCallback } from "react";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useWebSocketStore } from "../../stores/websocket";
import type { PluginLobbyInfo, PluginLobbyType } from "@commune/types";
import styles from "./GameJoinDialog.module.css";

interface GameJoinDialogProps {
  /** Whether the dialog is open */
  open: boolean;
  /** Callback when dialog is closed */
  onClose: () => void;
  /** Type of game plugin */
  pluginType: PluginLobbyType;
  /** Channel ID to list lobbies for */
  channelId: string;
  /** Callback when joining an existing game */
  onJoinGame: (gameId: string) => void;
  /** Callback when creating a new game */
  onCreateGame: () => void;
  /** Dialog title (e.g., "Bomberman") */
  title: string;
  /** Optional icon to display */
  icon?: React.ReactNode;
  /** Optional max players label */
  maxPlayersLabel?: string;
}

export function GameJoinDialog({
  open,
  onClose,
  pluginType,
  channelId,
  onJoinGame,
  onCreateGame,
  title,
  icon,
  maxPlayersLabel,
}: GameJoinDialogProps) {
  const [lobbies, setLobbies] = useState<PluginLobbyInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { send, addHandler, removeHandler } = useWebSocketStore();

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: open,
    restoreFocus: true,
  });

  // Handle lobby list response
  const handleLobbiesResponse = useCallback(
    (data: unknown) => {
      const response = data as {
        type: string;
        pluginType?: PluginLobbyType;
        lobbies?: PluginLobbyInfo[];
      };

      if (
        response.type === "plugin:lobbies" &&
        response.pluginType === pluginType
      ) {
        setLobbies(response.lobbies || []);
        setLoading(false);
      } else if (response.type === "game:error") {
        const errorResponse = response as { message?: string };
        setError(errorResponse.message || "Failed to load lobbies");
        setLoading(false);
      }
    },
    [pluginType],
  );

  // Fetch lobbies when dialog opens
  useEffect(() => {
    if (!open) return;

    setLoading(true);
    setError(null);

    // Add handler for lobby response
    addHandler("plugin:lobbies", handleLobbiesResponse);
    addHandler("game:error", handleLobbiesResponse);

    // Request lobby list
    send({
      type: "plugin:list_lobbies",
      pluginType,
      channelId,
    });

    return () => {
      removeHandler("plugin:lobbies", handleLobbiesResponse);
      removeHandler("game:error", handleLobbiesResponse);
    };
  }, [
    open,
    pluginType,
    channelId,
    send,
    addHandler,
    removeHandler,
    handleLobbiesResponse,
  ]);

  // Handle keyboard escape
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleJoin = (gameId: string) => {
    onJoinGame(gameId);
    onClose();
  };

  const handleCreate = () => {
    onCreateGame();
    onClose();
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        ref={focusTrapRef}
        className={styles.dialog}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-join-title"
      >
        <div className={styles.header}>
          {icon && <span className={styles.icon}>{icon}</span>}
          <h2 id="game-join-title" className={styles.title}>
            {title}
          </h2>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close"
          >
            <CloseIcon />
          </button>
        </div>

        {maxPlayersLabel && (
          <p className={styles.subtitle}>{maxPlayersLabel}</p>
        )}

        <div className={styles.content}>
          {loading ? (
            <div className={styles.loading}>
              <LoadingSpinner />
              <span>Finding open lobbies...</span>
            </div>
          ) : error ? (
            <div className={styles.error}>
              <span>{error}</span>
              <button
                type="button"
                className={styles.retryButton}
                onClick={() => {
                  setLoading(true);
                  setError(null);
                  send({
                    type: "plugin:list_lobbies",
                    pluginType,
                    channelId,
                  });
                }}
              >
                Retry
              </button>
            </div>
          ) : lobbies.length === 0 ? (
            <div className={styles.empty}>
              <GamepadIcon />
              <span className={styles.emptyText}>No open lobbies</span>
              <span className={styles.emptySubtext}>
                Create a new game to get started
              </span>
            </div>
          ) : (
            <ul className={styles.lobbyList}>
              {lobbies.map((lobby) => (
                <LobbyCard
                  key={lobby.id}
                  lobby={lobby}
                  onJoin={() => handleJoin(lobby.id)}
                />
              ))}
            </ul>
          )}
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.createButton}
            onClick={handleCreate}
          >
            Create New Game
          </button>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Lobby Card Component
// =============================================================================

interface LobbyCardProps {
  lobby: PluginLobbyInfo;
  onJoin: () => void;
}

function LobbyCard({ lobby, onJoin }: LobbyCardProps) {
  const isFull = lobby.playerCount >= lobby.maxPlayers;

  return (
    <li className={styles.lobbyCard}>
      <div className={styles.lobbyHost}>
        {lobby.hostAvatarUrl ? (
          <img
            src={lobby.hostAvatarUrl}
            alt={lobby.hostName}
            className={styles.hostAvatar}
          />
        ) : (
          <div className={styles.hostAvatarPlaceholder}>
            {lobby.hostName.charAt(0).toUpperCase()}
          </div>
        )}
        <div className={styles.hostInfo}>
          <span className={styles.hostName}>{lobby.hostName}</span>
          {lobby.mapName && (
            <span className={styles.mapName}>{lobby.mapName}</span>
          )}
        </div>
      </div>
      <div className={styles.lobbyMeta}>
        <span className={styles.playerCount}>
          {lobby.playerCount}/{lobby.maxPlayers}
        </span>
        <button
          type="button"
          className={styles.joinButton}
          onClick={onJoin}
          disabled={isFull}
        >
          {isFull ? "Full" : "Join"}
        </button>
      </div>
    </li>
  );
}

// =============================================================================
// Icon Components
// =============================================================================

function CloseIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function LoadingSpinner() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={styles.spinner}
    >
      <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
    </svg>
  );
}

function GamepadIcon() {
  return (
    <svg
      width="48"
      height="48"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={styles.emptyIcon}
    >
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 12h4" />
      <path d="M8 10v4" />
      <circle cx="17" cy="10" r="1" fill="currentColor" />
      <circle cx="15" cy="12" r="1" fill="currentColor" />
    </svg>
  );
}
