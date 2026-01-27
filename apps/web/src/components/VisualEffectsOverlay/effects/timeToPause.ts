// Time to Pause effect (F028)
// A warm, gentle nudge - "let others speak" signal with speech bubbles
// and animated typing indicators

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  easeOutCubic,
} from "./particleSystem";

// Colors
const MAIN_TEAL = "#4ECDC4";
const WAITING_COLORS = [
  "#FFE66D",
  "#95E1D3",
  "#F38181",
  "#AA96DA",
  "#88D8B0",
  "#FFEAA7",
];
const PAUSE_WHITE = "#FFFFFF";
const GLOW_TEAL = "rgba(78, 205, 196, 0.2)";

interface PauseParticle extends Particle {
  custom: {
    type: "main" | "waiting" | "dot";
    entryProgress: number;
    morphProgress: number; // 0 = bubble, 1 = pause icon
    orbitAngle: number;
    orbitSpeed: number;
    orbitRadius: number;
    dotIndex: number; // For animated dots
    dotPhase: number;
    bubbleColor: string;
    pulsePhase: number;
    targetX: number;
    targetY: number;
    startX: number;
    startY: number;
  };
}

export const timeToPauseEffect: EffectDefinition = {
  name: "timeToPause",
  duration: 3000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;

    // Create main pause bubble
    particles.push(
      createParticle({
        x: centerX,
        y: canvas.height + 80,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 3,
        size: 80,
        color: MAIN_TEAL,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "main",
          entryProgress: 0,
          morphProgress: 0,
          orbitAngle: 0,
          orbitSpeed: 0,
          orbitRadius: 0,
          dotIndex: 0,
          dotPhase: 0,
          bubbleColor: MAIN_TEAL,
          pulsePhase: 0,
          targetX: centerX,
          targetY: centerY,
          startX: centerX,
          startY: canvas.height + 80,
        },
      }) as Particle,
    );

    // Create waiting bubbles (4-6)
    const waitingCount = randomInt(4, 6);
    for (let i = 0; i < waitingCount; i++) {
      const angle = (i / waitingCount) * Math.PI * 2;
      const startSide = i % 4; // Which edge to enter from
      let startX: number, startY: number;

      // Enter from different edges
      switch (startSide) {
        case 0: // Left
          startX = -50;
          startY = random(canvas.height * 0.3, canvas.height * 0.7);
          break;
        case 1: // Right
          startX = canvas.width + 50;
          startY = random(canvas.height * 0.3, canvas.height * 0.7);
          break;
        case 2: // Top
          startX = random(canvas.width * 0.3, canvas.width * 0.7);
          startY = -50;
          break;
        default: // Bottom corners
          startX = i % 2 === 0 ? canvas.width * 0.2 : canvas.width * 0.8;
          startY = canvas.height + 50;
      }

      const orbitRadius = random(120, 180);
      const colorIndex = i % WAITING_COLORS.length;
      const bubbleColor =
        WAITING_COLORS[colorIndex] ?? WAITING_COLORS[0] ?? "#FFE66D";

      particles.push(
        createParticle({
          x: startX,
          y: startY,
          vx: 0,
          vy: 0,
          life: 1,
          maxLife: 3,
          size: random(35, 50),
          color: bubbleColor,
          rotation: 0,
          rotationSpeed: 0,
          alpha: 0,
          custom: {
            type: "waiting",
            entryProgress: 0,
            morphProgress: 0,
            orbitAngle: angle,
            orbitSpeed: random(0.3, 0.6) * (i % 2 === 0 ? 1 : -1),
            orbitRadius,
            dotIndex: 0,
            dotPhase: random(0, Math.PI * 2),
            bubbleColor,
            pulsePhase: random(0, Math.PI * 2),
            targetX: centerX + Math.cos(angle) * orbitRadius,
            targetY: centerY + Math.sin(angle) * orbitRadius,
            startX,
            startY,
          },
        }) as Particle,
      );
    }

    return particles;
  },

  update(
    particles: Particle[],
    deltaTime: number,
    elapsed: number,
  ): Particle[] {
    const livingParticles: Particle[] = [];
    const canvas = document.querySelector("canvas");
    const centerX = canvas ? canvas.width / 2 : 600;
    const centerY = canvas ? canvas.height / 2 : 400;

    for (const p of particles) {
      const particle = p as PauseParticle;

      if (particle.custom.type === "main") {
        // Main bubble entry (0-200ms) - bounce up from bottom
        if (elapsed < 200) {
          particle.custom.entryProgress = elapsed / 200;
          const bounceProgress = easeOutCubic(particle.custom.entryProgress);
          // Add bounce overshoot
          const overshoot =
            bounceProgress > 0.8
              ? Math.sin((bounceProgress - 0.8) * 5 * Math.PI) * 0.05
              : 0;
          particle.y =
            particle.custom.startY +
            (particle.custom.targetY - particle.custom.startY) *
              (bounceProgress + overshoot);
          particle.alpha = bounceProgress;
        } else {
          particle.y = particle.custom.targetY;
          particle.alpha = 1;
        }

        // Morph to pause icon (200ms - 500ms)
        if (elapsed >= 200 && elapsed < 500) {
          particle.custom.morphProgress = (elapsed - 200) / 300;
        } else if (elapsed >= 500) {
          particle.custom.morphProgress = 1;
        }

        // Pulse animation (2000ms)
        if (elapsed >= 2000 && elapsed < 2300) {
          particle.custom.pulsePhase = (elapsed - 2000) / 300;
        }

        // Exit fade (2500ms+)
        if (elapsed >= 2500) {
          particle.alpha = Math.max(0, 1 - (elapsed - 2500) / 500);
        }

        // Keep particle if visible or still in fade-in phase
        if (particle.alpha > 0 || elapsed < 200) {
          livingParticles.push(particle);
        }
      } else if (particle.custom.type === "waiting") {
        // Waiting bubbles enter (200ms - 500ms with stagger)
        const entryDelay = 200 + particle.custom.orbitAngle * 50;
        const entryDuration = 300;

        if (elapsed < entryDelay) {
          particle.alpha = 0;
        } else if (elapsed < entryDelay + entryDuration) {
          particle.custom.entryProgress =
            (elapsed - entryDelay) / entryDuration;
          const entryEase = easeOutCubic(particle.custom.entryProgress);
          particle.x =
            particle.custom.startX +
            (particle.custom.targetX - particle.custom.startX) * entryEase;
          particle.y =
            particle.custom.startY +
            (particle.custom.targetY - particle.custom.startY) * entryEase;
          particle.alpha = entryEase;
        } else {
          // Orbit around center
          particle.custom.orbitAngle += particle.custom.orbitSpeed * deltaTime;
          particle.x =
            centerX +
            Math.cos(particle.custom.orbitAngle) * particle.custom.orbitRadius;
          particle.y =
            centerY +
            Math.sin(particle.custom.orbitAngle) * particle.custom.orbitRadius;
          particle.alpha = 1;

          // Gentle bobbing
          particle.y +=
            Math.sin(elapsed * 0.003 + particle.custom.pulsePhase) * 5;
        }

        // Animate dots
        particle.custom.dotPhase += deltaTime * 4;

        // Exit fade (2500ms+)
        if (elapsed >= 2500) {
          particle.alpha = Math.max(
            0,
            particle.alpha * (1 - (elapsed - 2500) / 500),
          );
        }

        // Keep particle if visible or still in entry phase (waiting bubbles enter between 200-800ms)
        if (particle.alpha > 0 || elapsed < 800) {
          livingParticles.push(particle);
        }
      }
    }

    return livingParticles;
  },

  render(ctx: CanvasRenderingContext2D, p: Particle): void {
    const particle = p as PauseParticle;

    if (particle.custom.type === "main") {
      renderMainBubble(ctx, particle);
    } else if (particle.custom.type === "waiting") {
      renderWaitingBubble(ctx, particle);
    }
  },

  renderBackground(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    elapsed: number,
  ): void {
    // Soft teal glow background
    const fadeIn = Math.min(1, elapsed / 500);
    const fadeOut =
      elapsed > 2500 ? Math.max(0, 1 - (elapsed - 2500) / 500) : 1;
    const alpha = fadeIn * fadeOut;

    const gradient = ctx.createRadialGradient(
      canvas.width / 2,
      canvas.height / 2,
      0,
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.4,
    );
    gradient.addColorStop(0, GLOW_TEAL);
    gradient.addColorStop(1, "rgba(78, 205, 196, 0)");

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  },
};

/**
 * Render the main pause bubble (morphs from speech bubble to pause icon)
 */
function renderMainBubble(
  ctx: CanvasRenderingContext2D,
  particle: PauseParticle,
): void {
  const { x, y, size, custom } = particle;
  const morph = custom.morphProgress;
  const pulse = custom.pulsePhase;

  ctx.save();

  // Pulse scale at 2000ms
  let scale = 1;
  if (pulse > 0 && pulse < 1) {
    scale = 1 + Math.sin(pulse * Math.PI) * 0.1;
  }
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.translate(-x, -y);

  // Shadow
  ctx.shadowColor = "rgba(0, 0, 0, 0.2)";
  ctx.shadowBlur = 15;
  ctx.shadowOffsetY = 5;

  // Main bubble shape
  const tailSize = size * 0.2 * (1 - morph); // Tail shrinks as it morphs

  ctx.beginPath();
  ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = MAIN_TEAL;
  ctx.fill();

  // Speech bubble tail (fades during morph)
  if (tailSize > 0) {
    ctx.beginPath();
    ctx.moveTo(x - size * 0.15, y + size * 0.45);
    ctx.lineTo(x - size * 0.3, y + size * 0.7);
    ctx.lineTo(x + size * 0.05, y + size * 0.45);
    ctx.fillStyle = MAIN_TEAL;
    ctx.fill();
  }

  ctx.shadowColor = "transparent";

  // Content: morphs from "..." to pause icon
  if (morph < 0.5) {
    // Three dots (fading out)
    const dotOpacity = 1 - morph * 2;
    ctx.fillStyle = `rgba(255, 255, 255, ${dotOpacity})`;

    const dotSize = 6;
    const dotSpacing = 14;
    ctx.beginPath();
    ctx.arc(x - dotSpacing, y, dotSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, dotSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + dotSpacing, y, dotSize, 0, Math.PI * 2);
    ctx.fill();
  }

  if (morph > 0.3) {
    // Pause icon (fading in)
    const pauseOpacity = (morph - 0.3) / 0.7;
    ctx.fillStyle = `rgba(255, 255, 255, ${pauseOpacity})`;

    const barWidth = size * 0.12;
    const barHeight = size * 0.4;
    const barSpacing = size * 0.2;

    // Left bar
    ctx.fillRect(
      x - barSpacing - barWidth / 2,
      y - barHeight / 2,
      barWidth,
      barHeight,
    );
    // Right bar
    ctx.fillRect(
      x + barSpacing - barWidth / 2,
      y - barHeight / 2,
      barWidth,
      barHeight,
    );
  }

  ctx.restore();
}

/**
 * Render a waiting bubble with animated dots
 */
function renderWaitingBubble(
  ctx: CanvasRenderingContext2D,
  particle: PauseParticle,
): void {
  const { x, y, size, custom } = particle;

  ctx.save();

  // Soft shadow
  ctx.shadowColor = "rgba(0, 0, 0, 0.15)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;

  // Bubble body
  ctx.beginPath();
  ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = custom.bubbleColor;
  ctx.fill();

  // Small tail pointing toward center
  const canvas = document.querySelector("canvas");
  const centerX = canvas ? canvas.width / 2 : 600;
  const centerY = canvas ? canvas.height / 2 : 400;
  const angleToCenter = Math.atan2(centerY - y, centerX - x);

  ctx.beginPath();
  const tailBase = size * 0.4;
  const tailLength = size * 0.25;
  ctx.moveTo(
    x + Math.cos(angleToCenter - 0.3) * tailBase,
    y + Math.sin(angleToCenter - 0.3) * tailBase,
  );
  ctx.lineTo(
    x + Math.cos(angleToCenter) * (tailBase + tailLength),
    y + Math.sin(angleToCenter) * (tailBase + tailLength),
  );
  ctx.lineTo(
    x + Math.cos(angleToCenter + 0.3) * tailBase,
    y + Math.sin(angleToCenter + 0.3) * tailBase,
  );
  ctx.fillStyle = custom.bubbleColor;
  ctx.fill();

  ctx.shadowColor = "transparent";

  // Animated dots (typing indicator style)
  const dotSize = 4;
  const dotSpacing = 10;
  const dotY = y;

  for (let i = 0; i < 3; i++) {
    const dotX = x + (i - 1) * dotSpacing;
    // Staggered bounce animation
    const bounce = Math.sin(custom.dotPhase + i * 0.8);
    const dotYOffset = bounce > 0 ? bounce * 4 : 0;

    ctx.beginPath();
    ctx.arc(dotX, dotY - dotYOffset, dotSize, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.fill();
  }

  ctx.restore();
}
