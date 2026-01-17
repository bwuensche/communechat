// PlayerList Component - Shows all players with scores and status

import React from 'react';
import type { SettlersPlayerState, SettlersResourceHand } from '@commune/types';

interface PlayerListProps {
  players: SettlersPlayerState[];
  currentPlayerId: string;
  localPlayerId: string;
  longestRoadPlayerId?: string;
  largestArmyPlayerId?: string;
  compact?: boolean;
}

export const PlayerList: React.FC<PlayerListProps> = ({
  players,
  currentPlayerId,
  localPlayerId,
  longestRoadPlayerId,
  largestArmyPlayerId,
  compact = false,
}) => {
  // Sort by VP descending, then by turn order
  const sortedPlayers = [...players].sort((a, b) => b.victoryPoints - a.victoryPoints);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--color-bg-elevated)',
        borderRadius: 'var(--radius-default)',
        border: '1px solid var(--color-border-subtle)',
      }}
    >
      {/* Header */}
      {!compact && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: 'var(--space-2)',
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
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
            }}
          >
            {players.length} / 6
          </span>
        </div>
      )}

      {/* Player list */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
        }}
      >
        {sortedPlayers.map((player, index) => {
          const isCurrentTurn = player.id === currentPlayerId;
          const isLocalPlayer = player.id === localPlayerId;
          const hasLongestRoad = player.id === longestRoadPlayerId;
          const hasLargestArmy = player.id === largestArmyPlayerId;
          const totalResources = Object.values(player.resources).reduce((sum, n) => sum + n, 0);

          return (
            <div
              key={player.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
                padding: 'var(--space-2)',
                background: isCurrentTurn ? 'var(--color-bg-surface)' : 'transparent',
                borderRadius: 'var(--radius-sm)',
                border: isCurrentTurn ? '1px solid var(--color-primary-500)' : '1px solid transparent',
                transition: 'all var(--duration-fast) var(--ease-smooth)',
              }}
            >
              {/* Rank indicator */}
              {!compact && (
                <span
                  style={{
                    width: '20px',
                    fontSize: 'var(--text-xs)',
                    color: 'var(--color-text-muted)',
                    fontFamily: 'var(--font-mono)',
                    textAlign: 'center',
                  }}
                >
                  #{index + 1}
                </span>
              )}

              {/* Color indicator */}
              <div
                style={{
                  width: compact ? '8px' : '12px',
                  height: compact ? '8px' : '12px',
                  borderRadius: '50%',
                  background: player.color,
                  border: '2px solid var(--color-bg-base)',
                  boxShadow: isCurrentTurn ? `0 0 8px ${player.color}` : 'none',
                }}
              />

              {/* Player name */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-1)',
                  }}
                >
                  <span
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: isLocalPlayer ? 'var(--font-semibold)' : 'var(--font-normal)',
                      color: 'var(--color-text-primary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {player.username}
                  </span>
                  {isLocalPlayer && (
                    <span
                      style={{
                        fontSize: 'var(--text-xs)',
                        color: 'var(--color-primary-500)',
                      }}
                    >
                      (You)
                    </span>
                  )}
                </div>

                {/* Badges */}
                {!compact && (hasLongestRoad || hasLargestArmy) && (
                  <div
                    style={{
                      display: 'flex',
                      gap: 'var(--space-1)',
                      marginTop: 'var(--space-0-5)',
                    }}
                  >
                    {hasLongestRoad && (
                      <span
                        style={{
                          fontSize: 'var(--text-xs)',
                          padding: 'var(--space-0-5) var(--space-1)',
                          background: 'var(--color-success-500)',
                          color: 'var(--color-neutral-100)',
                          borderRadius: 'var(--radius-sm)',
                        }}
                        title="Longest Road (2 VP)"
                      >
                        🛤️ Road
                      </span>
                    )}
                    {hasLargestArmy && (
                      <span
                        style={{
                          fontSize: 'var(--text-xs)',
                          padding: 'var(--space-0-5) var(--space-1)',
                          background: 'var(--color-error-500)',
                          color: 'var(--color-neutral-100)',
                          borderRadius: 'var(--radius-sm)',
                        }}
                        title="Largest Army (2 VP)"
                      >
                        ⚔️ Army
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Stats */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-3)',
                }}
              >
                {/* Resource count */}
                {!compact && (
                  <span
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--color-text-muted)',
                      fontFamily: 'var(--font-mono)',
                    }}
                    title="Total resources"
                  >
                    📦 {totalResources}
                  </span>
                )}

                {/* Tech card count */}
                {!compact && (
                  <span
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--color-text-muted)',
                      fontFamily: 'var(--font-mono)',
                    }}
                    title="Technology cards"
                  >
                    🃏 {player.techCards.length}
                  </span>
                )}

                {/* Victory points */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-1)',
                    padding: 'var(--space-0-5) var(--space-1)',
                    background: 'var(--color-primary-500)',
                    borderRadius: 'var(--radius-sm)',
                    minWidth: '36px',
                    justifyContent: 'center',
                  }}
                >
                  <span
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 'var(--font-bold)',
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--color-neutral-100)',
                    }}
                  >
                    {player.victoryPoints}
                  </span>
                  <span style={{ fontSize: 'var(--text-xs)' }}>VP</span>
                </div>
              </div>

              {/* Turn indicator */}
              {isCurrentTurn && (
                <div
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: 'var(--color-success-500)',
                    animation: 'pulse 1.5s ease-in-out infinite',
                  }}
                  title="Current turn"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Inline pulse animation */}
      <style>
        {`
          @keyframes pulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.5; transform: scale(1.2); }
          }
        `}
      </style>
    </div>
  );
};

/**
 * Mini player indicator for turn display
 */
interface CurrentPlayerIndicatorProps {
  player: SettlersPlayerState;
  isLocal: boolean;
}

export const CurrentPlayerIndicator: React.FC<CurrentPlayerIndicatorProps> = ({
  player,
  isLocal,
}) => {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-2) var(--space-3)',
        background: 'var(--color-bg-elevated)',
        borderRadius: 'var(--radius-default)',
        border: `2px solid ${player.color}`,
      }}
    >
      <div
        style={{
          width: '10px',
          height: '10px',
          borderRadius: '50%',
          background: player.color,
          boxShadow: `0 0 8px ${player.color}`,
        }}
      />
      <span
        style={{
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--font-semibold)',
          color: 'var(--color-text-primary)',
        }}
      >
        {isLocal ? 'Your Turn' : `${player.username}'s Turn`}
      </span>
    </div>
  );
};

export default PlayerList;
