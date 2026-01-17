// SettlersLobby Component - Pre-game lobby for Settlers of Mars

import React from 'react';
import type { SettlersPlayerColor } from '@commune/types';
import { SETTLERS_CONSTANTS } from '@commune/types';

interface LobbyPlayer {
  id: string;
  name: string;
  color: SettlersPlayerColor;
  isReady: boolean;
  isHost: boolean;
}

interface SettlersLobbyProps {
  sessionId: string;
  players: LobbyPlayer[];
  localPlayerId: string;
  isHost: boolean;
  onReady: () => void;
  onStart: () => void;
  onLeave: () => void;
  isReady: boolean;
}

const AVAILABLE_COLORS: Array<{ color: SettlersPlayerColor; label: string }> = [
  { color: '#EF4444', label: 'Mars Red' },
  { color: '#3B82F6', label: 'Terraform Blue' },
  { color: '#22C55E', label: 'Colony Green' },
  { color: '#F59E0B', label: 'Solar Yellow' },
  { color: '#8B5CF6', label: 'Nebula Purple' },
  { color: '#EC4899', label: 'Aurora Pink' },
];

export const SettlersLobby: React.FC<SettlersLobbyProps> = ({
  sessionId,
  players,
  localPlayerId,
  isHost,
  onReady,
  onStart,
  onLeave,
  isReady,
}) => {
  const minPlayers = SETTLERS_CONSTANTS.MIN_PLAYERS;
  const maxPlayers = SETTLERS_CONSTANTS.MAX_PLAYERS;
  const allReady = players.length >= minPlayers && players.every((p) => p.isReady);
  const canStart = isHost && allReady;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-6)',
        padding: 'var(--space-6)',
        maxWidth: '500px',
        margin: '0 auto',
      }}
    >
      {/* Header */}
      <div
        style={{
          textAlign: 'center',
        }}
      >
        <h2
          style={{
            fontSize: 'var(--text-2xl)',
            fontWeight: 'var(--font-bold)',
            fontFamily: 'var(--font-display)',
            color: 'var(--color-text-primary)',
            marginBottom: 'var(--space-2)',
          }}
        >
          🔴 Settlers of Mars
        </h2>
        <p
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--color-text-muted)',
          }}
        >
          Colonize the Red Planet
        </p>
      </div>

      {/* Session info */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: 'var(--space-4)',
        }}
      >
        <div
          style={{
            padding: 'var(--space-2) var(--space-3)',
            background: 'var(--color-bg-surface)',
            borderRadius: 'var(--radius-default)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
              display: 'block',
              marginBottom: 'var(--space-0-5)',
            }}
          >
            Session ID
          </span>
          <span
            style={{
              fontSize: 'var(--text-sm)',
              fontFamily: 'var(--font-mono)',
              color: 'var(--color-primary-500)',
            }}
          >
            {sessionId.slice(0, 8)}...
          </span>
        </div>

        <div
          style={{
            padding: 'var(--space-2) var(--space-3)',
            background: 'var(--color-bg-surface)',
            borderRadius: 'var(--radius-default)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
              display: 'block',
              marginBottom: 'var(--space-0-5)',
            }}
          >
            Players
          </span>
          <span
            style={{
              fontSize: 'var(--text-sm)',
              fontFamily: 'var(--font-mono)',
              color: 'var(--color-text-primary)',
            }}
          >
            {players.length} / {maxPlayers}
          </span>
        </div>
      </div>

      {/* Player list */}
      <div
        style={{
          background: 'var(--color-bg-elevated)',
          borderRadius: 'var(--radius-default)',
          border: '1px solid var(--color-border-subtle)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: 'var(--space-3)',
            borderBottom: '1px solid var(--color-border-subtle)',
          }}
        >
          <span
            style={{
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--font-semibold)',
              color: 'var(--color-text-secondary)',
              fontFamily: 'var(--font-display)',
            }}
          >
            Players
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {players.map((player) => (
            <div
              key={player.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                padding: 'var(--space-3)',
                borderBottom: '1px solid var(--color-border-subtle)',
              }}
            >
              {/* Color indicator */}
              <div
                style={{
                  width: '12px',
                  height: '12px',
                  borderRadius: '50%',
                  background: player.color,
                  border: '2px solid var(--color-bg-base)',
                }}
              />

              {/* Name */}
              <div style={{ flex: 1 }}>
                <span
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--color-text-primary)',
                  }}
                >
                  {player.name}
                </span>
                {player.id === localPlayerId && (
                  <span
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--color-primary-500)',
                      marginLeft: 'var(--space-1)',
                    }}
                  >
                    (You)
                  </span>
                )}
                {player.isHost && (
                  <span
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--color-warning-500)',
                      marginLeft: 'var(--space-1)',
                    }}
                  >
                    👑 Host
                  </span>
                )}
              </div>

              {/* Ready status */}
              <span
                style={{
                  fontSize: 'var(--text-xs)',
                  padding: 'var(--space-0-5) var(--space-2)',
                  borderRadius: 'var(--radius-sm)',
                  background: player.isReady
                    ? 'var(--color-success-500)'
                    : 'var(--color-bg-surface)',
                  color: player.isReady
                    ? 'var(--color-neutral-100)'
                    : 'var(--color-text-muted)',
                }}
              >
                {player.isReady ? 'Ready' : 'Not Ready'}
              </span>
            </div>
          ))}

          {/* Empty slots */}
          {Array.from({ length: maxPlayers - players.length }).map((_, i) => (
            <div
              key={`empty-${i}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                padding: 'var(--space-3)',
                borderBottom: '1px solid var(--color-border-subtle)',
                opacity: 0.4,
              }}
            >
              <div
                style={{
                  width: '12px',
                  height: '12px',
                  borderRadius: '50%',
                  background: 'var(--color-bg-tertiary)',
                  border: '2px dashed var(--color-border-default)',
                }}
              />
              <span
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--color-text-muted)',
                  fontStyle: 'italic',
                }}
              >
                Waiting for player...
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Game info */}
      <div
        style={{
          padding: 'var(--space-3)',
          background: 'var(--color-bg-surface)',
          borderRadius: 'var(--radius-default)',
          border: '1px solid var(--color-border-subtle)',
        }}
      >
        <h4
          style={{
            fontSize: 'var(--text-sm)',
            fontWeight: 'var(--font-semibold)',
            color: 'var(--color-text-secondary)',
            marginBottom: 'var(--space-2)',
          }}
        >
          Game Rules
        </h4>
        <ul
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
            paddingLeft: 'var(--space-4)',
            margin: 0,
          }}
        >
          <li>Collect resources by rolling dice</li>
          <li>Build outposts, domes, and tubes</li>
          <li>Trade with other players</li>
          <li>Contribute to terraforming for bonus VP</li>
          <li>First to {players.length > 4 ? SETTLERS_CONSTANTS.VICTORY_POINTS_5_6 : SETTLERS_CONSTANTS.VICTORY_POINTS_3_4} VP wins!</li>
        </ul>
      </div>

      {/* Actions */}
      <div
        style={{
          display: 'flex',
          gap: 'var(--space-3)',
          justifyContent: 'center',
        }}
      >
        <button
          onClick={onLeave}
          style={{
            padding: 'var(--space-2) var(--space-4)',
            background: 'var(--color-bg-surface)',
            color: 'var(--color-text-secondary)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--radius-default)',
            fontFamily: 'var(--font-body)',
            fontWeight: 'var(--font-medium)',
            fontSize: 'var(--text-sm)',
            cursor: 'pointer',
            transition: 'all var(--duration-fast) var(--ease-smooth)',
          }}
        >
          Leave
        </button>

        <button
          onClick={onReady}
          style={{
            padding: 'var(--space-2) var(--space-4)',
            background: isReady ? 'var(--color-bg-surface)' : 'var(--color-primary-500)',
            color: isReady ? 'var(--color-text-secondary)' : 'var(--color-neutral-100)',
            border: isReady ? '1px solid var(--color-border-subtle)' : 'none',
            borderRadius: 'var(--radius-default)',
            fontFamily: 'var(--font-body)',
            fontWeight: 'var(--font-semibold)',
            fontSize: 'var(--text-sm)',
            cursor: 'pointer',
            transition: 'all var(--duration-fast) var(--ease-smooth)',
          }}
        >
          {isReady ? 'Not Ready' : 'Ready'}
        </button>

        {isHost && (
          <button
            onClick={onStart}
            disabled={!canStart}
            style={{
              padding: 'var(--space-2) var(--space-4)',
              background: canStart ? 'var(--color-success-500)' : 'var(--color-bg-tertiary)',
              color: canStart ? 'var(--color-neutral-100)' : 'var(--color-text-muted)',
              border: 'none',
              borderRadius: 'var(--radius-default)',
              fontFamily: 'var(--font-body)',
              fontWeight: 'var(--font-semibold)',
              fontSize: 'var(--text-sm)',
              cursor: canStart ? 'pointer' : 'not-allowed',
              opacity: canStart ? 1 : 0.5,
              transition: 'all var(--duration-fast) var(--ease-smooth)',
            }}
          >
            Start Game
          </button>
        )}
      </div>

      {/* Start requirements */}
      {isHost && !canStart && (
        <p
          style={{
            textAlign: 'center',
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
          }}
        >
          {players.length < minPlayers
            ? `Need at least ${minPlayers} players to start`
            : 'All players must be ready'}
        </p>
      )}
    </div>
  );
};

export default SettlersLobby;
