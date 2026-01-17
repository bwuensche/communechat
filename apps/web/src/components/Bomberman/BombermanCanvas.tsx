// Bomberman canvas renderer (F029)
// Renders the game grid, players, bombs, explosions, and power-ups

import { useEffect, useRef, useCallback } from 'react';
import { useBombermanStore } from '../../stores/bomberman';
import type {
  GameState,
  PlayerState,
  Bomb,
  Explosion,
  PowerUp,
  GameCellType,
} from '@commune/types';
import { GAME_CONSTANTS, CELL_INDESTRUCTIBLE, CELL_DESTRUCTIBLE } from '@commune/types';
import styles from './BombermanCanvas.module.css';

// Sprite colors
const COLORS = {
  empty: '#1a1a2e',
  indestructible: '#4a5568',
  destructible: '#805ad5',
  spawn: '#1a1a2e',
  bomb: '#2d3748',
  explosion: '#f56565',
  explosionCenter: '#fc8181',
  powerUpBomb: '#ed8936',
  powerUpRange: '#f56565',
  powerUpSpeed: '#48bb78',
  grid: '#2d3748',
};

export function BombermanCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();
  const lastTimeRef = useRef<number>(0);

  const { gameState, localPlayerId, showMinimap } = useBombermanStore();

  // Calculate canvas size based on map
  const getCanvasSize = useCallback(() => {
    if (!gameState) return { width: 0, height: 0 };
    const { TILE_SIZE } = GAME_CONSTANTS;
    return {
      width: gameState.map.width * TILE_SIZE,
      height: gameState.map.height * TILE_SIZE,
    };
  }, [gameState]);

  // Main render function
  const render = useCallback(
    (ctx: CanvasRenderingContext2D, state: GameState) => {
      const { TILE_SIZE } = GAME_CONSTANTS;
      const { width, height } = ctx.canvas;

      // Clear canvas
      ctx.fillStyle = COLORS.empty;
      ctx.fillRect(0, 0, width, height);

      // Draw grid
      drawGrid(ctx, state.map.width, state.map.height, TILE_SIZE);

      // Draw map cells
      drawMap(ctx, state.map.cells, TILE_SIZE);

      // Draw power-ups
      for (const powerUp of state.powerUps) {
        drawPowerUp(ctx, powerUp, TILE_SIZE);
      }

      // Draw bombs
      for (const bomb of state.bombs) {
        drawBomb(ctx, bomb, TILE_SIZE);
      }

      // Draw explosions
      for (const explosion of state.explosions) {
        drawExplosion(ctx, explosion, TILE_SIZE);
      }

      // Draw players (alive first, then dead as ghosts)
      const sortedPlayers = [...state.players].sort((a, b) => {
        if (a.alive && !b.alive) return 1;
        if (!a.alive && b.alive) return -1;
        return 0;
      });

      for (const player of sortedPlayers) {
        drawPlayer(ctx, player, player.id === localPlayerId, TILE_SIZE);
      }

      // Draw minimap if enabled
      if (showMinimap && state.map.width > 13) {
        drawMinimap(ctx, state, localPlayerId, width, height);
      }
    },
    [localPlayerId, showMinimap]
  );

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !gameState) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas size
    const { width, height } = getCanvasSize();
    canvas.width = width;
    canvas.height = height;

    // Enable image smoothing for better quality
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const animate = (time: number) => {
      // Calculate delta time (not used currently but available for animations)
      const _deltaTime = time - lastTimeRef.current;
      lastTimeRef.current = time;

      // Get latest state
      const currentState = useBombermanStore.getState().gameState;
      if (currentState) {
        render(ctx, currentState);
      }

      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [gameState, getCanvasSize, render]);

  return (
    <canvas
      ref={canvasRef}
      className={styles.canvas}
      tabIndex={0}
      aria-label="Bomberman game"
    />
  );
}

// =============================================================================
// Drawing Functions
// =============================================================================

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tileSize: number
) {
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;

  for (let x = 0; x <= width; x++) {
    ctx.beginPath();
    ctx.moveTo(x * tileSize, 0);
    ctx.lineTo(x * tileSize, height * tileSize);
    ctx.stroke();
  }

  for (let y = 0; y <= height; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * tileSize);
    ctx.lineTo(width * tileSize, y * tileSize);
    ctx.stroke();
  }
}

function drawMap(
  ctx: CanvasRenderingContext2D,
  cells: GameCellType[][],
  tileSize: number
) {
  for (let y = 0; y < cells.length; y++) {
    const row: GameCellType[] | undefined = cells[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const cell = row[x];
      if (cell === CELL_INDESTRUCTIBLE) {
        drawIndestructibleWall(ctx, x, y, tileSize);
      } else if (cell === CELL_DESTRUCTIBLE) {
        drawDestructibleBlock(ctx, x, y, tileSize);
      }
    }
  }
}

function drawIndestructibleWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tileSize: number
) {
  const px = x * tileSize;
  const py = y * tileSize;
  const padding = 1;

  // Main wall
  ctx.fillStyle = COLORS.indestructible;
  ctx.fillRect(px + padding, py + padding, tileSize - padding * 2, tileSize - padding * 2);

  // 3D effect - lighter top/left
  ctx.fillStyle = '#718096';
  ctx.fillRect(px + padding, py + padding, tileSize - padding * 2, 3);
  ctx.fillRect(px + padding, py + padding, 3, tileSize - padding * 2);

  // 3D effect - darker bottom/right
  ctx.fillStyle = '#2d3748';
  ctx.fillRect(px + padding, py + tileSize - padding - 3, tileSize - padding * 2, 3);
  ctx.fillRect(px + tileSize - padding - 3, py + padding, 3, tileSize - padding * 2);
}

function drawDestructibleBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tileSize: number
) {
  const px = x * tileSize;
  const py = y * tileSize;
  const padding = 2;

  // Main block
  ctx.fillStyle = COLORS.destructible;
  ctx.fillRect(px + padding, py + padding, tileSize - padding * 2, tileSize - padding * 2);

  // Brick pattern
  ctx.strokeStyle = '#6b46c1';
  ctx.lineWidth = 1;

  // Horizontal lines
  ctx.beginPath();
  ctx.moveTo(px + padding, py + tileSize / 3);
  ctx.lineTo(px + tileSize - padding, py + tileSize / 3);
  ctx.moveTo(px + padding, py + (tileSize * 2) / 3);
  ctx.lineTo(px + tileSize - padding, py + (tileSize * 2) / 3);
  ctx.stroke();

  // Vertical lines (staggered)
  ctx.beginPath();
  ctx.moveTo(px + tileSize / 2, py + padding);
  ctx.lineTo(px + tileSize / 2, py + tileSize / 3);
  ctx.moveTo(px + tileSize / 4, py + tileSize / 3);
  ctx.lineTo(px + tileSize / 4, py + (tileSize * 2) / 3);
  ctx.moveTo(px + (tileSize * 3) / 4, py + tileSize / 3);
  ctx.lineTo(px + (tileSize * 3) / 4, py + (tileSize * 2) / 3);
  ctx.moveTo(px + tileSize / 2, py + (tileSize * 2) / 3);
  ctx.lineTo(px + tileSize / 2, py + tileSize - padding);
  ctx.stroke();
}

function drawBomb(
  ctx: CanvasRenderingContext2D,
  bomb: Bomb,
  tileSize: number
) {
  const px = bomb.x * tileSize + tileSize / 2;
  const py = bomb.y * tileSize + tileSize / 2;

  // Pulsing effect based on remaining time
  const pulsePhase = (bomb.ticksRemaining % 30) / 30;
  const scale = 0.6 + Math.sin(pulsePhase * Math.PI * 2) * 0.1;
  const radius = (tileSize / 2) * scale * 0.7;

  // Bomb body
  ctx.fillStyle = '#1a202c';
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // Highlight
  ctx.fillStyle = '#4a5568';
  ctx.beginPath();
  ctx.arc(px - radius * 0.3, py - radius * 0.3, radius * 0.3, 0, Math.PI * 2);
  ctx.fill();

  // Fuse spark (flashing when close to explode)
  if (bomb.ticksRemaining < 60 || pulsePhase > 0.5) {
    ctx.fillStyle = bomb.ticksRemaining < 30 ? '#f56565' : '#ed8936';
    ctx.beginPath();
    ctx.arc(px, py - radius - 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawExplosion(
  ctx: CanvasRenderingContext2D,
  explosion: Explosion,
  tileSize: number
) {
  const alpha = Math.min(1, explosion.ticksRemaining / 15);

  for (const cell of explosion.cells) {
    const px = cell.x * tileSize;
    const py = cell.y * tileSize;

    // Gradient from center
    const gradient = ctx.createRadialGradient(
      px + tileSize / 2,
      py + tileSize / 2,
      0,
      px + tileSize / 2,
      py + tileSize / 2,
      tileSize / 2
    );

    gradient.addColorStop(0, `rgba(252, 211, 77, ${alpha})`);
    gradient.addColorStop(0.5, `rgba(245, 101, 101, ${alpha})`);
    gradient.addColorStop(1, `rgba(245, 101, 101, ${alpha * 0.3})`);

    ctx.fillStyle = gradient;
    ctx.fillRect(px + 2, py + 2, tileSize - 4, tileSize - 4);
  }
}

function drawPowerUp(
  ctx: CanvasRenderingContext2D,
  powerUp: PowerUp,
  tileSize: number
) {
  const px = powerUp.x * tileSize + tileSize / 2;
  const py = powerUp.y * tileSize + tileSize / 2;
  const radius = tileSize * 0.35;

  // Background circle
  const colors = {
    bomb: COLORS.powerUpBomb,
    range: COLORS.powerUpRange,
    speed: COLORS.powerUpSpeed,
  };

  ctx.fillStyle = colors[powerUp.type] || '#718096';
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // Icon
  ctx.fillStyle = '#ffffff';
  ctx.font = `${tileSize * 0.4}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const icons = {
    bomb: '💣',
    range: '🔥',
    speed: '👟',
  };

  ctx.fillText(icons[powerUp.type] || '?', px, py);
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  player: PlayerState,
  isLocal: boolean,
  tileSize: number
) {
  const px = player.x * tileSize + tileSize / 2;
  const py = player.y * tileSize + tileSize / 2;
  const radius = tileSize * 0.4;

  // Dead players are semi-transparent
  const alpha = player.alive ? 1 : 0.3;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Player body
  ctx.fillStyle = player.color;
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // Direction indicator
  if (player.direction !== 'none') {
    const dirOffsets = {
      up: { dx: 0, dy: -1 },
      down: { dx: 0, dy: 1 },
      left: { dx: -1, dy: 0 },
      right: { dx: 1, dy: 0 },
    };
    const offset = dirOffsets[player.direction];

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(
      px + offset.dx * radius * 0.4,
      py + offset.dy * radius * 0.4,
      radius * 0.25,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Local player highlight
  if (isLocal && player.alive) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, radius + 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Username above player
  ctx.fillStyle = player.alive ? '#ffffff' : 'rgba(255, 255, 255, 0.5)';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(player.username, px, py - radius - 8);

  ctx.restore();
}

function drawMinimap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  localPlayerId: string | null,
  canvasWidth: number,
  _canvasHeight: number
) {
  const minimapSize = 100;
  const padding = 10;
  const mx = canvasWidth - minimapSize - padding;
  const my = padding;

  // Background
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.fillRect(mx, my, minimapSize, minimapSize);

  // Border
  ctx.strokeStyle = '#4a5568';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx, my, minimapSize, minimapSize);

  const cellWidth = minimapSize / state.map.width;
  const cellHeight = minimapSize / state.map.height;

  // Draw cells
  for (let y = 0; y < state.map.cells.length; y++) {
    const row: GameCellType[] | undefined = state.map.cells[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const cell = row[x];
      if (cell === CELL_INDESTRUCTIBLE) {
        ctx.fillStyle = '#4a5568';
        ctx.fillRect(mx + x * cellWidth, my + y * cellHeight, cellWidth, cellHeight);
      } else if (cell === CELL_DESTRUCTIBLE) {
        ctx.fillStyle = '#805ad5';
        ctx.fillRect(mx + x * cellWidth, my + y * cellHeight, cellWidth, cellHeight);
      }
    }
  }

  // Draw players
  for (const player of state.players) {
    if (!player.alive) continue;

    ctx.fillStyle = player.id === localPlayerId ? '#ffffff' : player.color;
    ctx.beginPath();
    ctx.arc(
      mx + player.x * cellWidth + cellWidth / 2,
      my + player.y * cellHeight + cellHeight / 2,
      Math.max(2, cellWidth / 2),
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Draw bombs
  ctx.fillStyle = '#f56565';
  for (const bomb of state.bombs) {
    ctx.beginPath();
    ctx.arc(
      mx + bomb.x * cellWidth + cellWidth / 2,
      my + bomb.y * cellHeight + cellHeight / 2,
      2,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
}
