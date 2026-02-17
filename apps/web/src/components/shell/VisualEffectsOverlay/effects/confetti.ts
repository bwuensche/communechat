// Confetti effect (F028)

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  randomPick,
  applyGravity,
  updatePosition,
  updateLife,
} from "./particleSystem";

// Vibrant confetti colors
const CONFETTI_COLORS = [
  "#ff3366", // Pink
  "#ff6633", // Orange
  "#ffcc00", // Yellow
  "#33cc33", // Green
  "#3399ff", // Blue
  "#9933ff", // Purple
  "#ff33cc", // Magenta
  "#00cccc", // Cyan
];

// Confetti shapes
type ConfettiShape = "rect" | "circle" | "triangle" | "ribbon";

export const confettiEffect: EffectDefinition = {
  name: "confetti",
  duration: 4000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const count = randomInt(180, 250);

    for (let i = 0; i < count; i++) {
      // Start from top of screen, spread across width
      const x = random(-50, canvas.width + 50);
      const y = random(-100, -20);

      const shape = randomPick<ConfettiShape>([
        "rect",
        "circle",
        "triangle",
        "ribbon",
      ]);
      const size = shape === "ribbon" ? random(20, 35) : random(8, 15);

      particles.push(
        createParticle({
          x,
          y,
          vx: random(-50, 50),
          vy: random(100, 300),
          life: 1,
          maxLife: random(3, 4.5),
          size,
          color: randomPick(CONFETTI_COLORS),
          rotation: random(0, Math.PI * 2),
          rotationSpeed: random(-8, 8),
          alpha: 1,
          custom: {
            shape,
            width: shape === "ribbon" ? random(3, 6) : size,
            height: shape === "rect" ? random(size * 0.3, size * 0.6) : size,
            swayPhase: random(0, Math.PI * 2),
            swaySpeed: random(3, 6),
            flutter: random(0.5, 1.5),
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
    const canvas = document.querySelector("canvas");
    const maxY = canvas ? canvas.height + 100 : 1200;

    for (const particle of particles) {
      const custom = particle.custom as {
        shape: ConfettiShape;
        swayPhase: number;
        swaySpeed: number;
        flutter: number;
      };

      // Update life
      updateLife(particle, deltaTime);

      // Apply light gravity
      applyGravity(particle, 150, deltaTime);

      // Air resistance and flutter
      particle.vx *= 0.995;
      particle.vy = Math.min(particle.vy, 350); // Terminal velocity

      // Horizontal sway (flutter in wind)
      custom.swayPhase += deltaTime * custom.swaySpeed;
      particle.vx +=
        Math.sin(custom.swayPhase) * custom.flutter * 50 * deltaTime;

      // Update position
      updatePosition(particle, deltaTime);

      // Spin faster as it falls
      particle.rotation += particle.rotationSpeed * deltaTime;

      // Fade out at bottom
      if (particle.y > maxY - 200) {
        particle.alpha = Math.max(0, (maxY - particle.y) / 200);
      }

      if (particle.life > 0 && particle.y < maxY && particle.alpha > 0) {
        livingParticles.push(particle);
      }
    }

    return livingParticles;
  },

  render(ctx: CanvasRenderingContext2D, particle: Particle): void {
    const custom = particle.custom as {
      shape: ConfettiShape;
      width: number;
      height: number;
    };

    ctx.save();
    ctx.translate(particle.x, particle.y);
    ctx.rotate(particle.rotation);

    ctx.fillStyle = particle.color;

    switch (custom.shape) {
      case "rect":
        ctx.fillRect(
          -custom.width / 2,
          -custom.height / 2,
          custom.width,
          custom.height,
        );
        break;

      case "circle":
        ctx.beginPath();
        ctx.arc(0, 0, particle.size / 2, 0, Math.PI * 2);
        ctx.fill();
        break;

      case "triangle":
        ctx.beginPath();
        ctx.moveTo(0, -particle.size / 2);
        ctx.lineTo(-particle.size / 2, particle.size / 2);
        ctx.lineTo(particle.size / 2, particle.size / 2);
        ctx.closePath();
        ctx.fill();
        break;

      case "ribbon": {
        // Draw wavy ribbon
        ctx.beginPath();
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = custom.width;
        ctx.lineCap = "round";

        const segments = 5;
        const segmentHeight = particle.size / segments;
        ctx.moveTo(0, -particle.size / 2);

        for (let i = 1; i <= segments; i++) {
          const y = -particle.size / 2 + i * segmentHeight;
          const x = Math.sin(i * Math.PI) * 5;
          ctx.quadraticCurveTo(x * 1.5, y - segmentHeight / 2, x, y);
        }
        ctx.stroke();
        break;
      }
    }

    ctx.restore();
  },

  renderBackground(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    elapsed: number,
  ): void {
    // Subtle celebration glow at the top
    const progress = Math.min(1, elapsed / 500); // Fade in
    const fadeOut =
      elapsed > 3000 ? Math.max(0, 1 - (elapsed - 3000) / 1000) : 1;
    const alpha = progress * fadeOut * 0.15;

    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height * 0.3);
    gradient.addColorStop(0, `rgba(255, 215, 0, ${alpha})`);
    gradient.addColorStop(1, "rgba(255, 215, 0, 0)");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height * 0.3);
  },
};
