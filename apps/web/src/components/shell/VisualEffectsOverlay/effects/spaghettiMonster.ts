// Spaghetti Monster effect (F028)
// A fun, whimsical Flying Spaghetti Monster with wiggling noodle tentacles

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  easeOutCubic,
  easeInOutCubic,
} from "./particleSystem";

// Colors for the spaghetti and meatballs
const PASTA_COLOR = "#f5deb3"; // Wheat/pasta color
const SAUCE_COLOR = "#8b0000"; // Dark red for sauce
const MEATBALL_COLOR = "#8b4513"; // Saddle brown

interface NoodleTentacle {
  baseAngle: number;
  length: number;
  segments: number;
  wiggleSpeed: number;
  wiggleAmount: number;
  wiggleOffset: number;
}

interface MonsterParticle extends Particle {
  custom: {
    isMain: boolean;
    isNoodle: boolean;
    isMeatball: boolean;
    entryProgress: number; // 0-1 for entrance animation
    floatPhase: number;
    tentacles?: NoodleTentacle[];
    eyeBlink: number;
    noodleIndex?: number;
    segmentIndex?: number;
    parentX?: number;
    parentY?: number;
  };
}

/**
 * Create noodle tentacles configuration
 */
function createTentacles(): NoodleTentacle[] {
  const tentacles: NoodleTentacle[] = [];
  const count = randomInt(6, 10);

  for (let i = 0; i < count; i++) {
    tentacles.push({
      baseAngle: (i / count) * Math.PI * 2 + random(-0.2, 0.2),
      length: random(80, 150),
      segments: randomInt(8, 12),
      wiggleSpeed: random(3, 6),
      wiggleAmount: random(0.2, 0.4),
      wiggleOffset: random(0, Math.PI * 2),
    });
  }

  return tentacles;
}

export const spaghettiMonsterEffect: EffectDefinition = {
  name: "spaghettiMonster",
  duration: 5000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];

    // Create main monster body
    const centerX = canvas.width / 2;
    const _centerY = canvas.height / 2; // Used for animation target in update()

    particles.push(
      createParticle({
        x: centerX,
        y: -150, // Start above screen
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 5,
        size: 100,
        color: PASTA_COLOR,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 1,
        custom: {
          isMain: true,
          isNoodle: false,
          isMeatball: false,
          entryProgress: 0,
          floatPhase: 0,
          tentacles: createTentacles(),
          eyeBlink: 0,
        },
      }) as Particle,
    );

    // Add some floating meatballs
    const meatballCount = randomInt(3, 5);
    for (let i = 0; i < meatballCount; i++) {
      particles.push(
        createParticle({
          x: random(canvas.width * 0.2, canvas.width * 0.8),
          y: random(-100, -50),
          vx: random(-30, 30),
          vy: random(50, 100),
          life: 1,
          maxLife: 4,
          size: random(20, 35),
          color: MEATBALL_COLOR,
          rotation: random(0, Math.PI * 2),
          rotationSpeed: random(-2, 2),
          alpha: 0,
          custom: {
            isMain: false,
            isNoodle: false,
            isMeatball: true,
            entryProgress: 0,
            floatPhase: random(0, Math.PI * 2),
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
    const centerY = canvas ? canvas.height / 2 : 400;

    for (const p of particles) {
      const particle = p as MonsterParticle;

      if (particle.custom.isMain) {
        // Main monster entrance and floating
        particle.custom.floatPhase += deltaTime * 2;

        if (particle.custom.entryProgress < 1) {
          // Entrance animation
          particle.custom.entryProgress += deltaTime * 0.8;
          const progress = easeOutCubic(
            Math.min(1, particle.custom.entryProgress),
          );
          particle.y = -150 + (centerY - -150) * progress;
          particle.alpha = progress;
        } else {
          // Floating animation
          particle.y = centerY + Math.sin(particle.custom.floatPhase) * 20;
          particle.x += Math.sin(particle.custom.floatPhase * 0.7) * 0.5;

          // Eye blink
          particle.custom.eyeBlink += deltaTime;
          if (particle.custom.eyeBlink > 3 && particle.custom.eyeBlink < 3.2) {
            // Blinking
          } else if (particle.custom.eyeBlink > 3.2) {
            particle.custom.eyeBlink = 0;
          }
        }

        // Exit fade
        if (elapsed > 4000) {
          particle.alpha = Math.max(0, 1 - (elapsed - 4000) / 1000);
        }
      } else if (particle.custom.isMeatball) {
        // Meatball floating
        particle.custom.floatPhase += deltaTime * 3;

        // Entrance
        if (particle.custom.entryProgress < 1) {
          particle.custom.entryProgress += deltaTime;
          particle.alpha = easeInOutCubic(
            Math.min(1, particle.custom.entryProgress),
          );
        }

        // Float down and wobble
        particle.y += particle.vy * deltaTime;
        particle.x += Math.sin(particle.custom.floatPhase) * 30 * deltaTime;
        particle.rotation += particle.rotationSpeed * deltaTime;

        // Slow down
        particle.vy *= 0.995;

        // Exit fade
        if (elapsed > 4000) {
          particle.alpha = Math.max(0, 1 - (elapsed - 4000) / 1000);
        }
      }

      // Keep particles that are still visible
      if (particle.alpha > 0) {
        livingParticles.push(particle);
      }
    }

    return livingParticles;
  },

  render(ctx: CanvasRenderingContext2D, p: Particle): void {
    const particle = p as MonsterParticle;

    if (particle.custom.isMain) {
      renderMonster(ctx, particle);
    } else if (particle.custom.isMeatball) {
      renderMeatball(ctx, particle);
    }
  },

  renderBackground(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    elapsed: number,
  ): void {
    // Subtle divine glow
    const fadeIn = Math.min(1, elapsed / 1000);
    const fadeOut =
      elapsed > 4000 ? Math.max(0, 1 - (elapsed - 4000) / 1000) : 1;
    const alpha = fadeIn * fadeOut * 0.1;

    const gradient = ctx.createRadialGradient(
      canvas.width / 2,
      canvas.height / 2,
      0,
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.5,
    );
    gradient.addColorStop(0, `rgba(255, 223, 186, ${alpha})`);
    gradient.addColorStop(1, "rgba(255, 223, 186, 0)");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  },
};

/**
 * Render the main spaghetti monster
 */
function renderMonster(
  ctx: CanvasRenderingContext2D,
  particle: MonsterParticle,
): void {
  const { x, y, size, custom } = particle;
  const tentacles = custom.tentacles || [];
  const time = performance.now() / 1000;

  ctx.save();

  // Draw tentacles (noodles) first
  for (const tentacle of tentacles) {
    drawNoodle(ctx, x, y, tentacle, time, size);
  }

  // Draw main body (ball of spaghetti)
  const bodyGradient = ctx.createRadialGradient(
    x - size * 0.2,
    y - size * 0.2,
    0,
    x,
    y,
    size,
  );
  bodyGradient.addColorStop(0, "#fff8dc"); // Light pasta
  bodyGradient.addColorStop(0.5, PASTA_COLOR);
  bodyGradient.addColorStop(1, "#d4a574"); // Darker edge

  ctx.beginPath();
  ctx.arc(x, y, size * 0.8, 0, Math.PI * 2);
  ctx.fillStyle = bodyGradient;
  ctx.fill();

  // Draw pasta texture (swirly lines)
  ctx.strokeStyle = "#d4a574";
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + time * 0.5;
    const r = size * 0.5;
    ctx.beginPath();
    ctx.arc(
      x + Math.cos(angle) * r * 0.3,
      y + Math.sin(angle) * r * 0.3,
      r * 0.4,
      angle,
      angle + Math.PI,
    );
    ctx.stroke();
  }

  // Draw meatball eyes
  const eyeSize = size * 0.2;
  const eyeOffset = size * 0.25;
  const blinkAmount = custom.eyeBlink > 3 && custom.eyeBlink < 3.2 ? 0.1 : 1;

  // Left eye
  drawEye(ctx, x - eyeOffset, y - size * 0.1, eyeSize, blinkAmount, time);
  // Right eye
  drawEye(ctx, x + eyeOffset, y - size * 0.1, eyeSize, blinkAmount, time);

  ctx.restore();
}

/**
 * Draw a noodle tentacle
 */
function drawNoodle(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  tentacle: NoodleTentacle,
  time: number,
  bodySize: number,
): void {
  const {
    baseAngle,
    length,
    segments,
    wiggleSpeed,
    wiggleAmount,
    wiggleOffset,
  } = tentacle;

  ctx.beginPath();
  ctx.strokeStyle = PASTA_COLOR;
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Start from body edge
  let px = startX + Math.cos(baseAngle) * bodySize * 0.7;
  let py = startY + Math.sin(baseAngle) * bodySize * 0.7;
  ctx.moveTo(px, py);

  // Draw segments with wiggle
  const segmentLength = length / segments;
  let currentAngle = baseAngle;

  for (let i = 1; i <= segments; i++) {
    // Add wiggle to angle
    const wiggle =
      Math.sin(time * wiggleSpeed + wiggleOffset + i * 0.5) * wiggleAmount;
    currentAngle =
      baseAngle +
      wiggle +
      (i / segments) * 0.3 * Math.sign(Math.sin(baseAngle));

    px += Math.cos(currentAngle) * segmentLength;
    py += Math.sin(currentAngle) * segmentLength;

    ctx.lineTo(px, py);
  }

  ctx.stroke();

  // Add sauce spots
  if (Math.random() > 0.7) {
    ctx.fillStyle = SAUCE_COLOR;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draw an eye (meatball with pupil)
 */
function drawEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  blink: number,
  time: number,
): void {
  // Meatball (white of eye)
  const eyeGradient = ctx.createRadialGradient(
    x - size * 0.2,
    y - size * 0.2,
    0,
    x,
    y,
    size,
  );
  eyeGradient.addColorStop(0, "#ffffff");
  eyeGradient.addColorStop(0.8, "#f0f0f0");
  eyeGradient.addColorStop(1, "#cccccc");

  ctx.beginPath();
  ctx.ellipse(x, y, size, size * blink, 0, 0, Math.PI * 2);
  ctx.fillStyle = eyeGradient;
  ctx.fill();
  ctx.strokeStyle = "#999999";
  ctx.lineWidth = 1;
  ctx.stroke();

  if (blink > 0.5) {
    // Pupil
    const pupilOffset = Math.sin(time) * 2;
    ctx.beginPath();
    ctx.arc(x + pupilOffset, y, size * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = "#333333";
    ctx.fill();

    // Highlight
    ctx.beginPath();
    ctx.arc(
      x + pupilOffset - size * 0.15,
      y - size * 0.15,
      size * 0.15,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  }
}

/**
 * Render a floating meatball
 */
function renderMeatball(
  ctx: CanvasRenderingContext2D,
  particle: MonsterParticle,
): void {
  const { x, y, size, rotation } = particle;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);

  // Meatball gradient
  const gradient = ctx.createRadialGradient(
    -size * 0.2,
    -size * 0.2,
    0,
    0,
    0,
    size,
  );
  gradient.addColorStop(0, "#a0522d");
  gradient.addColorStop(0.7, MEATBALL_COLOR);
  gradient.addColorStop(1, "#5c3317");

  ctx.beginPath();
  ctx.arc(0, 0, size, 0, Math.PI * 2);
  ctx.fillStyle = gradient;
  ctx.fill();

  // Sauce drip
  ctx.fillStyle = SAUCE_COLOR;
  ctx.beginPath();
  ctx.ellipse(
    size * 0.3,
    -size * 0.2,
    size * 0.3,
    size * 0.15,
    0.3,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  ctx.restore();
}
