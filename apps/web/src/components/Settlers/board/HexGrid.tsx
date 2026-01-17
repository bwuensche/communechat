// HexGrid Component - Main SVG renderer for Settlers of Mars board

import React, { useMemo, useCallback } from 'react';
import type {
  SettlersBoardState,
  SettlersPlayerState,
  SettlersGameState,
  HexCoord,
  VertexCoord,
  EdgeCoord,
  VertexDirection,
  EdgeDirection,
} from '@commune/types';
import { HexTile } from './HexTile';
import { OutpostStructure, DomeStructure, PlacementPreview } from './Structure';
import { TubeStructure, TubePlacementPreview } from './Tube';
import { DustStorm, DustStormTarget } from './DustStorm';

// =============================================================================
// Constants
// =============================================================================

const HEX_SIZE = 55; // Radius of hex (center to vertex)

// =============================================================================
// Coordinate Conversion Utilities
// =============================================================================

function hexToPixel(hex: HexCoord): { x: number; y: number } {
  const x = HEX_SIZE * (Math.sqrt(3) * hex.q + (Math.sqrt(3) / 2) * hex.r);
  const y = HEX_SIZE * ((3 / 2) * hex.r);
  return { x, y };
}

function vertexToPixel(vertex: VertexCoord): { x: number; y: number } {
  const hexPos = hexToPixel(vertex.hex);
  const angles: Record<VertexDirection, number> = {
    N: -Math.PI / 2,
    NE: -Math.PI / 6,
    SE: Math.PI / 6,
    S: Math.PI / 2,
    SW: (5 * Math.PI) / 6,
    NW: (-5 * Math.PI) / 6,
  };
  const angle = angles[vertex.direction];
  return {
    x: hexPos.x + HEX_SIZE * Math.cos(angle),
    y: hexPos.y + HEX_SIZE * Math.sin(angle),
  };
}

function edgeToPixels(edge: EdgeCoord): { x1: number; y1: number; x2: number; y2: number } {
  const vertexPairs: Record<EdgeDirection, [VertexDirection, VertexDirection]> = {
    NE: ['N', 'NE'],
    E: ['NE', 'SE'],
    SE: ['SE', 'S'],
    SW: ['S', 'SW'],
    W: ['SW', 'NW'],
    NW: ['NW', 'N'],
  };

  const [dir1, dir2] = vertexPairs[edge.direction];
  const v1 = vertexToPixel({ hex: edge.hex, direction: dir1 });
  const v2 = vertexToPixel({ hex: edge.hex, direction: dir2 });

  return { x1: v1.x, y1: v1.y, x2: v2.x, y2: v2.y };
}

// =============================================================================
// Props
// =============================================================================

interface HexGridProps {
  gameState: SettlersGameState;
  localPlayerId: string;
  // Interaction handlers
  onHexClick?: (hex: HexCoord) => void;
  onVertexClick?: (vertex: VertexCoord) => void;
  onEdgeClick?: (edge: EdgeCoord) => void;
  // Placement mode
  placementMode?: 'outpost' | 'dome' | 'tube' | 'dust_storm' | null;
  validPlacements?: VertexCoord[] | EdgeCoord[] | HexCoord[];
  // Selected/highlighted elements
  selectedHex?: HexCoord | null;
}

// =============================================================================
// Component
// =============================================================================

export const HexGrid: React.FC<HexGridProps> = ({
  gameState,
  localPlayerId,
  onHexClick,
  onVertexClick,
  onEdgeClick,
  placementMode,
  validPlacements = [],
  selectedHex,
}) => {
  const { board, players } = gameState;

  // Calculate SVG viewport
  const viewBox = useMemo(() => {
    if (board.hexes.length === 0) {
      return '-200 -200 400 400';
    }

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;

    board.hexes.forEach((hex) => {
      const pos = hexToPixel(hex.coord);
      minX = Math.min(minX, pos.x - HEX_SIZE * 1.5);
      maxX = Math.max(maxX, pos.x + HEX_SIZE * 1.5);
      minY = Math.min(minY, pos.y - HEX_SIZE * 1.5);
      maxY = Math.max(maxY, pos.y + HEX_SIZE * 1.5);
    });

    const padding = 40;
    const width = maxX - minX + padding * 2;
    const height = maxY - minY + padding * 2;

    return `${minX - padding} ${minY - padding} ${width} ${height}`;
  }, [board.hexes]);

  // Get player by ID
  const getPlayer = useCallback((playerId: string) => {
    return players.find((p) => p.id === playerId);
  }, [players]);

  // Get local player
  const localPlayer = useMemo(() => getPlayer(localPlayerId), [getPlayer, localPlayerId]);

  // Check if a vertex is in valid placements
  const isValidVertexPlacement = useCallback((vertex: VertexCoord) => {
    if (placementMode !== 'outpost' && placementMode !== 'dome') return false;
    return (validPlacements as VertexCoord[]).some(
      (v) => v.hex.q === vertex.hex.q && v.hex.r === vertex.hex.r && v.direction === vertex.direction
    );
  }, [placementMode, validPlacements]);

  // Check if an edge is in valid placements
  const isValidEdgePlacement = useCallback((edge: EdgeCoord) => {
    if (placementMode !== 'tube') return false;
    return (validPlacements as EdgeCoord[]).some(
      (e) => e.hex.q === edge.hex.q && e.hex.r === edge.hex.r && e.direction === edge.direction
    );
  }, [placementMode, validPlacements]);

  // Check if a hex is in valid placements (for dust storm)
  const isValidHexPlacement = useCallback((hex: HexCoord) => {
    if (placementMode !== 'dust_storm') return false;
    return (validPlacements as HexCoord[]).some(
      (h) => h.q === hex.q && h.r === hex.r
    );
  }, [placementMode, validPlacements]);

  // Generate all vertices for placement overlay
  const allVertices = useMemo(() => {
    const vertices: VertexCoord[] = [];
    const directions: VertexDirection[] = ['N', 'NE', 'SE', 'S', 'SW', 'NW'];

    board.hexes.forEach((hex) => {
      directions.forEach((dir) => {
        vertices.push({ hex: hex.coord, direction: dir });
      });
    });

    return vertices;
  }, [board.hexes]);

  // Generate all edges for placement overlay
  const allEdges = useMemo(() => {
    const edges: EdgeCoord[] = [];
    const directions: EdgeDirection[] = ['NE', 'E', 'SE', 'SW', 'W', 'NW'];

    board.hexes.forEach((hex) => {
      directions.forEach((dir) => {
        edges.push({ hex: hex.coord, direction: dir });
      });
    });

    return edges;
  }, [board.hexes]);

  return (
    <svg
      viewBox={viewBox}
      style={{
        width: '100%',
        height: '100%',
        minHeight: '400px',
        background: 'var(--color-bg-base)',
      }}
    >
      {/* Hex Tiles Layer */}
      <g className="hex-tiles">
        {board.hexes.map((hex) => {
          const pos = hexToPixel(hex.coord);
          const isHighlighted = selectedHex?.q === hex.coord.q && selectedHex?.r === hex.coord.r;

          return (
            <HexTile
              key={`hex-${hex.coord.q}-${hex.coord.r}`}
              tile={hex}
              size={HEX_SIZE}
              x={pos.x}
              y={pos.y}
              onClick={onHexClick ? () => onHexClick(hex.coord) : undefined}
              isHighlighted={isHighlighted}
            />
          );
        })}
      </g>

      {/* Tubes Layer (roads) */}
      <g className="tubes">
        {board.tubes.map((tube) => {
          const pos = edgeToPixels(tube.edge);
          const owner = getPlayer(tube.ownerId);

          return (
            <TubeStructure
              key={tube.id}
              tube={tube}
              x1={pos.x1}
              y1={pos.y1}
              x2={pos.x2}
              y2={pos.y2}
              color={owner?.color ?? '#DC2626'}
            />
          );
        })}
      </g>

      {/* Structures Layer (outposts and domes) */}
      <g className="structures">
        {board.outposts.map((outpost) => {
          const pos = vertexToPixel(outpost.vertex);
          const owner = getPlayer(outpost.ownerId);

          return (
            <OutpostStructure
              key={outpost.id}
              outpost={outpost}
              x={pos.x}
              y={pos.y}
              color={owner?.color ?? '#DC2626'}
            />
          );
        })}

        {board.domes.map((dome) => {
          const pos = vertexToPixel(dome.vertex);
          const owner = getPlayer(dome.ownerId);

          return (
            <DomeStructure
              key={dome.id}
              dome={dome}
              x={pos.x}
              y={pos.y}
              color={owner?.color ?? '#DC2626'}
            />
          );
        })}
      </g>

      {/* Dust Storm */}
      {board.dustStorm && (
        <g className="dust-storm">
          {(() => {
            const pos = hexToPixel(board.dustStorm.hex);
            return (
              <DustStorm
                x={pos.x}
                y={pos.y}
                size={HEX_SIZE}
                isMovable={placementMode === 'dust_storm'}
              />
            );
          })()}
        </g>
      )}

      {/* Placement Overlay - Valid positions */}
      {placementMode && (
        <g className="placement-overlay">
          {/* Vertex placements (outpost/dome) */}
          {(placementMode === 'outpost' || placementMode === 'dome') && (
            <>
              {allVertices.filter(isValidVertexPlacement).map((vertex, i) => {
                const pos = vertexToPixel(vertex);
                return (
                  <g
                    key={`placement-vertex-${i}`}
                    onClick={() => onVertexClick?.(vertex)}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={12}
                      fill="var(--color-success-500)"
                      opacity={0.3}
                      style={{ animation: 'pulse 1.5s ease-in-out infinite' }}
                    />
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={8}
                      fill="var(--color-success-500)"
                      opacity={0.6}
                    />
                  </g>
                );
              })}
            </>
          )}

          {/* Edge placements (tube) */}
          {placementMode === 'tube' && (
            <>
              {allEdges.filter(isValidEdgePlacement).map((edge, i) => {
                const pos = edgeToPixels(edge);
                return (
                  <g
                    key={`placement-edge-${i}`}
                    onClick={() => onEdgeClick?.(edge)}
                    style={{ cursor: 'pointer' }}
                  >
                    <line
                      x1={pos.x1}
                      y1={pos.y1}
                      x2={pos.x2}
                      y2={pos.y2}
                      stroke="var(--color-success-500)"
                      strokeWidth={8}
                      strokeLinecap="round"
                      opacity={0.4}
                      style={{ animation: 'pulse 1.5s ease-in-out infinite' }}
                    />
                  </g>
                );
              })}
            </>
          )}

          {/* Hex placements (dust storm) */}
          {placementMode === 'dust_storm' && (
            <>
              {board.hexes.filter((h) => isValidHexPlacement(h.coord)).map((hex) => {
                const pos = hexToPixel(hex.coord);
                return (
                  <DustStormTarget
                    key={`placement-hex-${hex.coord.q}-${hex.coord.r}`}
                    x={pos.x}
                    y={pos.y}
                    size={HEX_SIZE}
                    onClick={() => onHexClick?.(hex.coord)}
                  />
                );
              })}
            </>
          )}
        </g>
      )}

      {/* Trading Posts */}
      <g className="trading-posts">
        {board.tradingPosts.map((post, i) => {
          const pos = vertexToPixel(post.vertex);
          return (
            <g key={`trading-post-${i}`}>
              <circle
                cx={pos.x}
                cy={pos.y}
                r={10}
                fill="var(--color-primary-700)"
                stroke="var(--color-primary-500)"
                strokeWidth={2}
              />
              <text
                x={pos.x}
                y={pos.y + 4}
                textAnchor="middle"
                fontSize={8}
                fill="var(--color-text-primary)"
                fontFamily="var(--font-mono)"
                fontWeight="var(--font-bold)"
              >
                {post.type === '3:1' ? '3:1' : '2:1'}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
};

export default HexGrid;
