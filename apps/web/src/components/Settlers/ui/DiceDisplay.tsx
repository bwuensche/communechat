// DiceDisplay Component - Shows dice roll results

import React, { useState, useEffect } from 'react';

interface DiceDisplayProps {
  dice1: number | null;
  dice2: number | null;
  isRolling?: boolean;
  onRoll?: () => void;
  canRoll?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CONFIG = {
  sm: { die: 32, dot: 4, gap: 'var(--space-2)' },
  md: { die: 48, dot: 6, gap: 'var(--space-3)' },
  lg: { die: 64, dot: 8, gap: 'var(--space-4)' },
};

// Dot positions for each face (relative to center, normalized to -1 to 1)
const DOT_PATTERNS: Record<number, Array<{ x: number; y: number }>> = {
  1: [{ x: 0, y: 0 }],
  2: [
    { x: -0.5, y: -0.5 },
    { x: 0.5, y: 0.5 },
  ],
  3: [
    { x: -0.5, y: -0.5 },
    { x: 0, y: 0 },
    { x: 0.5, y: 0.5 },
  ],
  4: [
    { x: -0.5, y: -0.5 },
    { x: 0.5, y: -0.5 },
    { x: -0.5, y: 0.5 },
    { x: 0.5, y: 0.5 },
  ],
  5: [
    { x: -0.5, y: -0.5 },
    { x: 0.5, y: -0.5 },
    { x: 0, y: 0 },
    { x: -0.5, y: 0.5 },
    { x: 0.5, y: 0.5 },
  ],
  6: [
    { x: -0.5, y: -0.5 },
    { x: 0.5, y: -0.5 },
    { x: -0.5, y: 0 },
    { x: 0.5, y: 0 },
    { x: -0.5, y: 0.5 },
    { x: 0.5, y: 0.5 },
  ],
};

interface DieProps {
  value: number | null;
  size: number;
  dotSize: number;
  isRolling?: boolean;
}

const Die: React.FC<DieProps> = ({ value, size, dotSize, isRolling }) => {
  const [displayValue, setDisplayValue] = useState(value || 1);

  useEffect(() => {
    if (isRolling) {
      const interval = setInterval(() => {
        setDisplayValue(Math.floor(Math.random() * 6) + 1);
      }, 80);
      return () => clearInterval(interval);
    } else if (value) {
      setDisplayValue(value);
    }
  }, [isRolling, value]);

  const dots = DOT_PATTERNS[displayValue] || [];
  const innerSize = size - 8; // Padding for dots

  return (
    <div
      style={{
        width: size,
        height: size,
        background: 'var(--color-neutral-100)',
        borderRadius: 'var(--radius-default)',
        boxShadow: 'var(--shadow-md)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        animation: isRolling ? 'shake 0.1s infinite' : undefined,
      }}
    >
      {dots.map((dot, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            width: dotSize,
            height: dotSize,
            borderRadius: '50%',
            background: 'var(--color-neutral-900)',
            left: `calc(50% + ${dot.x * innerSize * 0.35}px - ${dotSize / 2}px)`,
            top: `calc(50% + ${dot.y * innerSize * 0.35}px - ${dotSize / 2}px)`,
          }}
        />
      ))}

      {/* Inline shake animation */}
      <style>
        {`
          @keyframes shake {
            0%, 100% { transform: rotate(0deg); }
            25% { transform: rotate(-5deg); }
            75% { transform: rotate(5deg); }
          }
        `}
      </style>
    </div>
  );
};

export const DiceDisplay: React.FC<DiceDisplayProps> = ({
  dice1,
  dice2,
  isRolling = false,
  onRoll,
  canRoll = false,
  size = 'md',
}) => {
  const config = SIZE_CONFIG[size];
  const total = dice1 && dice2 ? dice1 + dice2 : null;
  const isSeven = total === 7;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'var(--space-2)',
      }}
    >
      {/* Dice */}
      <div
        style={{
          display: 'flex',
          gap: config.gap,
          alignItems: 'center',
        }}
      >
        <Die value={dice1} size={config.die} dotSize={config.dot} isRolling={isRolling} />
        <Die value={dice2} size={config.die} dotSize={config.dot} isRolling={isRolling} />
      </div>

      {/* Total */}
      {total && !isRolling && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            padding: 'var(--space-1) var(--space-2)',
            background: isSeven ? 'var(--color-warning-500)' : 'var(--color-bg-elevated)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--color-border-subtle)',
          }}
        >
          <span
            style={{
              fontSize: size === 'lg' ? 'var(--text-xl)' : 'var(--text-lg)',
              fontWeight: 'var(--font-bold)',
              fontFamily: 'var(--font-mono)',
              color: isSeven ? 'var(--color-neutral-900)' : 'var(--color-text-primary)',
            }}
          >
            {total}
          </span>
          {isSeven && (
            <span style={{ fontSize: 'var(--text-base)' }}>🌪️</span>
          )}
        </div>
      )}

      {/* Roll button */}
      {canRoll && onRoll && (
        <button
          onClick={onRoll}
          disabled={isRolling}
          style={{
            padding: 'var(--space-2) var(--space-4)',
            background: 'var(--color-primary-500)',
            color: 'var(--color-neutral-100)',
            border: 'none',
            borderRadius: 'var(--radius-default)',
            fontFamily: 'var(--font-display)',
            fontWeight: 'var(--font-semibold)',
            fontSize: 'var(--text-sm)',
            cursor: isRolling ? 'not-allowed' : 'pointer',
            opacity: isRolling ? 0.6 : 1,
            transition: 'all var(--duration-fast) var(--ease-smooth)',
          }}
        >
          {isRolling ? 'Rolling...' : 'Roll Dice'}
        </button>
      )}
    </div>
  );
};

/**
 * Compact dice result for history or logs
 */
interface DiceResultProps {
  dice1: number;
  dice2: number;
  playerName?: string;
}

export const DiceResult: React.FC<DiceResultProps> = ({ dice1, dice2, playerName }) => {
  const total = dice1 + dice2;
  const isSeven = total === 7;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-1)',
        padding: 'var(--space-0-5) var(--space-1)',
        background: isSeven ? 'rgba(234, 179, 8, 0.2)' : 'var(--color-bg-surface)',
        borderRadius: 'var(--radius-sm)',
        fontSize: 'var(--text-sm)',
      }}
    >
      {playerName && (
        <span style={{ color: 'var(--color-text-secondary)' }}>{playerName}:</span>
      )}
      <span style={{ fontFamily: 'var(--font-mono)' }}>
        [{dice1}+{dice2}]
      </span>
      <span
        style={{
          fontWeight: 'var(--font-bold)',
          color: isSeven ? 'var(--color-warning-500)' : 'var(--color-text-primary)',
        }}
      >
        = {total}
      </span>
      {isSeven && <span>🌪️</span>}
    </span>
  );
};

export default DiceDisplay;
