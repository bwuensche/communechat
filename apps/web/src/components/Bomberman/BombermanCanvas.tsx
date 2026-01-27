// Bomberman canvas renderer (F029)
// Renders the game grid, players, bombs, explosions, and power-ups

import { useEffect, useRef, useCallback } from "react";
import { useBombermanStore } from "../../stores/bomberman";
import type {
  GameState,
  PlayerState,
  Bomb,
  Explosion,
  PowerUp,
  GameCellType,
} from "@commune/types";
import {
  GAME_CONSTANTS,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
} from "@commune/types";
import styles from "./BombermanCanvas.module.css";

// Sprite colors
const COLORS = {
  empty: "#1a1a2e",
  indestructible: "#4a5568",
  destructible: "#805ad5",
  spawn: "#1a1a2e",
  bomb: "#2d3748",
  explosion: "#f56565",
  explosionCenter: "#fc8181",
  powerUpBomb: "#ed8936",
  powerUpRange: "#f56565",
  powerUpSpeed: "#48bb78",
  grid: "#2d3748",
};

export function BombermanCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();
  const lastTimeRef = useRef<number>(0);

  const { gameState, localPlayerId } = useBombermanStore();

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
    (ctx: CanvasRenderingContext2D, state: GameState, time: number) => {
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
        drawPowerUp(ctx, powerUp, TILE_SIZE, time);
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
    },
    [localPlayerId],
  );

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !gameState) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Set canvas size
    const { width, height } = getCanvasSize();
    canvas.width = width;
    canvas.height = height;

    // Enable image smoothing for better quality
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const animate = (time: number) => {
      // Calculate delta time (not used currently but available for animations)
      const _deltaTime = time - lastTimeRef.current;
      lastTimeRef.current = time;

      // Get latest state
      const currentState = useBombermanStore.getState().gameState;
      if (currentState) {
        render(ctx, currentState, time);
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
// Helper Functions
// =============================================================================

function lightenColor(color: string, percent: number): string {
  // Parse hex color and lighten
  const num = parseInt(color.replace("#", ""), 16);
  const r = Math.min(255, ((num >> 16) & 0xff) + percent);
  const g = Math.min(255, ((num >> 8) & 0xff) + percent);
  const b = Math.min(255, (num & 0xff) + percent);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

function darkenColor(color: string, percent: number): string {
  const num = parseInt(color.replace("#", ""), 16);
  const r = Math.max(0, ((num >> 16) & 0xff) - percent);
  const g = Math.max(0, ((num >> 8) & 0xff) - percent);
  const b = Math.max(0, (num & 0xff) - percent);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

// =============================================================================
// Drawing Functions
// =============================================================================

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tileSize: number,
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
  tileSize: number,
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
  tileSize: number,
) {
  const px = x * tileSize;
  const py = y * tileSize;
  const padding = 1;

  // Base gradient (darker to lighter)
  const gradient = ctx.createLinearGradient(
    px,
    py,
    px + tileSize,
    py + tileSize,
  );
  gradient.addColorStop(0, "#5a6a7a");
  gradient.addColorStop(0.5, "#6b7a8a");
  gradient.addColorStop(1, "#4a5568");

  ctx.fillStyle = gradient;
  ctx.fillRect(
    px + padding,
    py + padding,
    tileSize - padding * 2,
    tileSize - padding * 2,
  );

  // Top-left highlight (light source from top-left)
  ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
  ctx.fillRect(px + padding, py + padding, tileSize - padding * 2, 4);
  ctx.fillRect(px + padding, py + padding, 4, tileSize - padding * 2);

  // Bottom-right shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
  ctx.fillRect(
    px + padding,
    py + tileSize - padding - 4,
    tileSize - padding * 2,
    4,
  );
  ctx.fillRect(
    px + tileSize - padding - 4,
    py + padding,
    4,
    tileSize - padding * 2,
  );

  // Subtle texture (procedural noise)
  ctx.fillStyle = "rgba(255, 255, 255, 0.03)";
  for (let i = 0; i < 8; i++) {
    const tx = px + padding + Math.random() * (tileSize - padding * 2);
    const ty = py + padding + Math.random() * (tileSize - padding * 2);
    ctx.fillRect(tx, ty, 2, 2);
  }

  // Bevel edges
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px + padding, py + tileSize - padding);
  ctx.lineTo(px + padding, py + padding);
  ctx.lineTo(px + tileSize - padding, py + padding);
  ctx.stroke();

  ctx.strokeStyle = "rgba(0, 0, 0, 0.2)";
  ctx.beginPath();
  ctx.moveTo(px + tileSize - padding, py + padding);
  ctx.lineTo(px + tileSize - padding, py + tileSize - padding);
  ctx.lineTo(px + padding, py + tileSize - padding);
  ctx.stroke();
}

function drawDestructibleBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tileSize: number,
) {
  const px = x * tileSize;
  const py = y * tileSize;
  const padding = 2;

  // Base gradient for brick
  const gradient = ctx.createLinearGradient(
    px,
    py,
    px + tileSize,
    py + tileSize,
  );
  gradient.addColorStop(0, "#9d6fd8");
  gradient.addColorStop(0.5, "#805ad5");
  gradient.addColorStop(1, "#6b46c1");

  ctx.fillStyle = gradient;
  ctx.fillRect(
    px + padding,
    py + padding,
    tileSize - padding * 2,
    tileSize - padding * 2,
  );

  // Mortar (lighter gray)
  ctx.strokeStyle = "#4a5568";
  ctx.lineWidth = 2;

  // Horizontal mortar lines
  const brickHeight = tileSize / 3;
  ctx.beginPath();
  ctx.moveTo(px + padding, py + brickHeight);
  ctx.lineTo(px + tileSize - padding, py + brickHeight);
  ctx.moveTo(px + padding, py + brickHeight * 2);
  ctx.lineTo(px + tileSize - padding, py + brickHeight * 2);
  ctx.stroke();

  // Vertical mortar lines (staggered)
  ctx.beginPath();
  ctx.moveTo(px + tileSize / 2, py + padding);
  ctx.lineTo(px + tileSize / 2, py + brickHeight);
  ctx.moveTo(px + tileSize / 4, py + brickHeight);
  ctx.lineTo(px + tileSize / 4, py + brickHeight * 2);
  ctx.moveTo(px + (tileSize * 3) / 4, py + brickHeight);
  ctx.lineTo(px + (tileSize * 3) / 4, py + brickHeight * 2);
  ctx.moveTo(px + tileSize / 2, py + brickHeight * 2);
  ctx.lineTo(px + tileSize / 2, py + tileSize - padding);
  ctx.stroke();

  // Highlight on bricks (top edges)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px + padding, py + padding + 1);
  ctx.lineTo(px + tileSize - padding, py + padding + 1);
  ctx.stroke();

  // Shadow on bricks (bottom edges)
  ctx.strokeStyle = "rgba(0, 0, 0, 0.2)";
  ctx.beginPath();
  ctx.moveTo(px + padding, py + tileSize - padding - 1);
  ctx.lineTo(px + tileSize - padding, py + tileSize - padding - 1);
  ctx.stroke();

  // Outer frame for depth
  ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
  ctx.lineWidth = 2;
  ctx.strokeRect(
    px + padding,
    py + padding,
    tileSize - padding * 2,
    tileSize - padding * 2,
  );
}

function drawBomb(ctx: CanvasRenderingContext2D, bomb: Bomb, tileSize: number) {
  const px = bomb.x * tileSize + tileSize / 2;
  const py = bomb.y * tileSize + tileSize / 2;

  // Pulsing effect based on remaining time
  const pulsePhase = (bomb.ticksRemaining % 30) / 30;
  const scale = 0.6 + Math.sin(pulsePhase * Math.PI * 2) * 0.1;
  const radius = (tileSize / 2) * scale * 0.7;

  // Shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
  ctx.beginPath();
  ctx.ellipse(
    px,
    py + radius + 3,
    radius * 0.9,
    radius * 0.3,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Bomb body gradient (metallic sphere)
  const bodyGradient = ctx.createRadialGradient(
    px - radius * 0.3,
    py - radius * 0.3,
    0,
    px,
    py,
    radius,
  );
  bodyGradient.addColorStop(0, "#4a5568");
  bodyGradient.addColorStop(0.4, "#2d3748");
  bodyGradient.addColorStop(0.8, "#1a202c");
  bodyGradient.addColorStop(1, "#000000");

  ctx.fillStyle = bodyGradient;
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // Metallic highlight
  ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
  ctx.beginPath();
  ctx.arc(
    px - radius * 0.35,
    py - radius * 0.35,
    radius * 0.25,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Secondary highlight
  ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
  ctx.beginPath();
  ctx.arc(px + radius * 0.2, py - radius * 0.2, radius * 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Fuse
  ctx.strokeStyle = "#4a3520";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(px, py - radius);
  ctx.lineTo(px - 3, py - radius - 6);
  ctx.stroke();

  // Fuse spark (animated)
  const sparkIntensity = bomb.ticksRemaining < 60 ? 1 : 0.7;
  if (pulsePhase > 0.5) {
    const sparkRadius = bomb.ticksRemaining < 30 ? 6 : 4;
    const sparkGradient = ctx.createRadialGradient(
      px - 3,
      py - radius - 6,
      0,
      px - 3,
      py - radius - 6,
      sparkRadius,
    );

    const color = bomb.ticksRemaining < 30 ? "#ff4444" : "#ff8844";
    sparkGradient.addColorStop(0, color);
    sparkGradient.addColorStop(0.5, `${color}aa`);
    sparkGradient.addColorStop(1, `${color}00`);

    ctx.fillStyle = sparkGradient;
    ctx.beginPath();
    ctx.arc(px - 3, py - radius - 6, sparkRadius, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright core
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(px - 3, py - radius - 6, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Warning glow when about to explode
  if (bomb.ticksRemaining < 30) {
    const glowRadius = radius + 8 + Math.sin(pulsePhase * Math.PI * 4) * 3;
    const glowGradient = ctx.createRadialGradient(
      px,
      py,
      radius,
      px,
      py,
      glowRadius,
    );
    glowGradient.addColorStop(0, "rgba(255, 68, 68, 0)");
    glowGradient.addColorStop(0.5, "rgba(255, 68, 68, 0.3)");
    glowGradient.addColorStop(1, "rgba(255, 68, 68, 0)");

    ctx.fillStyle = glowGradient;
    ctx.beginPath();
    ctx.arc(px, py, glowRadius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawExplosion(
  ctx: CanvasRenderingContext2D,
  explosion: Explosion,
  tileSize: number,
) {
  const alpha = Math.min(1, explosion.ticksRemaining / 15);
  const expansionFactor = 1 - explosion.ticksRemaining / 30;

  for (const cell of explosion.cells) {
    const px = cell.x * tileSize;
    const py = cell.y * tileSize;
    const centerX = px + tileSize / 2;
    const centerY = py + tileSize / 2;

    // Outer glow
    const outerRadius = tileSize * 0.7 * (1 + expansionFactor * 0.3);
    const outerGradient = ctx.createRadialGradient(
      centerX,
      centerY,
      0,
      centerX,
      centerY,
      outerRadius,
    );
    outerGradient.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    outerGradient.addColorStop(0.2, `rgba(252, 211, 77, ${alpha})`);
    outerGradient.addColorStop(0.5, `rgba(251, 146, 60, ${alpha * 0.8})`);
    outerGradient.addColorStop(0.8, `rgba(245, 101, 101, ${alpha * 0.5})`);
    outerGradient.addColorStop(1, `rgba(239, 68, 68, 0)`);

    ctx.fillStyle = outerGradient;
    ctx.fillRect(px, py, tileSize, tileSize);

    // Inner core (white hot center)
    const coreRadius = tileSize * 0.3 * (1 + expansionFactor * 0.5);
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.9})`;
    ctx.beginPath();
    ctx.arc(centerX, centerY, coreRadius, 0, Math.PI * 2);
    ctx.fill();

    // Particles (procedural)
    const particleCount = 6;
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2;
      const distance = tileSize * 0.4 * expansionFactor;
      const particleX = centerX + Math.cos(angle) * distance;
      const particleY = centerY + Math.sin(angle) * distance;
      const particleRadius = 3 * (1 - expansionFactor);

      if (particleRadius > 0.5) {
        const particleGradient = ctx.createRadialGradient(
          particleX,
          particleY,
          0,
          particleX,
          particleY,
          particleRadius,
        );
        particleGradient.addColorStop(0, `rgba(255, 200, 100, ${alpha})`);
        particleGradient.addColorStop(1, `rgba(255, 100, 50, 0)`);

        ctx.fillStyle = particleGradient;
        ctx.beginPath();
        ctx.arc(particleX, particleY, particleRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function drawPowerUp(
  ctx: CanvasRenderingContext2D,
  powerUp: PowerUp,
  tileSize: number,
  time: number,
) {
  const px = powerUp.x * tileSize + tileSize / 2;
  // Floating animation (bob up and down)
  const bobOffset = Math.sin(time * 0.003 + powerUp.x + powerUp.y) * 3;
  const py = powerUp.y * tileSize + tileSize / 2 + bobOffset;
  const radius = tileSize * 0.35;

  // Shadow (moves with floating)
  ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
  ctx.beginPath();
  ctx.ellipse(
    px,
    powerUp.y * tileSize + tileSize / 2 + 4,
    radius * 0.8,
    radius * 0.2,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Glow (pulsing)
  const glowIntensity = 0.7 + Math.sin(time * 0.005) * 0.3;
  const colors = {
    bomb: { base: "#ed8936", glow: "rgba(237, 137, 54, 0.5)" },
    range: { base: "#f56565", glow: "rgba(245, 101, 101, 0.5)" },
    speed: { base: "#48bb78", glow: "rgba(72, 187, 120, 0.5)" },
  };
  const colorSet = colors[powerUp.type];

  // Outer glow
  const glowGradient = ctx.createRadialGradient(
    px,
    py,
    radius * 0.5,
    px,
    py,
    radius * 1.5,
  );
  glowGradient.addColorStop(
    0,
    `${colorSet.glow.replace("0.5", String(glowIntensity))}`,
  );
  glowGradient.addColorStop(1, "rgba(0, 0, 0, 0)");

  ctx.fillStyle = glowGradient;
  ctx.beginPath();
  ctx.arc(px, py, radius * 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Background circle with gradient
  const bgGradient = ctx.createRadialGradient(
    px - radius * 0.3,
    py - radius * 0.3,
    0,
    px,
    py,
    radius,
  );
  bgGradient.addColorStop(0, lightenColor(colorSet.base, 30));
  bgGradient.addColorStop(0.7, colorSet.base);
  bgGradient.addColorStop(1, darkenColor(colorSet.base, 20));

  ctx.fillStyle = bgGradient;
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // Rim highlight
  ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Icon (emoji)
  ctx.fillStyle = "#ffffff";
  ctx.font = `${tileSize * 0.4}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const icons = {
    bomb: "💣",
    range: "🔥",
    speed: "👟",
  };

  // Icon shadow
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = "#000000";
  ctx.fillText(icons[powerUp.type] || "?", px + 1, py + 1);

  // Icon
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(icons[powerUp.type] || "?", px, py);

  // Sparkle particles (rotating around power-up)
  ctx.globalAlpha = 0.8;
  const sparkleCount = 3;
  for (let i = 0; i < sparkleCount; i++) {
    const angle = time * 0.002 + (i / sparkleCount) * Math.PI * 2;
    const sparkleRadius = radius * 1.2;
    const sparkleX = px + Math.cos(angle) * sparkleRadius;
    const sparkleY = py + Math.sin(angle) * sparkleRadius;

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(sparkleX, sparkleY, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  player: PlayerState,
  isLocal: boolean,
  tileSize: number,
) {
  const px = player.x * tileSize + tileSize / 2;
  const py = player.y * tileSize + tileSize / 2;
  const radius = tileSize * 0.4;
  const alpha = player.alive ? 1 : 0.3;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Drop shadow for depth
  if (player.alive) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.beginPath();
    ctx.ellipse(
      px,
      py + radius + 4,
      radius * 0.8,
      radius * 0.3,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Player body with radial gradient (3D effect)
  const bodyGradient = ctx.createRadialGradient(
    px - radius * 0.3,
    py - radius * 0.3,
    0,
    px,
    py,
    radius,
  );
  bodyGradient.addColorStop(0, lightenColor(player.color, 40));
  bodyGradient.addColorStop(0.7, player.color);
  bodyGradient.addColorStop(1, darkenColor(player.color, 20));

  ctx.fillStyle = bodyGradient;
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // Outline for definition
  ctx.strokeStyle = darkenColor(player.color, 30);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Eyes (two dots)
  ctx.fillStyle = "#ffffff";
  const eyeOffset = radius * 0.3;
  const eyeRadius = radius * 0.15;

  // Left eye
  ctx.beginPath();
  ctx.arc(px - eyeOffset, py - radius * 0.2, eyeRadius, 0, Math.PI * 2);
  ctx.fill();

  // Right eye
  ctx.beginPath();
  ctx.arc(px + eyeOffset, py - radius * 0.2, eyeRadius, 0, Math.PI * 2);
  ctx.fill();

  // Eye pupils (direction indicator)
  if (player.direction !== "none") {
    const dirOffsets = {
      up: { dx: 0, dy: -1 },
      down: { dx: 0, dy: 1 },
      left: { dx: -1, dy: 0 },
      right: { dx: 1, dy: 0 },
    };
    const offset = dirOffsets[player.direction];

    ctx.fillStyle = "#000000";
    const pupilRadius = eyeRadius * 0.5;
    const pupilOffset = eyeRadius * 0.4;

    // Left pupil
    ctx.beginPath();
    ctx.arc(
      px - eyeOffset + offset.dx * pupilOffset,
      py - radius * 0.2 + offset.dy * pupilOffset,
      pupilRadius,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // Right pupil
    ctx.beginPath();
    ctx.arc(
      px + eyeOffset + offset.dx * pupilOffset,
      py - radius * 0.2 + offset.dy * pupilOffset,
      pupilRadius,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Local player highlight (glow effect)
  if (isLocal && player.alive) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px, py, radius + 5, 0, Math.PI * 2);
    ctx.stroke();

    // Outer glow
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, radius + 8, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Username with background
  ctx.globalAlpha = 1;
  const username = player.username;
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";

  const textMetrics = ctx.measureText(username);
  const textWidth = textMetrics.width;
  const textHeight = 14;
  const textX = px;
  const textY = py - radius - 10;

  // Text background
  ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
  ctx.fillRect(
    textX - textWidth / 2 - 3,
    textY - textHeight,
    textWidth + 6,
    textHeight + 2,
  );

  // Text
  ctx.fillStyle = player.alive ? "#ffffff" : "rgba(255, 255, 255, 0.5)";
  ctx.fillText(username, textX, textY);

  ctx.restore();
}
