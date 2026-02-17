// Thumbs Up effect (F028)

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  randomPick,
  updateLife,
  easeOutCubic,
} from "./particleSystem";

// Thumb skin tones and variants
const THUMB_COLORS = [
  "#ffcc4d", // Yellow (classic emoji)
  "#f4c7b0", // Light
  "#c68642", // Medium
  "#8d5524", // Dark
];

// Background glow colors
const GLOW_COLORS = ["#4169e1", "#ffd700", "#32cd32", "#ff6347"];

export const thumbsUpEffect: EffectDefinition = {
  name: "thumbsUp",
  duration: 3000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const count = randomInt(20, 30);

    for (let i = 0; i < count; i++) {
      const x = random(canvas.width * 0.15, canvas.width * 0.85);
      const y = canvas.height + random(30, 150);
      const size = random(30, 60);

      particles.push(
        createParticle({
          x,
          y,
          vx: random(-20, 20),
          vy: random(-200, -350),
          life: 1,
          maxLife: random(2.5, 3.2),
          size,
          color: randomPick(THUMB_COLORS),
          rotation: random(-0.4, 0.4),
          rotationSpeed: random(-1, 1),
          alpha: 1,
          custom: {
            glowColor: randomPick(GLOW_COLORS),
            bouncePhase: random(0, Math.PI * 2),
            wobblePhase: random(0, Math.PI * 2),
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
      const custom = particle.custom as {
        glowColor: string;
        bouncePhase: number;
        wobblePhase: number;
      };

      // Update life
      updateLife(particle, deltaTime);

      // Slow deceleration
      particle.vy *= 0.98;
      particle.vx *= 0.99;

      // Update position
      particle.x += particle.vx * deltaTime;
      particle.y += particle.vy * deltaTime;

      // Wobble and bounce effects
      custom.bouncePhase += deltaTime * 5;
      custom.wobblePhase += deltaTime * 3;

      // Slight horizontal wobble
      particle.x += Math.sin(custom.wobblePhase) * 0.5;

      // Rotation bounce
      particle.rotation = Math.sin(custom.bouncePhase) * 0.3;

      // Fade based on life
      particle.alpha = easeOutCubic(particle.life);

      if (particle.life > 0 && particle.y > -100) {
        livingParticles.push(particle);
      }
    }

    return livingParticles;
  },

  render(ctx: CanvasRenderingContext2D, particle: Particle): void {
    const custom = particle.custom as { glowColor: string };

    // Draw glow behind
    const glowGradient = ctx.createRadialGradient(
      particle.x,
      particle.y,
      0,
      particle.x,
      particle.y,
      particle.size * 1.2,
    );
    glowGradient.addColorStop(0, custom.glowColor + "66");
    glowGradient.addColorStop(0.5, custom.glowColor + "22");
    glowGradient.addColorStop(1, custom.glowColor + "00");

    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size * 1.2, 0, Math.PI * 2);
    ctx.fillStyle = glowGradient;
    ctx.fill();

    // Draw thumbs up emoji
    ctx.save();
    ctx.translate(particle.x, particle.y);
    ctx.rotate(particle.rotation);

    ctx.font = `${particle.size}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👍", 0, 0);

    ctx.restore();
  },
};
