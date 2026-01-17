// HexTile Component - Single hex tile for Settlers of Mars board

import React from 'react';
import type { SettlersHexTile } from '@commune/types';
import { TERRAIN_CONFIG } from '@commune/types';

interface HexTileProps {
  tile: SettlersHexTile;
  size: number;
  x: number;
  y: number;
  onClick?: () => void;
  isHighlighted?: boolean;
}

// Mars-themed terrain colors
const TERRAIN_COLORS: Record<string, string> = {
  ice_caps: '#89CFF0',        // Light blue ice
  solar_fields: '#FFD700',    // Golden solar
  mineral_deposits: '#808080', // Gray minerals
  oxygen_farms: '#90EE90',    // Light green
  methane_vents: '#4A4A4A',   // Dark gray
  barren_crater: '#CD853F',   // Sandy brown
};

// Number probability dots (2-12, excluding 7)
const NUMBER_DOTS: Record<number, number> = {
  2: 1, 3: 2, 4: 3, 5: 4, 6: 5,
  8: 5, 9: 4, 10: 3, 11: 2, 12: 1,
};

export const HexTile: React.FC<HexTileProps> = ({
  tile,
  size,
  x,
  y,
  onClick,
  isHighlighted = false,
}) => {
  const config = TERRAIN_CONFIG[tile.terrain];
  const fillColor = TERRAIN_COLORS[tile.terrain] || config.color;

  // Generate hex points for pointy-top orientation
  const hexPoints = React.useMemo(() => {
    const points: string[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 6;
      const px = x + size * Math.cos(angle);
      const py = y + size * Math.sin(angle);
      points.push(`${px},${py}`);
    }
    return points.join(' ');
  }, [x, y, size]);

  // Number chip styling
  const isHighProbability = tile.diceNumber === 6 || tile.diceNumber === 8;
  const numberColor = isHighProbability
    ? 'var(--color-error-500)'
    : 'var(--color-text-primary)';

  return (
    <g
      onClick={onClick}
      style={{ cursor: onClick ? 'pointer' : 'default' }}
    >
      {/* Hex background */}
      <polygon
        points={hexPoints}
        fill={fillColor}
        stroke={isHighlighted ? 'var(--color-primary-400)' : 'var(--color-border-subtle)'}
        strokeWidth={isHighlighted ? 3 : 1}
        style={{
          transition: 'stroke var(--duration-fast) var(--ease-smooth)',
        }}
      />

      {/* Terrain label */}
      <text
        x={x}
        y={y - size * 0.35}
        textAnchor="middle"
        fontSize={size * 0.2}
        fill="var(--color-text-secondary)"
        fontFamily="var(--font-body)"
        opacity={0.7}
      >
        {config.label}
      </text>

      {/* Number chip (if not desert) */}
      {tile.diceNumber && (
        <g>
          {/* Chip background */}
          <circle
            cx={x}
            cy={y}
            r={size * 0.3}
            fill="var(--color-bg-elevated)"
            stroke="var(--color-border-default)"
            strokeWidth={1}
          />

          {/* Number */}
          <text
            x={x}
            y={y + size * 0.08}
            textAnchor="middle"
            fontSize={size * 0.28}
            fontWeight={isHighProbability ? 'var(--font-bold)' : 'var(--font-medium)'}
            fill={numberColor}
            fontFamily="var(--font-display)"
          >
            {tile.diceNumber}
          </text>

          {/* Probability dots */}
          <g>
            {Array.from({ length: NUMBER_DOTS[tile.diceNumber] || 0 }).map((_, i, arr) => {
              const dotSpacing = size * 0.08;
              const startX = x - ((arr.length - 1) * dotSpacing) / 2;
              return (
                <circle
                  key={i}
                  cx={startX + i * dotSpacing}
                  cy={y + size * 0.2}
                  r={size * 0.025}
                  fill={numberColor}
                />
              );
            })}
          </g>
        </g>
      )}

      {/* Desert indicator */}
      {tile.terrain === 'barren_crater' && (
        <text
          x={x}
          y={y + size * 0.1}
          textAnchor="middle"
          fontSize={size * 0.35}
        >
          🏜️
        </text>
      )}
    </g>
  );
};

export default HexTile;
