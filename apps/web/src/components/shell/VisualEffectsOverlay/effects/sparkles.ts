// Sparkles effect (F028)

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  randomPick,
  updateLife,
  easeInOutCubic,
} from "./particleSystem";

// Sparkle colors - magical and shimmering
const SPARKLE_COLORS = [
  "#ffffff", // White
  "#ffffd4", // Light yellow
  "#ffd700", // Gold
  "#87ceeb", // Sky blue
  "#dda0dd", // Plum
  "#98fb98", // Pale green
  "#ffb6c1", // Light pink
];

/**
 * Draw a 4-pointed star/sparkle
 */
function drawSparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  rotation: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);

  // Outer glow
  const glowGradient = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 2);
  glowGradient.addColorStop(0, color + "66");
  glowGradient.addColorStop(0.5, color + "22");
  glowGradient.addColorStop(1, color + "00");

  ctx.beginPath();
  ctx.arc(0, 0, size * 2, 0, Math.PI * 2);
  ctx.fillStyle = glowGradient;
  ctx.fill();

  // Draw 4-pointed star
  ctx.beginPath();
  const points = 4;
  const innerRadius = size * 0.3;
  const outerRadius = size;

  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;

    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();

  // Fill with gradient
  const starGradient = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
  starGradient.addColorStop(0, "#ffffff");
  starGradient.addColorStop(0.5, color);
  starGradient.addColorStop(1, color);

  ctx.fillStyle = starGradient;
  ctx.fill();

  ctx.restore();
}

export const sparklesEffect: EffectDefinition = {
  name: "sparkles",
  duration: 3000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const count = randomInt(100, 140);

    for (let i = 0; i < count; i++) {
      // Random position across the entire screen
      const x = random(50, canvas.width - 50);
      const y = random(50, canvas.height - 50);

      particles.push(
        createParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          life: 0, // Start at 0, will fade in
          maxLife: random(0.8, 1.5),
          size: random(10, 25),
          color: randomPick(SPARKLE_COLORS),
          rotation: random(0, Math.PI / 4),
          rotationSpeed: random(-2, 2),
          alpha: 0,
          custom: {
            delay: random(0, 2), // Staggered appearance
            phase: "waiting" as "waiting" | "fadein" | "visible" | "fadeout",
            twinklePhase: random(0, Math.PI * 2),
            twinkleSpeed: random(8, 15),
            originalSize: random(10, 25),
          },
        }),
      );
    }

    return particles;
  },

  update(
    particles: Particle[],
    deltaTime: number,
    elapsed: number,
  ): Particle[] {
    const elapsedSec = elapsed / 1000;
    const livingParticles: Particle[] = [];

    for (const particle of particles) {
      const custom = particle.custom as {
        delay: number;
        phase: "waiting" | "fadein" | "visible" | "fadeout";
        twinklePhase: number;
        twinkleSpeed: number;
        originalSize: number;
      };

      // Handle phase transitions
      if (custom.phase === "waiting") {
        if (elapsedSec >= custom.delay) {
          custom.phase = "fadein";
          particle.life = 0;
        }
      } else if (custom.phase === "fadein") {
        particle.life += deltaTime * 3; // Fast fade in
        particle.alpha = easeInOutCubic(Math.min(1, particle.life));

        if (particle.life >= 1) {
          custom.phase = "visible";
          particle.life = particle.maxLife;
        }
      } else if (custom.phase === "visible") {
        updateLife(particle, deltaTime);

        // Twinkle effect
        custom.twinklePhase += deltaTime * custom.twinkleSpeed;
        const twinkle = 0.6 + Math.sin(custom.twinklePhase) * 0.4;
        particle.alpha = twinkle;

        // Size pulse
        particle.size =
          custom.originalSize *
          (0.8 + Math.sin(custom.twinklePhase * 0.7) * 0.2);

        if (particle.life <= 0) {
          custom.phase = "fadeout";
          particle.life = 1;
        }
      } else if (custom.phase === "fadeout") {
        particle.life -= deltaTime * 3; // Fast fade out
        particle.alpha = easeInOutCubic(Math.max(0, particle.life));
      }

      // Slow rotation
      particle.rotation += particle.rotationSpeed * deltaTime;

      // Keep particle until fully faded out
      if (custom.phase !== "fadeout" || particle.life > 0) {
        livingParticles.push(particle);
      }
    }

    return livingParticles;
  },

  render(ctx: CanvasRenderingContext2D, particle: Particle): void {
    drawSparkle(
      ctx,
      particle.x,
      particle.y,
      particle.size,
      particle.color,
      particle.rotation,
    );
  },
};
