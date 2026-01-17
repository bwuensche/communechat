// VictoryModal Component - Game end celebration

import React from 'react';
import type { SettlersPlayerState } from '@commune/types';

interface VictoryModalProps {
  winner: SettlersPlayerState;
  players: SettlersPlayerState[];
  localPlayerId: string;
  onClose: () => void;
  onPlayAgain?: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  winner,
  players,
  localPlayerId,
  onClose,
  onPlayAgain,
}) => {
  const isLocalWinner = winner.id === localPlayerId;
  const sortedPlayers = [...players].sort((a, b) => b.victoryPoints - a.victoryPoints);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.8)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2000,
        animation: 'fadeIn 0.3s ease-out',
      }}
    >
      <div
        style={{
          background: 'var(--color-bg-base)',
          borderRadius: 'var(--radius-lg)',
          padding: 'var(--space-8)',
          maxWidth: '450px',
          width: '90%',
          textAlign: 'center',
          border: `3px solid ${winner.color}`,
          boxShadow: `0 0 60px ${winner.color}40`,
          animation: 'scaleIn 0.4s ease-out',
        }}
      >
        {/* Trophy */}
        <div
          style={{
            fontSize: '4rem',
            marginBottom: 'var(--space-4)',
            animation: 'bounce 1s ease-in-out infinite',
          }}
        >
          🏆
        </div>

        {/* Winner announcement */}
        <h2
          style={{
            fontSize: 'var(--text-2xl)',
            fontWeight: 'var(--font-bold)',
            fontFamily: 'var(--font-display)',
            color: 'var(--color-text-primary)',
            marginBottom: 'var(--space-2)',
          }}
        >
          {isLocalWinner ? 'Victory!' : `${winner.username} Wins!`}
        </h2>

        <p
          style={{
            fontSize: 'var(--text-base)',
            color: 'var(--color-text-secondary)',
            marginBottom: 'var(--space-6)',
          }}
        >
          {isLocalWinner
            ? 'You have successfully colonized Mars!'
            : 'The red planet has been claimed.'}
        </p>

        {/* Winner stats */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: 'var(--space-6)',
            marginBottom: 'var(--space-6)',
            padding: 'var(--space-4)',
            background: 'var(--color-bg-elevated)',
            borderRadius: 'var(--radius-default)',
          }}
        >
          <div>
            <div
              style={{
                fontSize: 'var(--text-3xl)',
                fontWeight: 'var(--font-bold)',
                fontFamily: 'var(--font-mono)',
                color: winner.color,
              }}
            >
              {winner.victoryPoints}
            </div>
            <div
              style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-muted)',
              }}
            >
              Victory Points
            </div>
          </div>

          <div
            style={{
              width: '1px',
              background: 'var(--color-border-subtle)',
            }}
          />

          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 'var(--space-2)',
              }}
            >
              <div
                style={{
                  width: '16px',
                  height: '16px',
                  borderRadius: '50%',
                  background: winner.color,
                }}
              />
              <span
                style={{
                  fontSize: 'var(--text-lg)',
                  fontWeight: 'var(--font-semibold)',
                  color: 'var(--color-text-primary)',
                }}
              >
                {winner.username}
              </span>
            </div>
            <div
              style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-muted)',
              }}
            >
              Winner
            </div>
          </div>
        </div>

        {/* Leaderboard */}
        <div
          style={{
            marginBottom: 'var(--space-6)',
          }}
        >
          <h3
            style={{
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--font-semibold)',
              color: 'var(--color-text-secondary)',
              marginBottom: 'var(--space-2)',
            }}
          >
            Final Standings
          </h3>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-1)',
            }}
          >
            {sortedPlayers.map((player, index) => (
              <div
                key={player.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-2)',
                  padding: 'var(--space-2)',
                  background: index === 0 ? `${player.color}20` : 'var(--color-bg-surface)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <span
                  style={{
                    width: '24px',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--font-bold)',
                    color: index === 0 ? 'var(--color-warning-500)' : 'var(--color-text-muted)',
                  }}
                >
                  {index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`}
                </span>

                <div
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: player.color,
                  }}
                />

                <span
                  style={{
                    flex: 1,
                    fontSize: 'var(--text-sm)',
                    color: 'var(--color-text-primary)',
                    textAlign: 'left',
                  }}
                >
                  {player.username}
                  {player.id === localPlayerId && (
                    <span style={{ color: 'var(--color-primary-500)', marginLeft: 'var(--space-1)' }}>
                      (You)
                    </span>
                  )}
                </span>

                <span
                  style={{
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--font-bold)',
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--color-text-primary)',
                  }}
                >
                  {player.victoryPoints} VP
                </span>
              </div>
            ))}
          </div>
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
            onClick={onClose}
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
            }}
          >
            Close
          </button>

          {onPlayAgain && (
            <button
              onClick={onPlayAgain}
              style={{
                padding: 'var(--space-2) var(--space-4)',
                background: 'var(--color-primary-500)',
                color: 'var(--color-neutral-100)',
                border: 'none',
                borderRadius: 'var(--radius-default)',
                fontFamily: 'var(--font-display)',
                fontWeight: 'var(--font-semibold)',
                fontSize: 'var(--text-sm)',
                cursor: 'pointer',
              }}
            >
              Play Again
            </button>
          )}
        </div>
      </div>

      <style>
        {`
          @keyframes fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          @keyframes scaleIn {
            from { opacity: 0; transform: scale(0.9); }
            to { opacity: 1; transform: scale(1); }
          }
          @keyframes bounce {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-10px); }
          }
        `}
      </style>
    </div>
  );
};

export default VictoryModal;
