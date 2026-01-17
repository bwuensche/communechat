// Tube Component - Road/connection for Settlers of Mars

import React from 'react';
import type { Tube, SettlersPlayerColor } from '@commune/types';

interface TubeProps {
  tube: Tube;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: SettlersPlayerColor;
  width?: number;
  isHighlighted?: boolean;
}

/**
 * Tube (Road) - Connects vertices
 */
export const TubeStructure: React.FC<TubeProps> = ({
  tube,
  x1,
  y1,
  x2,
  y2,
  color,
  width = 6,
  isHighlighted = false,
}) => {
  return (
    <g>
      {/* Glow effect when highlighted */}
      {isHighlighted && (
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={color}
          strokeWidth={width + 6}
          strokeLinecap="round"
          opacity={0.4}
          style={{
            filter: 'blur(4px)',
          }}
        />
      )}

      {/* Outer border */}
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="var(--color-bg-base)"
        strokeWidth={width + 4}
        strokeLinecap="round"
      />

      {/* Main tube */}
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        style={{
          transition: 'stroke-width var(--duration-fast) var(--ease-smooth)',
        }}
      />

      {/* Highlight stripe (gives a 3D tube effect) */}
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="var(--color-neutral-100)"
        strokeWidth={width * 0.3}
        strokeLinecap="round"
        opacity={0.4}
        style={{
          transform: 'translate(-1px, -1px)',
        }}
      />
    </g>
  );
};

/**
 * Tube placement preview
 */
interface TubePlacementPreviewProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: SettlersPlayerColor;
  isValid: boolean;
  width?: number;
}

export const TubePlacementPreview: React.FC<TubePlacementPreviewProps> = ({
  x1,
  y1,
  x2,
  y2,
  color,
  isValid,
  width = 6,
}) => {
  const strokeColor = isValid ? 'var(--color-success-500)' : 'var(--color-error-500)';
  const opacity = isValid ? 0.6 : 0.3;

  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeDasharray="8 4"
      opacity={opacity}
      style={{
        animation: 'pulse 1.5s ease-in-out infinite',
      }}
    />
  );
};

export default { TubeStructure, TubePlacementPreview };
