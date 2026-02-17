// Spectacular Fireworks effect (F028)
// Psychology-driven design: anticipation/payoff, perceived scale, variety, grand finale

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  randomPick,
  applyGravity,
  applyFriction,
  updatePosition,
  updateLife,
} from "./particleSystem";

// =============================================================================
// TYPES
// =============================================================================

type FireworkType =
  | "chrysanthemum" // Classic spherical burst
  | "willow" // Long drooping trails (gold)
  | "ring" // Expanding circle
  | "palm" // Upward burst that arcs and falls
  | "crossette" // Splits into secondary bursts
  | "kamuro"; // Gold shower falling slowly

type ParticleRole =
  | "rocket" // Rising rocket
  | "rocketSpark" // Sparks from rocket trail
  | "explosion" // Main explosion particle
  | "secondary"; // Secondary burst particle (from crossette)

interface ColorPalette {
  primary: string;
  secondary: string;
  core: string;
  hue: number;
}

interface TrailPosition {
  x: number;
  y: number;
  alpha: number;
}

interface FireworkParticle extends Particle {
  custom: {
    role: ParticleRole;
    fireworkType?: FireworkType;
    hasExploded: boolean;
    targetY?: number;
    trailPositions: TrailPosition[];
    wobble: number;
    hue: number;
    initialSpeed: number;
    splitTime?: number;
    splitDone?: boolean;
    palette?: ColorPalette;
  };
}

// =============================================================================
// COLOR PALETTES
// =============================================================================

const PALETTES: ColorPalette[] = [
  // Warm (celebratory)
  { primary: "#ff4444", secondary: "#ffaa00", core: "#ffffff", hue: 0 },
  { primary: "#ff8800", secondary: "#ffdd00", core: "#ffffff", hue: 30 },
  { primary: "#ff0066", secondary: "#ff6699", core: "#ffffff", hue: 340 },
  { primary: "#ffcc00", secondary: "#ffff44", core: "#ffffff", hue: 50 },

  // Cool (magical contrast)
  { primary: "#00ccff", secondary: "#0066ff", core: "#ffffff", hue: 195 },
  { primary: "#00ff88", secondary: "#00ffcc", core: "#ffffff", hue: 155 },
  { primary: "#aa66ff", secondary: "#ff66aa", core: "#ffffff", hue: 270 },

  // Special
  { primary: "#ffd700", secondary: "#ffaa00", core: "#ffffff", hue: 45 }, // Gold
  { primary: "#ffffff", secondary: "#aaddff", core: "#ffffff", hue: 210 }, // Silver/white
];

// Gold palette for willow and kamuro
const GOLD_PALETTE: ColorPalette = {
  primary: "#ffd700",
  secondary: "#ffaa00",
  core: "#ffffff",
  hue: 45,
};

// =============================================================================
// EXPLOSION CREATORS
// =============================================================================

function createExplosionParticle(
  x: number,
  y: number,
  vx: number,
  vy: number,
  size: number,
  palette: ColorPalette,
  maxLife: number,
  fireworkType: FireworkType,
  splitTime?: number,
): Particle {
  return createParticle({
    x,
    y,
    vx,
    vy,
    life: 1,
    maxLife,
    size,
    color: palette.primary,
    rotation: 0,
    rotationSpeed: random(-3, 3),
    alpha: 1,
    custom: {
      role: "explosion" as ParticleRole,
      fireworkType,
      hasExploded: true,
      trailPositions: [],
      wobble: 0,
      hue: palette.hue,
      initialSpeed: Math.sqrt(vx * vx + vy * vy),
      splitTime,
      splitDone: false,
      palette,
    },
  }) as Particle;
}

function createChrysanthemum(
  x: number,
  y: number,
  palette: ColorPalette,
  particles: Particle[],
): void {
  const count = randomInt(150, 200);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + random(-0.15, 0.15);
    const speed = random(180, 380);
    const size = random(2, 4);

    particles.push(
      createExplosionParticle(
        x,
        y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        size,
        palette,
        random(1.5, 2.5),
        "chrysanthemum",
      ),
    );
  }
}

function createWillow(
  x: number,
  y: number,
  _palette: ColorPalette,
  particles: Particle[],
): void {
  const count = randomInt(80, 120);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const speed = random(80, 180);

    particles.push(
      createExplosionParticle(
        x,
        y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed - 40,
        random(1.5, 3),
        GOLD_PALETTE,
        random(2.5, 4),
        "willow",
      ),
    );
  }
}

function createRing(
  x: number,
  y: number,
  palette: ColorPalette,
  particles: Particle[],
): void {
  const count = randomInt(60, 80);
  const radius = random(150, 280);
  const expandTime = 0.5;

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const speed = radius / expandTime;

    particles.push(
      createExplosionParticle(
        x,
        y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        random(3, 5),
        palette,
        random(0.8, 1.3),
        "ring",
      ),
    );
  }
}

function createPalm(
  x: number,
  y: number,
  palette: ColorPalette,
  particles: Particle[],
): void {
  const count = randomInt(100, 150);

  for (let i = 0; i < count; i++) {
    // Upward cone with some spread
    const angle = random(-Math.PI * 0.4, Math.PI * 0.4) - Math.PI / 2;
    const speed = random(220, 420);

    particles.push(
      createExplosionParticle(
        x,
        y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        random(2, 4),
        palette,
        random(2, 3),
        "palm",
      ),
    );
  }
}

function createCrossette(
  x: number,
  y: number,
  palette: ColorPalette,
  particles: Particle[],
): void {
  const count = randomInt(20, 30);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const speed = random(180, 280);

    particles.push(
      createExplosionParticle(
        x,
        y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        random(4, 6),
        palette,
        random(1.0, 1.5),
        "crossette",
        random(0.25, 0.45),
      ),
    );
  }
}

function createKamuro(
  x: number,
  y: number,
  _palette: ColorPalette,
  particles: Particle[],
): void {
  const count = randomInt(120, 180);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + random(-0.1, 0.1);
    const speed = random(100, 250);

    particles.push(
      createExplosionParticle(
        x,
        y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        random(2, 4),
        GOLD_PALETTE,
        random(2.5, 4.5),
        "kamuro",
      ),
    );
  }
}

function createSecondaryBurst(
  x: number,
  y: number,
  palette: ColorPalette,
  particles: Particle[],
): void {
  const count = randomInt(8, 15);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + random(-0.2, 0.2);
    const speed = random(80, 150);

    const particle = createParticle({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      maxLife: random(0.4, 0.8),
      size: random(1.5, 3),
      color: palette.secondary,
      rotation: 0,
      rotationSpeed: 0,
      alpha: 1,
      custom: {
        role: "secondary" as ParticleRole,
        hasExploded: true,
        trailPositions: [],
        wobble: 0,
        hue: palette.hue,
        initialSpeed: speed,
        palette,
      },
    }) as Particle;

    particles.push(particle);
  }
}

// Random explosion type selector with weighted distribution
function createExplosion(x: number, y: number, particles: Particle[]): void {
  const palette = randomPick(PALETTES);
  const roll = Math.random();

  // Weighted distribution for variety
  if (roll < 0.35) {
    createChrysanthemum(x, y, palette, particles);
  } else if (roll < 0.5) {
    createWillow(x, y, palette, particles);
  } else if (roll < 0.65) {
    createRing(x, y, palette, particles);
  } else if (roll < 0.8) {
    createPalm(x, y, palette, particles);
  } else if (roll < 0.9) {
    createCrossette(x, y, palette, particles);
  } else {
    createKamuro(x, y, palette, particles);
  }
}

// =============================================================================
// ROCKET CREATION
// =============================================================================

function createRocket(
  canvas: HTMLCanvasElement,
  staggeredDelay: number = 0,
): Particle {
  const x = random(canvas.width * 0.15, canvas.width * 0.85);
  const targetY = random(canvas.height * 0.1, canvas.height * 0.45);
  const startY = canvas.height + 20;
  const speed = random(420, 620);

  return createParticle({
    x,
    y: startY + staggeredDelay * speed, // Stagger start position
    vx: random(-25, 25),
    vy: -speed,
    life: 1,
    maxLife: (startY - targetY) / speed + staggeredDelay,
    size: 5,
    color: "#ffcc44",
    rotation: 0,
    rotationSpeed: 0,
    alpha: 1,
    custom: {
      role: "rocket" as ParticleRole,
      hasExploded: false,
      targetY: targetY,
      trailPositions: [],
      wobble: 0,
      hue: 45,
      initialSpeed: speed,
    },
  }) as Particle;
}

function createRocketSpark(rocket: FireworkParticle): Particle {
  return createParticle({
    x: rocket.x + random(-4, 4),
    y: rocket.y + random(8, 18),
    vx: rocket.vx * 0.2 + random(-60, 60),
    vy: random(30, 100),
    life: 1,
    maxLife: random(0.15, 0.35),
    size: random(1, 3),
    color: randomPick(["#ffcc44", "#ff8800", "#ffff88"]),
    rotation: 0,
    rotationSpeed: 0,
    alpha: 1,
    custom: {
      role: "rocketSpark" as ParticleRole,
      hasExploded: false,
      trailPositions: [],
      wobble: 0,
      hue: 45,
      initialSpeed: 0,
    },
  }) as Particle;
}

// =============================================================================
// RENDERING HELPERS
// =============================================================================

function renderWithBloom(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  coreColor: string,
  intensity: number = 1,
): void {
  // Layer 1: Large soft outer glow
  const glow1 = ctx.createRadialGradient(x, y, 0, x, y, size * 5);
  glow1.addColorStop(0, color + "30");
  glow1.addColorStop(0.5, color + "10");
  glow1.addColorStop(1, "transparent");
  ctx.fillStyle = glow1;
  ctx.beginPath();
  ctx.arc(x, y, size * 5, 0, Math.PI * 2);
  ctx.fill();

  // Layer 2: Medium glow
  const glow2 = ctx.createRadialGradient(x, y, 0, x, y, size * 2.5);
  glow2.addColorStop(0, color + "70");
  glow2.addColorStop(0.4, color + "40");
  glow2.addColorStop(1, "transparent");
  ctx.fillStyle = glow2;
  ctx.beginPath();
  ctx.arc(x, y, size * 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Layer 3: Bright inner glow
  const glow3 = ctx.createRadialGradient(x, y, 0, x, y, size * 1.3);
  glow3.addColorStop(0, coreColor);
  glow3.addColorStop(0.3, color);
  glow3.addColorStop(1, color + "00");
  ctx.globalAlpha = intensity;
  ctx.fillStyle = glow3;
  ctx.beginPath();
  ctx.arc(x, y, size * 1.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function renderTrail(
  ctx: CanvasRenderingContext2D,
  positions: TrailPosition[],
  color: string,
  baseSize: number,
): void {
  if (positions.length < 2) return;

  for (let i = 1; i < positions.length; i++) {
    const pos = positions[i];
    if (!pos) continue;

    const progress = i / positions.length;
    const size = baseSize * (1 - progress * 0.8);
    const alpha = pos.alpha * (1 - progress * 0.7);

    if (alpha < 0.02) continue;

    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, Math.max(0.5, size), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function renderRocket(
  ctx: CanvasRenderingContext2D,
  particle: FireworkParticle,
): void {
  const { x, y, custom } = particle;

  // Apply wobble
  const wobbleX = Math.sin(custom.wobble * 20) * custom.wobble * 3;

  // Engine glow (large, soft)
  const engineGlow = ctx.createRadialGradient(
    x + wobbleX,
    y + 8,
    0,
    x + wobbleX,
    y + 8,
    35,
  );
  engineGlow.addColorStop(0, "#ffaa00");
  engineGlow.addColorStop(0.3, "#ff660088");
  engineGlow.addColorStop(0.6, "#ff220044");
  engineGlow.addColorStop(1, "transparent");
  ctx.fillStyle = engineGlow;
  ctx.beginPath();
  ctx.arc(x + wobbleX, y + 8, 35, 0, Math.PI * 2);
  ctx.fill();

  // Outer flame (orange ellipse pointing down)
  ctx.save();
  ctx.translate(x + wobbleX, y);
  ctx.scale(1, 2.5);
  ctx.beginPath();
  ctx.arc(0, 4, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#ff8800";
  ctx.fill();
  ctx.restore();

  // Inner flame (yellow)
  ctx.save();
  ctx.translate(x + wobbleX, y);
  ctx.scale(1, 2);
  ctx.beginPath();
  ctx.arc(0, 2, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#ffcc00";
  ctx.fill();
  ctx.restore();

  // Core (white hot)
  ctx.beginPath();
  ctx.arc(x + wobbleX, y, 3, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
}

function renderRocketSpark(
  ctx: CanvasRenderingContext2D,
  particle: FireworkParticle,
): void {
  const { x, y, size, color, life } = particle;

  ctx.globalAlpha = life;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;
}

function renderExplosionParticle(
  ctx: CanvasRenderingContext2D,
  particle: FireworkParticle,
): void {
  const { x, y, size, color, life, custom } = particle;

  // Render trail first (behind particle)
  if (custom.trailPositions.length > 0) {
    renderTrail(ctx, custom.trailPositions, color, size * 0.7);
  }

  // Fade based on life
  const fadeIntensity = Math.min(1, life * 1.5);

  // Different rendering based on firework type
  const coreColor = custom.palette?.core || "#ffffff";

  if (custom.fireworkType === "ring") {
    // Ring particles are brighter, no bloom needed
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = coreColor;
    ctx.fill();

    const glow = ctx.createRadialGradient(x, y, 0, x, y, size * 2);
    glow.addColorStop(0, color);
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, size * 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Standard bloom rendering
    renderWithBloom(ctx, x, y, size, color, coreColor, fadeIntensity);
  }
}

function renderSecondaryParticle(
  ctx: CanvasRenderingContext2D,
  particle: FireworkParticle,
): void {
  const { x, y, size, color, life } = particle;

  ctx.globalAlpha = life;

  // Simple bright particle
  const glow = ctx.createRadialGradient(x, y, 0, x, y, size * 2);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(0.3, color);
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, size * 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 1;
}

// =============================================================================
// TIMING HELPERS
// =============================================================================

function getSpawnRate(elapsed: number, duration: number): number {
  const progress = elapsed / duration;

  if (progress < 0.55) {
    // Normal rate: ~1 rocket per second
    return 1.0;
  } else if (progress < 0.8) {
    // Build-up: 2-4 rockets per second
    const buildupProgress = (progress - 0.55) / 0.25;
    return 2.0 + buildupProgress * 2.5;
  } else {
    // Finale: 4-6 rockets per second
    return 5.0;
  }
}

// =============================================================================
// MAIN EFFECT DEFINITION
// =============================================================================

export const fireworksEffect: EffectDefinition = {
  name: "fireworks",
  duration: 5000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const rocketCount = randomInt(3, 5);

    // Create initial rockets with staggered timing
    for (let i = 0; i < rocketCount; i++) {
      particles.push(createRocket(canvas, i * 0.15));
    }

    return particles;
  },

  update(
    particles: Particle[],
    deltaTime: number,
    elapsed: number,
  ): Particle[] {
    const newParticles: Particle[] = [];
    const canvas = document.querySelector("canvas");

    for (const p of particles) {
      const particle = p as FireworkParticle;
      const { custom } = particle;

      // Update position
      updatePosition(particle, deltaTime);

      if (custom.role === "rocket") {
        // Rocket physics
        applyGravity(particle, 80, deltaTime);

        // Increase wobble as rocket rises (anticipation)
        custom.wobble += deltaTime * 0.8;

        // Spawn rocket sparks (3-5 per frame at 60fps)
        if (Math.random() < 0.5) {
          const sparkCount = randomInt(2, 4);
          for (let i = 0; i < sparkCount; i++) {
            newParticles.push(createRocketSpark(particle));
          }
        }

        // Check if rocket should explode (reached target height)
        if (
          custom.targetY &&
          particle.y <= custom.targetY &&
          !custom.hasExploded
        ) {
          custom.hasExploded = true;
          createExplosion(particle.x, particle.y, newParticles);
          continue; // Remove rocket
        }

        newParticles.push(particle);
      } else if (custom.role === "rocketSpark") {
        // Rocket spark physics
        applyGravity(particle, 200, deltaTime);
        updateLife(particle, deltaTime);

        if (particle.life > 0) {
          newParticles.push(particle);
        }
      } else if (custom.role === "explosion") {
        // Explosion particle physics - varies by type
        const fireworkType = custom.fireworkType;

        // Store trail position
        custom.trailPositions.unshift({
          x: particle.x,
          y: particle.y,
          alpha: particle.life,
        });
        if (custom.trailPositions.length > 18) {
          custom.trailPositions.pop();
        }
        // Fade trail
        for (const pos of custom.trailPositions) {
          pos.alpha *= 0.92;
        }

        // Type-specific physics
        if (fireworkType === "willow" || fireworkType === "kamuro") {
          // Heavy gravity for drooping effect
          applyGravity(particle, 280, deltaTime);
          applyFriction(particle, 0.97, deltaTime);
        } else if (fireworkType === "palm") {
          // Heavy gravity for falling effect
          applyGravity(particle, 320, deltaTime);
          applyFriction(particle, 0.98, deltaTime);
        } else if (fireworkType === "ring") {
          // Minimal gravity, quick friction to stop
          applyGravity(particle, 50, deltaTime);
          applyFriction(particle, 0.92, deltaTime);
        } else if (fireworkType === "crossette") {
          applyGravity(particle, 180, deltaTime);
          applyFriction(particle, 0.98, deltaTime);

          // Check for split
          if (
            custom.splitTime &&
            !custom.splitDone &&
            particle.life < 1 - custom.splitTime / particle.maxLife
          ) {
            custom.splitDone = true;
            if (custom.palette) {
              createSecondaryBurst(
                particle.x,
                particle.y,
                custom.palette,
                newParticles,
              );
            }
          }
        } else {
          // Chrysanthemum - standard physics
          applyGravity(particle, 180, deltaTime);
          applyFriction(particle, 0.98, deltaTime);
        }

        updateLife(particle, deltaTime);

        if (particle.life > 0) {
          newParticles.push(particle);
        }
      } else if (custom.role === "secondary") {
        // Secondary burst particles
        applyGravity(particle, 250, deltaTime);
        applyFriction(particle, 0.95, deltaTime);
        updateLife(particle, deltaTime);

        if (particle.life > 0) {
          newParticles.push(particle);
        }
      }
    }

    // Spawn new rockets based on timing
    if (canvas && elapsed < this.duration * 0.9) {
      const spawnRate = getSpawnRate(elapsed, this.duration);
      const spawnChance = spawnRate * deltaTime;

      if (Math.random() < spawnChance) {
        newParticles.push(createRocket(canvas));
      }

      // Grand finale: extra rockets
      if (elapsed > this.duration * 0.75 && Math.random() < spawnChance * 0.5) {
        newParticles.push(createRocket(canvas));
      }
    }

    return newParticles;
  },

  render(ctx: CanvasRenderingContext2D, p: Particle): void {
    const particle = p as FireworkParticle;

    ctx.save();
    ctx.globalCompositeOperation = "lighter"; // Additive blending for glow

    switch (particle.custom.role) {
      case "rocket":
        renderRocket(ctx, particle);
        break;
      case "rocketSpark":
        renderRocketSpark(ctx, particle);
        break;
      case "explosion":
        renderExplosionParticle(ctx, particle);
        break;
      case "secondary":
        renderSecondaryParticle(ctx, particle);
        break;
    }

    ctx.restore();
  },
};
