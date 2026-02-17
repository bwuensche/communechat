// Hearts effect (F028)

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  randomPick,
  updateLife,
  easeOutCubic,
} from "./particleSystem";

// Heart colors - various shades of red and pink
const HEART_COLORS = [
  "#ff4444", // Red
  "#ff6b6b", // Light red
  "#ff8888", // Pink red
  "#ff69b4", // Hot pink
  "#ff1493", // Deep pink
  "#dc143c", // Crimson
  "#ff007f", // Rose
];

/**
 * Draw a heart shape
 */
function drawHeart(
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
  ctx.scale(size / 30, size / 30);

  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.bezierCurveTo(-15, -25, -30, -5, 0, 20);
  ctx.bezierCurveTo(30, -5, 15, -25, 0, -10);
  ctx.closePath();

  // Gradient fill for depth
  const gradient = ctx.createRadialGradient(-5, -5, 0, 0, 0, 25);
  gradient.addColorStop(0, "#ffffff88");
  gradient.addColorStop(0.3, color);
  gradient.addColorStop(1, color);

  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.restore();
}

export const heartsEffect: EffectDefinition = {
  name: "hearts",
  duration: 3000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const count = randomInt(35, 50);

    for (let i = 0; i < count; i++) {
      // Spread hearts across the bottom third of screen
      const x = random(canvas.width * 0.1, canvas.width * 0.9);
      const y = canvas.height + random(50, 200);

      particles.push(
        createParticle({
          x,
          y,
          vx: random(-30, 30), // Slight horizontal drift
          vy: random(-150, -250), // Float upward
          life: 1,
          maxLife: random(2.5, 3.5),
          size: random(20, 45),
          color: randomPick(HEART_COLORS),
          rotation: random(-0.3, 0.3),
          rotationSpeed: random(-0.5, 0.5),
          alpha: 1,
          custom: {
            swayOffset: random(0, Math.PI * 2),
            swaySpeed: random(2, 4),
            swayAmount: random(20, 40),
            initialX: x,
            pulseOffset: random(0, Math.PI * 2),
          },
        }),
      );
    }

    return particles;
  },

  update(
    particles: Particle[],
    deltaTime: number,
    _elapsed: number,
  ): Particle[] {
    const livingParticles: Particle[] = [];

    for (const particle of particles) {
      // Update life
      updateLife(particle, deltaTime);

      // Update velocity (slow down as it rises)
      particle.vy *= 0.995;

      // Horizontal sway (sine wave)
      const custom = particle.custom as {
        swayOffset: number;
        swaySpeed: number;
        swayAmount: number;
        initialX: number;
        pulseOffset: number;
      };
      custom.swayOffset += deltaTime * custom.swaySpeed;
      particle.x =
        custom.initialX + Math.sin(custom.swayOffset) * custom.swayAmount;

      // Update position
      particle.y += particle.vy * deltaTime;
      particle.rotation += particle.rotationSpeed * deltaTime;

      // Pulse effect (subtle size variation)
      custom.pulseOffset += deltaTime * 3;
      const pulse = 1 + Math.sin(custom.pulseOffset) * 0.1;
      particle.size =
        (particle.size * pulse) /
        (1 + Math.sin(custom.pulseOffset - deltaTime * 3) * 0.1);

      // Fade based on life
      particle.alpha = easeOutCubic(particle.life);

      // Keep if still visible
      if (particle.life > 0 && particle.y > -50) {
        livingParticles.push(particle);
      }
    }

    return livingParticles;
  },

  render(ctx: CanvasRenderingContext2D, particle: Particle): void {
    // Draw glow
    const glowGradient = ctx.createRadialGradient(
      particle.x,
      particle.y,
      0,
      particle.x,
      particle.y,
      particle.size * 1.5,
    );
    glowGradient.addColorStop(0, particle.color + "44");
    glowGradient.addColorStop(1, particle.color + "00");

    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size * 1.5, 0, Math.PI * 2);
    ctx.fillStyle = glowGradient;
    ctx.fill();

    // Draw heart
    drawHeart(
      ctx,
      particle.x,
      particle.y,
      particle.size,
      particle.color,
      particle.rotation,
    );
  },
};
