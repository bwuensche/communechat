// Fireworks effect (F028)

import type { EffectDefinition, Particle } from './particleSystem';
import {
  createParticle,
  random,
  randomInt,
  randomPick,
  applyGravity,
  applyFriction,
  updatePosition,
  updateLife,
} from './particleSystem';

// Firework colors - vibrant and celebratory
const FIREWORK_COLORS = [
  '#ff4444', // Red
  '#ffaa00', // Orange
  '#ffff44', // Yellow
  '#44ff44', // Green
  '#44ffff', // Cyan
  '#4444ff', // Blue
  '#ff44ff', // Magenta
  '#ffffff', // White
];

interface FireworkParticle extends Particle {
  custom: {
    isRocket: boolean;
    hasExploded: boolean;
    sparkle: number;
    trail: { x: number; y: number }[];
  };
}

/**
 * Create an explosion at a position
 */
function createExplosion(
  x: number,
  y: number,
  color: string,
  particles: Particle[]
): void {
  const count = randomInt(30, 60);
  const baseAngle = random(0, Math.PI * 2);

  for (let i = 0; i < count; i++) {
    const angle = baseAngle + (i / count) * Math.PI * 2 + random(-0.2, 0.2);
    const speed = random(100, 300);
    const size = random(2, 5);

    particles.push(
      createParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        maxLife: random(1, 2),
        size,
        color,
        rotation: 0,
        rotationSpeed: random(-5, 5),
        alpha: 1,
        custom: {
          isRocket: false,
          hasExploded: true,
          sparkle: random(0, Math.PI * 2),
          trail: [],
        },
      }) as Particle
    );
  }
}

export const fireworksEffect: EffectDefinition = {
  name: 'fireworks',
  duration: 4000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const rocketCount = randomInt(5, 8);

    // Create initial rockets
    for (let i = 0; i < rocketCount; i++) {
      const x = random(canvas.width * 0.2, canvas.width * 0.8);
      const targetY = random(canvas.height * 0.1, canvas.height * 0.4);
      const startY = canvas.height + 20;
      const speed = random(400, 600);

      particles.push(
        createParticle({
          x,
          y: startY,
          vx: random(-20, 20),
          vy: -speed,
          life: 1,
          maxLife: (startY - targetY) / speed,
          size: 4,
          color: '#ffaa44',
          rotation: 0,
          rotationSpeed: 0,
          alpha: 1,
          custom: {
            isRocket: true,
            hasExploded: false,
            sparkle: 0,
            trail: [],
          },
        }) as Particle
      );
    }

    return particles;
  },

  update(particles: Particle[], deltaTime: number, elapsed: number): Particle[] {
    const newParticles: Particle[] = [];

    for (const p of particles) {
      const particle = p as FireworkParticle;

      // Update position
      updatePosition(particle, deltaTime);

      // Apply physics
      if (particle.custom.isRocket) {
        applyGravity(particle, 100, deltaTime);

        // Store trail positions
        particle.custom.trail.push({ x: particle.x, y: particle.y });
        if (particle.custom.trail.length > 10) {
          particle.custom.trail.shift();
        }

        // Check if rocket should explode
        if (particle.vy >= 0 && !particle.custom.hasExploded) {
          particle.custom.hasExploded = true;
          const explosionColor = randomPick(FIREWORK_COLORS);
          createExplosion(particle.x, particle.y, explosionColor, newParticles);
          continue; // Remove rocket
        }
      } else {
        // Explosion particles
        applyGravity(particle, 200, deltaTime);
        applyFriction(particle, 0.98, deltaTime);
        updateLife(particle, deltaTime);

        // Sparkle effect
        particle.custom.sparkle += deltaTime * 15;
        particle.alpha = 0.5 + Math.sin(particle.custom.sparkle) * 0.5;
      }

      // Keep particle if still alive
      if (particle.life > 0) {
        newParticles.push(particle);
      }
    }

    // Add more rockets during the effect (staggered launches)
    if (elapsed < 2500 && Math.random() < deltaTime * 1.5) {
      const canvas = document.querySelector('canvas');
      if (canvas) {
        const x = random(canvas.width * 0.15, canvas.width * 0.85);
        const targetY = random(canvas.height * 0.1, canvas.height * 0.4);
        const startY = canvas.height + 20;
        const speed = random(450, 650);

        newParticles.push(
          createParticle({
            x,
            y: startY,
            vx: random(-30, 30),
            vy: -speed,
            life: 1,
            maxLife: (startY - targetY) / speed,
            size: 4,
            color: '#ffaa44',
            rotation: 0,
            rotationSpeed: 0,
            alpha: 1,
            custom: {
              isRocket: true,
              hasExploded: false,
              sparkle: 0,
              trail: [],
            },
          }) as Particle
        );
      }
    }

    return newParticles;
  },

  render(ctx: CanvasRenderingContext2D, p: Particle): void {
    const particle = p as FireworkParticle;

    if (particle.custom.isRocket) {
      // Draw rocket trail
      if (particle.custom.trail.length > 1) {
        const firstPoint = particle.custom.trail[0];
        if (!firstPoint) return;

        ctx.beginPath();
        ctx.moveTo(firstPoint.x, firstPoint.y);
        for (let i = 1; i < particle.custom.trail.length; i++) {
          const point = particle.custom.trail[i];
          if (!point) continue;
          ctx.lineTo(point.x, point.y);
        }
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Draw rocket head
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      ctx.fillStyle = particle.color;
      ctx.fill();
    } else {
      // Draw explosion particle with glow
      const gradient = ctx.createRadialGradient(
        particle.x,
        particle.y,
        0,
        particle.x,
        particle.y,
        particle.size * 2
      );
      gradient.addColorStop(0, particle.color);
      gradient.addColorStop(0.5, particle.color + '88');
      gradient.addColorStop(1, particle.color + '00');

      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * 2, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();

      // Core
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  },
};
