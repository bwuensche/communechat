// "This is Sparta" epic visual effect (F028)
// Dramatic kick sequence with silhouettes, shockwaves, falling victim, and text explosion

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  easeOutCubic,
  easeInOutCubic,
} from "./particleSystem";

// =============================================================================
// COLOR PALETTE
// =============================================================================

const SPARTAN_BRONZE = "#CD7F32";
const SPARTAN_GOLD = "#FFD700";
const BLOOD_RED = "#8B0000";
const PIT_BLACK = "#0A0A0A";
const DUST_TAN = "#D2B48C";
const EMBER_ORANGE = "#FF4500";
const SILHOUETTE_BLACK = "#1A1A1A";

// =============================================================================
// TYPES
// =============================================================================

type SpartaParticleType =
  | "warrior"
  | "victim"
  | "shockwave"
  | "speedLine"
  | "debris"
  | "ember"
  | "spark"
  | "text";

interface SpartaParticle extends Particle {
  custom: {
    type: SpartaParticleType;
    phase: number;
    progress: number;
    // Warrior/victim specific
    rotation?: number;
    scale?: number;
    // Shockwave specific
    radius?: number;
    maxRadius?: number;
    // Speed line specific
    angle?: number;
    length?: number;
    // Debris specific
    trail?: Array<{ x: number; y: number; alpha: number }>;
    gravity?: number;
    // Text specific
    textScale?: number;
    textGlow?: number;
  };
}

// =============================================================================
// PHASE TIMING (5000ms total)
// =============================================================================

const PHASE = {
  TENSION_START: 0,
  TENSION_END: 800,
  KICK_START: 800,
  KICK_END: 1200,
  FALL_START: 1200,
  FALL_END: 2800,
  TEXT_START: 2800,
  TEXT_END: 4200,
  AFTERMATH_START: 4200,
  AFTERMATH_END: 5000,
};

// Screen shake state (module-level for access in renderBackground)
let shakeOffsetX = 0;
let shakeOffsetY = 0;

// =============================================================================
// INITIALIZATION
// =============================================================================

export const spartaEffect: EffectDefinition = {
  name: "sparta",
  duration: 5000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;

    // Reset shake
    shakeOffsetX = 0;
    shakeOffsetY = 0;

    // Warrior silhouette (kick pose)
    particles.push(
      createParticle({
        x: centerX - 100,
        y: centerY + 50,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 5,
        size: 150,
        color: SILHOUETTE_BLACK,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "warrior",
          phase: 0,
          progress: 0,
          rotation: 0,
          scale: 1,
        },
      }) as Particle,
    );

    // Victim silhouette (being kicked)
    particles.push(
      createParticle({
        x: centerX + 80,
        y: centerY + 50,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 5,
        size: 120,
        color: SILHOUETTE_BLACK,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "victim",
          phase: 0,
          progress: 0,
          rotation: 0,
          scale: 1,
        },
      }) as Particle,
    );

    // Initial dust particles for atmosphere
    for (let i = 0; i < 30; i++) {
      particles.push(
        createParticle({
          x: random(0, canvas.width),
          y: random(0, canvas.height),
          vx: random(-20, 20),
          vy: random(-10, 10),
          life: 1,
          maxLife: 5,
          size: random(2, 6),
          color: DUST_TAN,
          rotation: 0,
          rotationSpeed: 0,
          alpha: random(0.1, 0.3),
          custom: {
            type: "debris",
            phase: 0,
            progress: 0,
            gravity: random(5, 15),
          },
        }) as Particle,
      );
    }

    // Text particle (invisible until phase 4)
    particles.push(
      createParticle({
        x: centerX,
        y: centerY,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 5,
        size: 72,
        color: SPARTAN_GOLD,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "text",
          phase: 0,
          progress: 0,
          textScale: 0,
          textGlow: 0,
        },
      }) as Particle,
    );

    return particles;
  },

  // =============================================================================
  // UPDATE
  // =============================================================================

  update(
    particles: Particle[],
    deltaTime: number,
    elapsed: number,
  ): Particle[] {
    const newParticles: Particle[] = [];
    const canvas = document.querySelector("canvas");
    const canvasWidth = canvas ? canvas.width : 1200;
    const canvasHeight = canvas ? canvas.height : 800;
    const centerX = canvasWidth / 2;
    const centerY = canvasHeight / 2;

    // Determine current phase
    let currentPhase: number;
    if (elapsed < PHASE.TENSION_END) currentPhase = 1;
    else if (elapsed < PHASE.KICK_END) currentPhase = 2;
    else if (elapsed < PHASE.FALL_END) currentPhase = 3;
    else if (elapsed < PHASE.TEXT_END) currentPhase = 4;
    else currentPhase = 5;

    // Screen shake during kick impact (Phase 2)
    if (currentPhase === 2) {
      const kickProgress =
        (elapsed - PHASE.KICK_START) / (PHASE.KICK_END - PHASE.KICK_START);
      const shakeIntensity = 20 * (1 - kickProgress);
      shakeOffsetX = (Math.random() - 0.5) * shakeIntensity;
      shakeOffsetY = (Math.random() - 0.5) * shakeIntensity;
    } else {
      // Decay shake
      shakeOffsetX *= 0.9;
      shakeOffsetY *= 0.9;
    }

    // Spawn shockwave at kick impact
    if (elapsed >= PHASE.KICK_START && elapsed < PHASE.KICK_START + 50) {
      const impactX = centerX + 40;
      const impactY = centerY + 20;

      // Main shockwave
      newParticles.push(
        createParticle({
          x: impactX,
          y: impactY,
          vx: 0,
          vy: 0,
          life: 1,
          maxLife: 0.6,
          size: 10,
          color: SPARTAN_BRONZE,
          rotation: 0,
          rotationSpeed: 0,
          alpha: 1,
          custom: {
            type: "shockwave",
            phase: currentPhase,
            progress: 0,
            radius: 10,
            maxRadius: 400,
          },
        }) as Particle,
      );

      // Speed lines burst
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2;
        newParticles.push(
          createParticle({
            x: impactX,
            y: impactY,
            vx: Math.cos(angle) * random(200, 400),
            vy: Math.sin(angle) * random(200, 400),
            life: 1,
            maxLife: 0.4,
            size: 3,
            color: SPARTAN_GOLD,
            rotation: angle,
            rotationSpeed: 0,
            alpha: 1,
            custom: {
              type: "speedLine",
              phase: currentPhase,
              progress: 0,
              angle: angle,
              length: random(80, 150),
            },
          }) as Particle,
        );
      }

      // Debris burst from impact
      for (let i = 0; i < 40; i++) {
        const angle = random(-Math.PI * 0.6, Math.PI * 0.4);
        const speed = random(150, 400);
        newParticles.push(
          createParticle({
            x: impactX + random(-20, 20),
            y: impactY + random(-20, 20),
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 100,
            life: 1,
            maxLife: random(1, 2),
            size: random(3, 8),
            color: randomInt(0, 1) === 0 ? DUST_TAN : BLOOD_RED,
            rotation: random(0, Math.PI * 2),
            rotationSpeed: random(-10, 10),
            alpha: 1,
            custom: {
              type: "debris",
              phase: currentPhase,
              progress: 0,
              gravity: random(400, 600),
              trail: [],
            },
          }) as Particle,
        );
      }
    }

    // Spawn sparks during text reveal
    if (currentPhase === 4 && Math.random() < 0.3) {
      const sparkX = centerX + random(-200, 200);
      const sparkY = centerY + random(-40, 40);
      newParticles.push(
        createParticle({
          x: sparkX,
          y: sparkY,
          vx: random(-100, 100),
          vy: random(-150, -50),
          life: 1,
          maxLife: random(0.3, 0.6),
          size: random(2, 5),
          color: SPARTAN_GOLD,
          rotation: 0,
          rotationSpeed: 0,
          alpha: 1,
          custom: {
            type: "spark",
            phase: currentPhase,
            progress: 0,
          },
        }) as Particle,
      );
    }

    // Spawn embers during aftermath
    if (currentPhase === 5 && Math.random() < 0.15) {
      newParticles.push(
        createParticle({
          x: random(canvasWidth * 0.2, canvasWidth * 0.8),
          y: canvasHeight + 10,
          vx: random(-20, 20),
          vy: random(-80, -40),
          life: 1,
          maxLife: random(1, 2),
          size: random(2, 5),
          color: EMBER_ORANGE,
          rotation: 0,
          rotationSpeed: 0,
          alpha: random(0.5, 1),
          custom: {
            type: "ember",
            phase: currentPhase,
            progress: 0,
          },
        }) as Particle,
      );
    }

    // Update particles
    for (const p of particles) {
      const particle = p as SpartaParticle;
      particle.custom.phase = currentPhase;

      if (particle.custom.type === "warrior") {
        updateWarrior(particle, elapsed, deltaTime);
        if (particle.alpha > 0) newParticles.push(particle);
      } else if (particle.custom.type === "victim") {
        updateVictim(particle, elapsed, deltaTime, canvasHeight, centerX);
        if (particle.alpha > 0) newParticles.push(particle);
      } else if (particle.custom.type === "shockwave") {
        updateShockwave(particle, deltaTime);
        if (particle.life > 0) newParticles.push(particle);
      } else if (particle.custom.type === "speedLine") {
        updateSpeedLine(particle, deltaTime);
        if (particle.life > 0 && particle.alpha > 0)
          newParticles.push(particle);
      } else if (particle.custom.type === "debris") {
        updateDebris(particle, deltaTime, canvasHeight);
        if (particle.life > 0 && particle.y < canvasHeight + 50) {
          newParticles.push(particle);
        }
      } else if (particle.custom.type === "spark") {
        updateSpark(particle, deltaTime);
        if (particle.life > 0) newParticles.push(particle);
      } else if (particle.custom.type === "ember") {
        updateEmber(particle, deltaTime);
        if (particle.life > 0 && particle.y > -20) newParticles.push(particle);
      } else if (particle.custom.type === "text") {
        updateText(particle, elapsed);
        newParticles.push(particle);
      }
    }

    return newParticles;
  },

  // =============================================================================
  // RENDER
  // =============================================================================

  render(ctx: CanvasRenderingContext2D, p: Particle): void {
    const particle = p as SpartaParticle;

    ctx.save();
    ctx.translate(shakeOffsetX, shakeOffsetY);

    switch (particle.custom.type) {
      case "warrior":
        renderWarrior(ctx, particle);
        break;
      case "victim":
        renderVictim(ctx, particle);
        break;
      case "shockwave":
        renderShockwave(ctx, particle);
        break;
      case "speedLine":
        renderSpeedLine(ctx, particle);
        break;
      case "debris":
        renderDebris(ctx, particle);
        break;
      case "spark":
        renderSpark(ctx, particle);
        break;
      case "ember":
        renderEmber(ctx, particle);
        break;
      case "text":
        renderText(ctx, particle);
        break;
    }

    ctx.restore();
  },

  // =============================================================================
  // RENDER BACKGROUND
  // =============================================================================

  renderBackground(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    elapsed: number,
  ): void {
    ctx.save();
    ctx.translate(shakeOffsetX, shakeOffsetY);

    // Determine current phase
    let currentPhase: number;
    if (elapsed < PHASE.TENSION_END) currentPhase = 1;
    else if (elapsed < PHASE.KICK_END) currentPhase = 2;
    else if (elapsed < PHASE.FALL_END) currentPhase = 3;
    else if (elapsed < PHASE.TEXT_END) currentPhase = 4;
    else currentPhase = 5;

    // Calculate overall fade
    const fadeIn = Math.min(1, elapsed / 300);
    const fadeOut =
      elapsed > 4500 ? Math.max(0, 1 - (elapsed - 4500) / 500) : 1;
    const alpha = fadeIn * fadeOut;

    // Vignette effect (darkens edges)
    const vignetteIntensity = currentPhase >= 2 ? 0.7 : 0.4;
    const vignetteGradient = ctx.createRadialGradient(
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.2,
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.8,
    );
    vignetteGradient.addColorStop(0, "transparent");
    vignetteGradient.addColorStop(
      1,
      `rgba(0, 0, 0, ${vignetteIntensity * alpha})`,
    );
    ctx.fillStyle = vignetteGradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Dark pit during fall phase
    if (currentPhase >= 3 && currentPhase <= 4) {
      const pitProgress =
        currentPhase === 3
          ? (elapsed - PHASE.FALL_START) / (PHASE.FALL_END - PHASE.FALL_START)
          : 1;
      const pitRadius =
        easeOutCubic(Math.min(1, pitProgress)) * canvas.height * 0.4;
      const pitX = canvas.width / 2;
      const pitY = canvas.height * 0.7;

      const pitGradient = ctx.createRadialGradient(
        pitX,
        pitY,
        0,
        pitX,
        pitY,
        pitRadius,
      );
      pitGradient.addColorStop(0, `rgba(10, 10, 10, ${0.9 * alpha})`);
      pitGradient.addColorStop(0.6, `rgba(10, 10, 10, ${0.5 * alpha})`);
      pitGradient.addColorStop(1, "transparent");
      ctx.fillStyle = pitGradient;
      ctx.beginPath();
      ctx.ellipse(pitX, pitY, pitRadius * 1.5, pitRadius, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Radial light rays behind text (phase 4+)
    if (currentPhase >= 4) {
      const textProgress =
        (elapsed - PHASE.TEXT_START) / (PHASE.TEXT_END - PHASE.TEXT_START);
      const rayAlpha = Math.min(1, textProgress * 2) * 0.3 * alpha;

      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.globalAlpha = rayAlpha;

      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2 + elapsed * 0.0002;
        ctx.save();
        ctx.rotate(angle);

        const rayGradient = ctx.createLinearGradient(
          0,
          0,
          canvas.width * 0.6,
          0,
        );
        rayGradient.addColorStop(0, SPARTAN_GOLD);
        rayGradient.addColorStop(1, "transparent");

        ctx.fillStyle = rayGradient;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(canvas.width * 0.6, -20);
        ctx.lineTo(canvas.width * 0.6, 20);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }

    // Screen pulse during tension phase
    if (currentPhase === 1) {
      const pulseProgress = (elapsed % 500) / 500;
      const pulseAlpha = Math.sin(pulseProgress * Math.PI) * 0.05 * alpha;
      ctx.fillStyle = `rgba(139, 0, 0, ${pulseAlpha})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.restore();
  },
};

// =============================================================================
// UPDATE FUNCTIONS
// =============================================================================

function updateWarrior(
  particle: SpartaParticle,
  elapsed: number,
  _deltaTime: number,
): void {
  const phase = particle.custom.phase;

  // Fade in during tension phase
  if (phase === 1) {
    const progress = elapsed / PHASE.TENSION_END;
    particle.alpha = easeOutCubic(progress);
  }
  // Kick motion during phase 2
  else if (phase === 2) {
    particle.alpha = 1;
    const kickProgress =
      (elapsed - PHASE.KICK_START) / (PHASE.KICK_END - PHASE.KICK_START);
    particle.custom.rotation = easeOutCubic(kickProgress) * 0.15;
  }
  // Stay visible during fall
  else if (phase === 3 || phase === 4) {
    particle.alpha = 1;
    particle.custom.rotation = 0.15;
  }
  // Fade out in aftermath
  else if (phase === 5) {
    const progress =
      (elapsed - PHASE.AFTERMATH_START) /
      (PHASE.AFTERMATH_END - PHASE.AFTERMATH_START);
    particle.alpha = 1 - easeOutCubic(progress);
  }
}

function updateVictim(
  particle: SpartaParticle,
  elapsed: number,
  _deltaTime: number,
  canvasHeight: number,
  centerX: number,
): void {
  const phase = particle.custom.phase;

  // Fade in during tension phase
  if (phase === 1) {
    const progress = elapsed / PHASE.TENSION_END;
    particle.alpha = easeOutCubic(progress);
  }
  // Launch backward during kick phase
  else if (phase === 2) {
    particle.alpha = 1;
    const kickProgress =
      (elapsed - PHASE.KICK_START) / (PHASE.KICK_END - PHASE.KICK_START);
    // Move victim back
    particle.x = centerX + 80 + easeOutCubic(kickProgress) * 100;
    particle.custom.rotation = -kickProgress * 0.5;
    particle.custom.scale = 1 - kickProgress * 0.1;
  }
  // Tumble into pit during fall phase
  else if (phase === 3) {
    particle.alpha = 1;
    const fallProgress =
      (elapsed - PHASE.FALL_START) / (PHASE.FALL_END - PHASE.FALL_START);
    const easedProgress = easeInOutCubic(fallProgress);

    // Fall trajectory - arc into pit
    particle.x = centerX + 180 + Math.sin(easedProgress * Math.PI * 0.5) * 50;
    particle.y = particle.y + canvasHeight * 0.5 * easedProgress * 0.15;

    // Tumbling rotation
    particle.custom.rotation = -0.5 - fallProgress * Math.PI * 2;

    // Shrink as falling away
    particle.custom.scale = 0.9 - easedProgress * 0.7;

    // Fade as falling
    particle.alpha = 1 - easedProgress * 0.8;
  }
  // Gone during text and aftermath
  else {
    particle.alpha = 0;
  }
}

function updateShockwave(particle: SpartaParticle, deltaTime: number): void {
  const expandSpeed = (particle.custom.maxRadius ?? 400) / particle.maxLife;
  particle.custom.radius =
    (particle.custom.radius ?? 10) + expandSpeed * deltaTime;
  particle.life -= deltaTime / particle.maxLife;
  particle.alpha = particle.life;
}

function updateSpeedLine(particle: SpartaParticle, deltaTime: number): void {
  particle.x += particle.vx * deltaTime;
  particle.y += particle.vy * deltaTime;
  particle.life -= deltaTime / particle.maxLife;
  particle.alpha = particle.life;
}

function updateDebris(
  particle: SpartaParticle,
  deltaTime: number,
  canvasHeight: number,
): void {
  // Store trail position
  if (particle.custom.trail) {
    particle.custom.trail.unshift({
      x: particle.x,
      y: particle.y,
      alpha: particle.alpha,
    });
    if (particle.custom.trail.length > 8) {
      particle.custom.trail.pop();
    }
    for (const pos of particle.custom.trail) {
      pos.alpha *= 0.85;
    }
  }

  particle.x += particle.vx * deltaTime;
  particle.y += particle.vy * deltaTime;
  particle.vy += (particle.custom.gravity ?? 400) * deltaTime;
  particle.rotation += particle.rotationSpeed * deltaTime;

  // Bounce off bottom
  if (particle.y > canvasHeight - 20) {
    particle.y = canvasHeight - 20;
    particle.vy *= -0.3;
    particle.vx *= 0.7;
  }

  particle.life -= deltaTime / particle.maxLife;
  particle.alpha = Math.max(0, particle.life);
}

function updateSpark(particle: SpartaParticle, deltaTime: number): void {
  particle.x += particle.vx * deltaTime;
  particle.y += particle.vy * deltaTime;
  particle.vy += 300 * deltaTime; // Gravity
  particle.life -= deltaTime / particle.maxLife;
  particle.alpha = particle.life;
}

function updateEmber(particle: SpartaParticle, deltaTime: number): void {
  particle.x += particle.vx * deltaTime;
  particle.y += particle.vy * deltaTime;
  particle.vx += (Math.random() - 0.5) * 50 * deltaTime; // Drift
  particle.life -= deltaTime / particle.maxLife;
  particle.alpha = particle.life * 0.8;
}

function updateText(particle: SpartaParticle, elapsed: number): void {
  if (elapsed < PHASE.TEXT_START) {
    particle.alpha = 0;
    return;
  }

  const textProgress =
    (elapsed - PHASE.TEXT_START) / (PHASE.TEXT_END - PHASE.TEXT_START);

  // Scale animation - overshoot then settle
  if (textProgress < 0.3) {
    // Slam in with overshoot
    const slamProgress = textProgress / 0.3;
    particle.custom.textScale = easeOutCubic(slamProgress) * 1.2;
    particle.alpha = easeOutCubic(slamProgress);
  } else if (textProgress < 0.5) {
    // Settle to normal size
    const settleProgress = (textProgress - 0.3) / 0.2;
    particle.custom.textScale = 1.2 - easeOutCubic(settleProgress) * 0.2;
    particle.alpha = 1;
  } else {
    particle.custom.textScale = 1;
    particle.alpha = 1;
  }

  // Glow pulse
  particle.custom.textGlow = 0.5 + Math.sin(elapsed * 0.01) * 0.3;

  // Fade out in aftermath
  if (elapsed > PHASE.AFTERMATH_START) {
    const fadeProgress =
      (elapsed - PHASE.AFTERMATH_START) /
      (PHASE.AFTERMATH_END - PHASE.AFTERMATH_START);
    particle.alpha = 1 - easeOutCubic(fadeProgress);
  }
}

// =============================================================================
// RENDER FUNCTIONS
// =============================================================================

function renderWarrior(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, size, alpha, custom } = particle;
  const scale = custom.scale ?? 1;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(custom.rotation ?? 0);
  ctx.scale(scale, scale);

  const s = size * 0.6;

  // Silhouette fill
  ctx.fillStyle = SILHOUETTE_BLACK;
  ctx.strokeStyle = SPARTAN_BRONZE;
  ctx.lineWidth = 3;

  // Head
  ctx.beginPath();
  ctx.arc(0, -s * 0.8, s * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Spartan helmet crest
  ctx.beginPath();
  ctx.moveTo(-s * 0.02, -s * 0.95);
  ctx.quadraticCurveTo(0, -s * 1.1, s * 0.12, -s * 0.95);
  ctx.quadraticCurveTo(s * 0.08, -s * 0.85, -s * 0.02, -s * 0.85);
  ctx.fill();
  ctx.stroke();

  // Body (torso leaning back for kick)
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.65);
  ctx.lineTo(-s * 0.15, -s * 0.2);
  ctx.lineTo(-s * 0.1, -s * 0.15);
  ctx.lineTo(s * 0.05, -s * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Back leg (planted)
  ctx.beginPath();
  ctx.moveTo(-s * 0.15, -s * 0.2);
  ctx.lineTo(-s * 0.35, s * 0.4);
  ctx.lineTo(-s * 0.3, s * 0.45);
  ctx.lineTo(-s * 0.1, -s * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Kick leg (extended forward with power)
  ctx.beginPath();
  ctx.moveTo(-s * 0.1, -s * 0.2);
  ctx.lineTo(s * 0.6, -s * 0.15);
  ctx.lineTo(s * 0.65, -s * 0.05);
  ctx.lineTo(-s * 0.05, -s * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Kick foot
  ctx.beginPath();
  ctx.ellipse(s * 0.7, -s * 0.1, s * 0.1, s * 0.06, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Back arm (thrust back)
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.55);
  ctx.lineTo(-s * 0.45, -s * 0.35);
  ctx.lineTo(-s * 0.42, -s * 0.28);
  ctx.lineTo(-s * 0.02, -s * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front arm (forward for balance)
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.55);
  ctx.lineTo(s * 0.25, -s * 0.5);
  ctx.lineTo(s * 0.28, -s * 0.42);
  ctx.lineTo(s * 0.02, -s * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cape flowing back
  ctx.beginPath();
  ctx.moveTo(-s * 0.05, -s * 0.65);
  ctx.quadraticCurveTo(-s * 0.4, -s * 0.5, -s * 0.5, -s * 0.2);
  ctx.quadraticCurveTo(-s * 0.55, 0, -s * 0.45, s * 0.2);
  ctx.lineTo(-s * 0.3, s * 0.1);
  ctx.quadraticCurveTo(-s * 0.35, -s * 0.1, -s * 0.25, -s * 0.4);
  ctx.quadraticCurveTo(-s * 0.15, -s * 0.55, 0, -s * 0.6);
  ctx.closePath();
  ctx.fillStyle = BLOOD_RED;
  ctx.fill();
  ctx.strokeStyle = "#660000";
  ctx.stroke();

  ctx.restore();
}

function renderVictim(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, size, alpha, custom } = particle;
  const scale = custom.scale ?? 1;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(custom.rotation ?? 0);
  ctx.scale(scale, scale);

  const s = size * 0.5;

  // Silhouette
  ctx.fillStyle = SILHOUETTE_BLACK;
  ctx.strokeStyle = "#444444";
  ctx.lineWidth = 2;

  // Head (tilted back from impact)
  ctx.beginPath();
  ctx.arc(s * 0.1, -s * 0.6, s * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Body (arched backward)
  ctx.beginPath();
  ctx.moveTo(s * 0.05, -s * 0.5);
  ctx.quadraticCurveTo(s * 0.15, -s * 0.2, 0, s * 0.1);
  ctx.lineTo(-s * 0.1, s * 0.05);
  ctx.quadraticCurveTo(0, -s * 0.25, -s * 0.05, -s * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Arms flailing
  ctx.beginPath();
  ctx.moveTo(s * 0.05, -s * 0.4);
  ctx.lineTo(s * 0.35, -s * 0.7);
  ctx.lineTo(s * 0.4, -s * 0.65);
  ctx.lineTo(s * 0.1, -s * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-s * 0.05, -s * 0.35);
  ctx.lineTo(-s * 0.3, -s * 0.55);
  ctx.lineTo(-s * 0.25, -s * 0.6);
  ctx.lineTo(-s * 0.02, -s * 0.38);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Legs
  ctx.beginPath();
  ctx.moveTo(0, s * 0.05);
  ctx.lineTo(s * 0.15, s * 0.5);
  ctx.lineTo(s * 0.25, s * 0.5);
  ctx.lineTo(s * 0.1, s * 0.02);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-s * 0.05, s * 0.08);
  ctx.lineTo(-s * 0.2, s * 0.55);
  ctx.lineTo(-s * 0.1, s * 0.58);
  ctx.lineTo(0, s * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function renderShockwave(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, alpha, custom } = particle;
  const radius = custom.radius ?? 10;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Outer ring
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = SPARTAN_GOLD;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Inner glow
  const gradient = ctx.createRadialGradient(x, y, radius * 0.8, x, y, radius);
  gradient.addColorStop(0, "transparent");
  gradient.addColorStop(0.8, `rgba(255, 215, 0, ${alpha * 0.3})`);
  gradient.addColorStop(1, `rgba(255, 215, 0, ${alpha * 0.1})`);
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.restore();
}

function renderSpeedLine(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, alpha, custom } = particle;
  const angle = custom.angle ?? 0;
  const length = (custom.length ?? 80) * alpha;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);

  const gradient = ctx.createLinearGradient(0, 0, length, 0);
  gradient.addColorStop(0, SPARTAN_GOLD);
  gradient.addColorStop(1, "transparent");

  ctx.strokeStyle = gradient;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(length, 0);
  ctx.stroke();

  ctx.restore();
}

function renderDebris(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, size, color, alpha, rotation, custom } = particle;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Render trail
  if (custom.trail && custom.trail.length > 0) {
    for (let i = 0; i < custom.trail.length; i++) {
      const pos = custom.trail[i];
      if (!pos) continue;
      const trailAlpha = pos.alpha * (1 - i / custom.trail.length);
      const trailSize = size * (1 - (i / custom.trail.length) * 0.5);

      ctx.globalAlpha = trailAlpha * 0.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, trailSize * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  }

  // Main debris
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rotation);

  ctx.beginPath();
  ctx.moveTo(-size * 0.5, -size * 0.3);
  ctx.lineTo(size * 0.3, -size * 0.5);
  ctx.lineTo(size * 0.5, size * 0.2);
  ctx.lineTo(-size * 0.2, size * 0.4);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  ctx.restore();
}

function renderSpark(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, size, alpha } = particle;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Glow
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, size * 3);
  gradient.addColorStop(0, SPARTAN_GOLD);
  gradient.addColorStop(0.5, `rgba(255, 215, 0, 0.5)`);
  gradient.addColorStop(1, "transparent");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, size * 3, 0, Math.PI * 2);
  ctx.fill();

  // Core
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  ctx.restore();
}

function renderEmber(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, size, alpha } = particle;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Glow
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, size * 4);
  gradient.addColorStop(0, EMBER_ORANGE);
  gradient.addColorStop(0.5, `rgba(255, 69, 0, 0.4)`);
  gradient.addColorStop(1, "transparent");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, size * 4, 0, Math.PI * 2);
  ctx.fill();

  // Core
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fillStyle = "#FFCC00";
  ctx.fill();

  ctx.restore();
}

function renderText(
  ctx: CanvasRenderingContext2D,
  particle: SpartaParticle,
): void {
  const { x, y, alpha, custom } = particle;
  const scale = custom.textScale ?? 1;
  const glow = custom.textGlow ?? 0.5;

  if (alpha <= 0) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  const text = "THIS IS SPARTA!";
  ctx.font = "bold 72px var(--font-display, Impact, sans-serif)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Outer glow layers
  ctx.shadowColor = SPARTAN_GOLD;
  ctx.shadowBlur = 40 * glow;
  ctx.fillStyle = SPARTAN_GOLD;
  ctx.fillText(text, 0, 0);

  ctx.shadowBlur = 20 * glow;
  ctx.fillText(text, 0, 0);

  // Metallic gradient
  const gradient = ctx.createLinearGradient(0, -36, 0, 36);
  gradient.addColorStop(0, "#FFE4B5");
  gradient.addColorStop(0.3, SPARTAN_GOLD);
  gradient.addColorStop(0.5, SPARTAN_BRONZE);
  gradient.addColorStop(0.7, SPARTAN_GOLD);
  gradient.addColorStop(1, "#8B4513");

  ctx.shadowBlur = 0;
  ctx.fillStyle = gradient;
  ctx.fillText(text, 0, 0);

  // Text outline
  ctx.strokeStyle = "#8B4513";
  ctx.lineWidth = 2;
  ctx.strokeText(text, 0, 0);

  ctx.restore();
}
