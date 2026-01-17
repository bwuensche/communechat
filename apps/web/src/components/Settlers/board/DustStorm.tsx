// DustStorm Component - Robber equivalent for Settlers of Mars

import React from 'react';

interface DustStormProps {
  x: number;
  y: number;
  size: number;
  isMovable?: boolean;
  onClick?: () => void;
}

/**
 * DustStorm (Robber) - Blocks hex production
 */
export const DustStorm: React.FC<DustStormProps> = ({
  x,
  y,
  size,
  isMovable = false,
  onClick,
}) => {
  // Generate swirling dust particles
  const particles = React.useMemo(() => {
    const result: Array<{ cx: number; cy: number; r: number; delay: number }> = [];
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * 2 * i) / 8;
      const distance = size * 0.3;
      result.push({
        cx: x + Math.cos(angle) * distance,
        cy: y + Math.sin(angle) * distance,
        r: size * 0.08 + Math.random() * size * 0.06,
        delay: i * 0.1,
      });
    }
    return result;
  }, [x, y, size]);

  return (
    <g
      onClick={onClick}
      style={{
        cursor: isMovable ? 'pointer' : 'default',
      }}
    >
      {/* Dust cloud gradient */}
      <defs>
        <radialGradient id="dustGradient" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#8B4513" stopOpacity="0.8" />
          <stop offset="50%" stopColor="#CD853F" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#DEB887" stopOpacity="0" />
        </radialGradient>

        {/* Animated filter for swirling effect */}
        <filter id="dustBlur">
          <feGaussianBlur stdDeviation="2" />
        </filter>
      </defs>

      {/* Background dust cloud */}
      <ellipse
        cx={x}
        cy={y}
        rx={size * 0.6}
        ry={size * 0.5}
        fill="url(#dustGradient)"
        style={{
          animation: 'pulse 3s ease-in-out infinite',
        }}
      />

      {/* Swirling particles */}
      {particles.map((particle, i) => (
        <circle
          key={i}
          cx={particle.cx}
          cy={particle.cy}
          r={particle.r}
          fill="#8B4513"
          opacity={0.6}
          filter="url(#dustBlur)"
          style={{
            animation: `dustSwirl 4s ease-in-out infinite`,
            animationDelay: `${particle.delay}s`,
            transformOrigin: `${x}px ${y}px`,
          }}
        />
      ))}

      {/* Central storm eye */}
      <circle
        cx={x}
        cy={y}
        r={size * 0.15}
        fill="#654321"
        stroke="#8B4513"
        strokeWidth={2}
      />

      {/* Storm icon */}
      <text
        x={x}
        y={y + size * 0.06}
        textAnchor="middle"
        fontSize={size * 0.25}
      >
        🌪️
      </text>

      {/* Movable indicator ring */}
      {isMovable && (
        <circle
          cx={x}
          cy={y}
          r={size * 0.55}
          fill="none"
          stroke="var(--color-warning-500)"
          strokeWidth={2}
          strokeDasharray="6 3"
          style={{
            animation: 'spin 8s linear infinite',
            transformOrigin: `${x}px ${y}px`,
          }}
        />
      )}

      {/* Inline styles for dust animation */}
      <style>
        {`
          @keyframes dustSwirl {
            0% {
              transform: rotate(0deg) translateX(0);
              opacity: 0.6;
            }
            25% {
              transform: rotate(90deg) translateX(5px);
              opacity: 0.4;
            }
            50% {
              transform: rotate(180deg) translateX(0);
              opacity: 0.6;
            }
            75% {
              transform: rotate(270deg) translateX(5px);
              opacity: 0.4;
            }
            100% {
              transform: rotate(360deg) translateX(0);
              opacity: 0.6;
            }
          }
        `}
      </style>
    </g>
  );
};

/**
 * DustStorm target highlight - shows where storm can be moved
 */
interface DustStormTargetProps {
  x: number;
  y: number;
  size: number;
  onClick: () => void;
}

export const DustStormTarget: React.FC<DustStormTargetProps> = ({
  x,
  y,
  size,
  onClick,
}) => {
  return (
    <g
      onClick={onClick}
      style={{ cursor: 'pointer' }}
    >
      {/* Target highlight */}
      <circle
        cx={x}
        cy={y}
        r={size * 0.4}
        fill="var(--color-warning-500)"
        opacity={0.2}
        style={{
          animation: 'pulse 1.5s ease-in-out infinite',
        }}
      />

      {/* Target ring */}
      <circle
        cx={x}
        cy={y}
        r={size * 0.4}
        fill="none"
        stroke="var(--color-warning-500)"
        strokeWidth={2}
        strokeDasharray="4 2"
        style={{
          animation: 'spin 4s linear infinite reverse',
          transformOrigin: `${x}px ${y}px`,
        }}
      />

      {/* Inner target */}
      <circle
        cx={x}
        cy={y}
        r={size * 0.15}
        fill="none"
        stroke="var(--color-warning-500)"
        strokeWidth={2}
      />
    </g>
  );
};

export default { DustStorm, DustStormTarget };
