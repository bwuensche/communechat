// Structure Components - Outpost and Dome for Settlers of Mars

import React from 'react';
import type { Outpost, Dome, SettlersPlayerColor } from '@commune/types';

interface OutpostProps {
  outpost: Outpost;
  x: number;
  y: number;
  color: SettlersPlayerColor;
  size?: number;
  isHighlighted?: boolean;
}

interface DomeProps {
  dome: Dome;
  x: number;
  y: number;
  color: SettlersPlayerColor;
  size?: number;
  isHighlighted?: boolean;
}

/**
 * Outpost (Settlement) - Small triangular structure
 * Worth 1 VP
 */
export const OutpostStructure: React.FC<OutpostProps> = ({
  outpost,
  x,
  y,
  color,
  size = 12,
  isHighlighted = false,
}) => {
  // Triangle pointing up (like a tent/habitat)
  const points = `
    ${x},${y - size}
    ${x - size * 0.8},${y + size * 0.6}
    ${x + size * 0.8},${y + size * 0.6}
  `;

  return (
    <g>
      {/* Glow effect when highlighted */}
      {isHighlighted && (
        <polygon
          points={points}
          fill="none"
          stroke={color}
          strokeWidth={4}
          opacity={0.5}
          style={{
            filter: 'blur(4px)',
          }}
        />
      )}

      {/* Main structure */}
      <polygon
        points={points}
        fill={color}
        stroke="var(--color-bg-base)"
        strokeWidth={2}
        style={{
          transition: 'transform var(--duration-fast) var(--ease-smooth)',
        }}
      />

      {/* Highlight dot */}
      <circle
        cx={x}
        cy={y - size * 0.2}
        r={size * 0.2}
        fill="var(--color-neutral-100)"
        opacity={0.8}
      />
    </g>
  );
};

/**
 * Dome (City) - Larger dome structure
 * Worth 2 VP, upgraded from Outpost
 */
export const DomeStructure: React.FC<DomeProps> = ({
  dome,
  x,
  y,
  color,
  size = 16,
  isHighlighted = false,
}) => {
  // Dome shape (half circle on rectangle base)
  const baseWidth = size * 1.6;
  const baseHeight = size * 0.4;

  return (
    <g>
      {/* Glow effect when highlighted */}
      {isHighlighted && (
        <ellipse
          cx={x}
          cy={y - size * 0.3}
          rx={size}
          ry={size * 0.8}
          fill="none"
          stroke={color}
          strokeWidth={4}
          opacity={0.5}
          style={{
            filter: 'blur(4px)',
          }}
        />
      )}

      {/* Base rectangle */}
      <rect
        x={x - baseWidth / 2}
        y={y - baseHeight / 2}
        width={baseWidth}
        height={baseHeight}
        fill={color}
        stroke="var(--color-bg-base)"
        strokeWidth={2}
      />

      {/* Dome top */}
      <ellipse
        cx={x}
        cy={y - baseHeight / 2}
        rx={size * 0.7}
        ry={size * 0.6}
        fill={color}
        stroke="var(--color-bg-base)"
        strokeWidth={2}
      />

      {/* Window/highlight */}
      <ellipse
        cx={x}
        cy={y - baseHeight / 2 - size * 0.1}
        rx={size * 0.25}
        ry={size * 0.2}
        fill="var(--color-neutral-100)"
        opacity={0.8}
      />

      {/* Second window (city indicator) */}
      <ellipse
        cx={x - size * 0.35}
        cy={y - baseHeight / 2 - size * 0.05}
        rx={size * 0.15}
        ry={size * 0.12}
        fill="var(--color-neutral-100)"
        opacity={0.6}
      />
      <ellipse
        cx={x + size * 0.35}
        cy={y - baseHeight / 2 - size * 0.05}
        rx={size * 0.15}
        ry={size * 0.12}
        fill="var(--color-neutral-100)"
        opacity={0.6}
      />
    </g>
  );
};

/**
 * Placement preview for building
 */
interface PlacementPreviewProps {
  type: 'outpost' | 'dome';
  x: number;
  y: number;
  color: SettlersPlayerColor;
  isValid: boolean;
  size?: number;
}

export const PlacementPreview: React.FC<PlacementPreviewProps> = ({
  type,
  x,
  y,
  color,
  isValid,
  size = type === 'dome' ? 16 : 12,
}) => {
  const opacity = isValid ? 0.6 : 0.3;
  const strokeColor = isValid ? 'var(--color-success-500)' : 'var(--color-error-500)';

  if (type === 'outpost') {
    const points = `
      ${x},${y - size}
      ${x - size * 0.8},${y + size * 0.6}
      ${x + size * 0.8},${y + size * 0.6}
    `;

    return (
      <polygon
        points={points}
        fill={color}
        stroke={strokeColor}
        strokeWidth={2}
        strokeDasharray="4 2"
        opacity={opacity}
        style={{
          animation: 'pulse 1.5s ease-in-out infinite',
        }}
      />
    );
  }

  // Dome preview
  const baseWidth = size * 1.6;
  const baseHeight = size * 0.4;

  return (
    <g opacity={opacity} style={{ animation: 'pulse 1.5s ease-in-out infinite' }}>
      <rect
        x={x - baseWidth / 2}
        y={y - baseHeight / 2}
        width={baseWidth}
        height={baseHeight}
        fill={color}
        stroke={strokeColor}
        strokeWidth={2}
        strokeDasharray="4 2"
      />
      <ellipse
        cx={x}
        cy={y - baseHeight / 2}
        rx={size * 0.7}
        ry={size * 0.6}
        fill={color}
        stroke={strokeColor}
        strokeWidth={2}
        strokeDasharray="4 2"
      />
    </g>
  );
};

export default { OutpostStructure, DomeStructure, PlacementPreview };
