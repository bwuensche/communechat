// "Never Sleeps" horror visual effect inspired by The Ring (F028)
// White noise, spreading cracks, falling hair, and barely-visible emergence

import type { EffectDefinition, Particle } from "./particleSystem";
import { createParticle, random, randomInt } from "./particleSystem";

// =============================================================================
// COLOR PALETTE
// =============================================================================

const HORROR_BLACK = "#0A0A0A"; // Hair
const GHOST_PALE = "#E8E8E8"; // Face
const STATIC_WHITE = "#E8E8E8"; // Static pixels
const CRACK_WHITE = "#FFFFFF"; // Crack lines
const CRACK_GLOW = "#D8D8E8"; // Crack glow (blue tint)
const VIGNETTE_BLACK = "#000000"; // Edge darkness
const EYE_DARK = "#282828"; // Eye sockets

// =============================================================================
// TYPES
// =============================================================================

type NeverSleepsParticleType = "crackLine" | "hairStrand" | "face";

interface NeverSleepsParticle extends Particle {
  custom: {
    type: NeverSleepsParticleType;
    phase: number;

    // Crack specific
    crackId?: number;
    segmentIndex?: number;
    startX?: number;
    startY?: number;
    endX?: number;
    endY?: number;
    crackProgress?: number; // 0-1 growth animation
    branchLevel?: number; // 0 = main, 1 = first branch

    // Hair specific
    strandId?: number;
    length?: number;
    curvature?: number;
    wavePhase?: number;
    controlX?: number;
    controlY?: number;
    fallProgress?: number; // 0-1 falling animation

    // Face specific
    emergenceProgress?: number;
    eyeGlow?: number;
    scale?: number;
  };
}

// =============================================================================
// PHASE TIMING (6000ms total)
// =============================================================================

const PHASE = {
  STATIC_START: 0,
  STATIC_END: 1000,
  CRACKING_START: 1000,
  CRACKING_END: 2500,
  EMERGENCE_START: 2500,
  EMERGENCE_END: 4500,
  CLIMAX_START: 4500,
  CLIMAX_END: 5500,
  FADE_START: 5500,
  FADE_END: 6000,
};

// Screen shake state (module-level for access in renderBackground)
let shakeOffsetX = 0;
let shakeOffsetY = 0;

// Static noise frame counter for performance
let staticFrame = 0;

// =============================================================================
// INITIALIZATION
// =============================================================================

export const neversleepsEffect: EffectDefinition = {
  name: "neversleeps",
  duration: 6000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;

    // Reset state
    shakeOffsetX = 0;
    shakeOffsetY = 0;
    staticFrame = 0;

    // Create crack networks (3-5 networks)
    const numCracks = randomInt(3, 5);
    for (let crackId = 0; crackId < numCracks; crackId++) {
      const crackParticles = createCrackNetwork(
        crackId,
        centerX,
        centerY,
        canvas.width,
        canvas.height,
      );
      particles.push(...crackParticles);
    }

    // Create hair strands (180 strands for dense coverage)
    const numStrands = 180;
    for (let strandId = 0; strandId < numStrands; strandId++) {
      const startX = centerX + random(-180, 180);
      const startY = random(-80, centerY * 0.5);
      const length = random(canvas.height * 0.35, canvas.height * 0.75);
      const curvature = random(-60, 60);
      const wavePhase = random(0, Math.PI * 2);

      particles.push(
        createParticle({
          x: startX,
          y: startY,
          vx: 0,
          vy: 0,
          life: 1,
          maxLife: 6,
          size: random(2.8, 4.5),
          color: HORROR_BLACK,
          rotation: 0,
          rotationSpeed: 0,
          alpha: 0,
          custom: {
            type: "hairStrand",
            phase: 0,
            strandId,
            length,
            curvature,
            wavePhase,
            controlX: startX + curvature,
            controlY: startY + length * 0.5,
            fallProgress: 0,
          },
        }) as Particle,
      );
    }

    // Create face particle (single)
    particles.push(
      createParticle({
        x: centerX,
        y: centerY - 20,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 6,
        size: 180,
        color: GHOST_PALE,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "face",
          phase: 0,
          emergenceProgress: 0,
          eyeGlow: 0,
          scale: 0.4,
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

    // Determine current phase
    let currentPhase: number;
    if (elapsed < PHASE.STATIC_END) currentPhase = 1;
    else if (elapsed < PHASE.CRACKING_END) currentPhase = 2;
    else if (elapsed < PHASE.EMERGENCE_END) currentPhase = 3;
    else if (elapsed < PHASE.CLIMAX_END) currentPhase = 4;
    else currentPhase = 5;

    // Screen shake during climax (Phase 4)
    if (currentPhase === 4) {
      const climaxProgress =
        (elapsed - PHASE.CLIMAX_START) /
        (PHASE.CLIMAX_END - PHASE.CLIMAX_START);
      const shakeIntensity = 15 * (1 - climaxProgress * 0.5); // Reduce intensity over time
      shakeOffsetX = (Math.random() - 0.5) * shakeIntensity;
      shakeOffsetY = (Math.random() - 0.5) * shakeIntensity;
    } else {
      // Decay shake
      shakeOffsetX *= 0.85;
      shakeOffsetY *= 0.85;
    }

    // Update particles
    for (const p of particles) {
      const particle = p as NeverSleepsParticle;
      particle.custom.phase = currentPhase;

      if (particle.custom.type === "crackLine") {
        updateCrackLine(particle, elapsed);
        newParticles.push(particle);
      } else if (particle.custom.type === "hairStrand") {
        updateHairStrand(particle, elapsed);
        newParticles.push(particle);
      } else if (particle.custom.type === "face") {
        updateFace(particle, elapsed);
        newParticles.push(particle);
      }
    }

    return newParticles;
  },

  // =============================================================================
  // RENDER
  // =============================================================================

  render(ctx: CanvasRenderingContext2D, p: Particle): void {
    const particle = p as NeverSleepsParticle;

    ctx.save();
    ctx.translate(shakeOffsetX, shakeOffsetY);

    switch (particle.custom.type) {
      case "crackLine":
        renderCrackLine(ctx, particle);
        break;
      case "hairStrand":
        renderHairStrand(ctx, particle);
        break;
      case "face":
        renderFace(ctx, particle);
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
    if (elapsed < PHASE.STATIC_END) currentPhase = 1;
    else if (elapsed < PHASE.CRACKING_END) currentPhase = 2;
    else if (elapsed < PHASE.EMERGENCE_END) currentPhase = 3;
    else if (elapsed < PHASE.CLIMAX_END) currentPhase = 4;
    else currentPhase = 5;

    // Calculate overall fade
    const fadeIn = Math.min(1, elapsed / 200);
    const fadeOut =
      elapsed > PHASE.FADE_START
        ? Math.max(
            0,
            1 -
              (elapsed - PHASE.FADE_START) /
                (PHASE.FADE_END - PHASE.FADE_START),
          )
        : 1;
    const alpha = fadeIn * fadeOut;

    // White noise / static effect (heavy in phase 1-2, reduced in 3-4)
    let staticIntensity = 0;
    if (currentPhase === 1) {
      staticIntensity = 0.35;
    } else if (currentPhase === 2) {
      staticIntensity = 0.25;
    } else if (currentPhase === 3) {
      staticIntensity = 0.06;
    } else if (currentPhase === 4) {
      staticIntensity = 0.03;
    }

    if (staticIntensity > 0) {
      renderStaticNoise(ctx, canvas, staticIntensity * alpha);
    }

    // Vignette effect (darkens edges progressively)
    const vignetteIntensity =
      currentPhase >= 3 ? 0.85 : currentPhase >= 2 ? 0.6 : 0.4;
    const vignetteGradient = ctx.createRadialGradient(
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.15,
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.75,
    );
    vignetteGradient.addColorStop(0, "transparent");
    vignetteGradient.addColorStop(
      1,
      `rgba(0, 0, 0, ${vignetteIntensity * alpha})`,
    );
    ctx.fillStyle = vignetteGradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Fade to pure black at end (Phase 5)
    if (currentPhase === 5) {
      const fadeProgress =
        (elapsed - PHASE.FADE_START) / (PHASE.FADE_END - PHASE.FADE_START);
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeProgress})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.restore();
  },
};

// =============================================================================
// HELPER FUNCTIONS
// =============================================================================

/**
 * Create a network of crack lines radiating from center
 */
function createCrackNetwork(
  crackId: number,
  centerX: number,
  centerY: number,
  canvasWidth: number,
  canvasHeight: number,
): Particle[] {
  const particles: Particle[] = [];
  const numSegments = 15;
  const baseAngle = random(0, Math.PI * 2);
  const angleVariation = 0.3;

  let currentX = centerX + random(-30, 30);
  let currentY = centerY + random(-30, 30);
  let currentAngle = baseAngle;

  // Create main crack line
  for (let i = 0; i < numSegments; i++) {
    const segmentLength = random(20, 50);
    currentAngle += random(-angleVariation, angleVariation);

    const endX = currentX + Math.cos(currentAngle) * segmentLength;
    const endY = currentY + Math.sin(currentAngle) * segmentLength;

    particles.push(
      createParticle({
        x: currentX,
        y: currentY,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 6,
        size: random(3, 4),
        color: CRACK_WHITE,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "crackLine",
          phase: 0,
          crackId,
          segmentIndex: i,
          startX: currentX,
          startY: currentY,
          endX,
          endY,
          crackProgress: 0,
          branchLevel: 0,
        },
      }) as Particle,
    );

    // Occasionally create branches
    if (i > 3 && i < numSegments - 3 && Math.random() < 0.25) {
      const branchAngle = currentAngle + random(-Math.PI / 3, Math.PI / 3);
      const branchLength = random(15, 35);
      const branchEndX = currentX + Math.cos(branchAngle) * branchLength;
      const branchEndY = currentY + Math.sin(branchAngle) * branchLength;

      particles.push(
        createParticle({
          x: currentX,
          y: currentY,
          vx: 0,
          vy: 0,
          life: 1,
          maxLife: 6,
          size: random(2, 3),
          color: CRACK_WHITE,
          rotation: 0,
          rotationSpeed: 0,
          alpha: 0,
          custom: {
            type: "crackLine",
            phase: 0,
            crackId,
            segmentIndex: i,
            startX: currentX,
            startY: currentY,
            endX: branchEndX,
            endY: branchEndY,
            crackProgress: 0,
            branchLevel: 1,
          },
        }) as Particle,
      );
    }

    currentX = endX;
    currentY = endY;

    // Stop if out of bounds
    if (
      currentX < 0 ||
      currentX > canvasWidth ||
      currentY < 0 ||
      currentY > canvasHeight
    ) {
      break;
    }
  }

  return particles;
}

/**
 * Render sparse static noise for performance
 */
function renderStaticNoise(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  intensity: number,
): void {
  staticFrame++;

  // Update every 2 frames for performance
  if (staticFrame % 2 !== 0) return;

  const pixelSize = 3; // Finer grain pixels
  const cols = Math.floor(canvas.width / pixelSize);
  const rows = Math.floor(canvas.height / pixelSize);
  const pixelDensity = 0.3; // Show ~30% of pixels

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (Math.random() > pixelDensity) continue;

      const brightness = Math.random();
      const gray = Math.floor(brightness * 255);
      ctx.fillStyle = `rgba(${gray}, ${gray}, ${gray}, ${intensity})`;
      ctx.fillRect(col * pixelSize, row * pixelSize, pixelSize, pixelSize);
    }
  }
}

// =============================================================================
// UPDATE FUNCTIONS
// =============================================================================

function updateCrackLine(particle: NeverSleepsParticle, elapsed: number): void {
  const phase = particle.custom.phase;

  // Cracks appear and grow during phase 2 (CRACKING)
  if (phase === 1) {
    particle.alpha = 0;
  } else if (phase === 2) {
    const crackingProgress =
      (elapsed - PHASE.CRACKING_START) /
      (PHASE.CRACKING_END - PHASE.CRACKING_START);

    // Stagger crack appearance based on segment index
    const segmentDelay = (particle.custom.segmentIndex ?? 0) * 0.03;
    const adjustedProgress = Math.max(0, crackingProgress - segmentDelay);

    particle.custom.crackProgress = Math.min(1, adjustedProgress * 1.5);
    particle.alpha = Math.min(1.0, adjustedProgress * 2);
  } else if (phase === 3 || phase === 4) {
    // Stay visible but fade slightly
    particle.custom.crackProgress = 1;
    particle.alpha = 0.75;
  } else {
    // Fade out in phase 5
    particle.alpha = 0;
  }
}

function updateHairStrand(
  particle: NeverSleepsParticle,
  elapsed: number,
): void {
  const phase = particle.custom.phase;

  // Hair falls during phase 3 (EMERGENCE)
  if (phase <= 2) {
    particle.alpha = 0;
  } else if (phase === 3) {
    const emergenceProgress =
      (elapsed - PHASE.EMERGENCE_START) /
      (PHASE.EMERGENCE_END - PHASE.EMERGENCE_START);

    // Stagger hair fall based on strand position
    const strandDelay = (particle.custom.strandId ?? 0) * 0.015;
    const adjustedProgress = Math.max(0, emergenceProgress - strandDelay);

    particle.custom.fallProgress = Math.min(1, adjustedProgress * 1.3);
    particle.alpha = Math.min(1.0, adjustedProgress * 2);
  } else if (phase >= 4) {
    // Fully visible during climax
    particle.custom.fallProgress = 1;
    particle.alpha = 1.0;
  }
}

function updateFace(particle: NeverSleepsParticle, elapsed: number): void {
  const phase = particle.custom.phase;

  // Face emerges during phase 3, peaks in phase 4
  if (phase <= 2) {
    particle.alpha = 0;
  } else if (phase === 3) {
    const emergenceProgress =
      (elapsed - PHASE.EMERGENCE_START) /
      (PHASE.EMERGENCE_END - PHASE.EMERGENCE_START);

    particle.custom.emergenceProgress = emergenceProgress;
    particle.custom.scale = 0.4 + emergenceProgress * 0.6; // Scale from 0.4 to 1.0
    particle.alpha = Math.min(0.6, emergenceProgress * 0.7); // More visible
  } else if (phase === 4) {
    // Peak visibility
    particle.custom.emergenceProgress = 1;
    particle.custom.scale = 1;
    particle.alpha = 0.75;
    particle.custom.eyeGlow = 0.4 + Math.sin(elapsed * 0.008) * 0.2;
  } else {
    // Fade out
    particle.alpha = 0;
  }
}

// =============================================================================
// RENDER FUNCTIONS
// =============================================================================

function renderCrackLine(
  ctx: CanvasRenderingContext2D,
  particle: NeverSleepsParticle,
): void {
  const { alpha, custom } = particle;
  const progress = custom.crackProgress ?? 0;

  if (progress <= 0 || alpha <= 0) return;

  const startX = custom.startX ?? 0;
  const startY = custom.startY ?? 0;
  const endX = custom.endX ?? 0;
  const endY = custom.endY ?? 0;

  // Interpolate based on growth progress
  const currentEndX = startX + (endX - startX) * progress;
  const currentEndY = startY + (endY - startY) * progress;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Glow effect (outer layer)
  ctx.shadowColor = CRACK_GLOW;
  ctx.shadowBlur = 22;

  // Main crack line
  ctx.strokeStyle = CRACK_WHITE;
  ctx.lineWidth = particle.size * (custom.branchLevel === 0 ? 1.5 : 1);
  ctx.lineCap = "round";

  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(currentEndX, currentEndY);
  ctx.stroke();

  // Inner glow
  ctx.shadowBlur = 10;
  ctx.lineWidth = particle.size;
  ctx.strokeStyle = CRACK_GLOW;
  ctx.stroke();

  ctx.restore();
}

function renderHairStrand(
  ctx: CanvasRenderingContext2D,
  particle: NeverSleepsParticle,
): void {
  const { x, y, alpha, custom } = particle;
  const progress = custom.fallProgress ?? 0;

  if (progress <= 0 || alpha <= 0) return;

  const length = (custom.length ?? 100) * progress;
  const controlX = custom.controlX ?? x;
  const controlY = y + length * 0.5;
  const endX = x + (custom.curvature ?? 0) * 0.3;
  const endY = y + length;

  // Wave motion for organic feel
  const waveOffset = Math.sin((custom.wavePhase ?? 0) + progress * Math.PI) * 3;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Add subtle shadow for depth
  ctx.shadowColor = HORROR_BLACK;
  ctx.shadowBlur = 3;

  ctx.strokeStyle = HORROR_BLACK;
  ctx.lineWidth = particle.size;
  ctx.lineCap = "round";

  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(controlX + waveOffset, controlY, endX, endY);
  ctx.stroke();

  ctx.restore();
}

function renderFace(
  ctx: CanvasRenderingContext2D,
  particle: NeverSleepsParticle,
): void {
  const { x, y, size, alpha, custom } = particle;
  const scale = custom.scale ?? 0.3;

  if (alpha <= 0) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Face (barely visible pale oval - more face-like shape)
  const faceWidth = size * 0.5;
  const faceHeight = size * 0.6; // Taller oval for face proportions

  ctx.fillStyle = GHOST_PALE;
  ctx.beginPath();
  ctx.ellipse(0, 0, faceWidth, faceHeight, 0, 0, Math.PI * 2);
  ctx.fill();

  // Add subtle cheekbone shadows for dimensionality
  ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
  ctx.beginPath();
  ctx.ellipse(
    -faceWidth * 0.35,
    faceHeight * 0.05,
    faceWidth * 0.2,
    faceHeight * 0.15,
    -0.3,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(
    faceWidth * 0.35,
    faceHeight * 0.05,
    faceWidth * 0.2,
    faceHeight * 0.15,
    0.3,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Eyes (almond-shaped dark hollows with subtle glow)
  const eyeGlow = custom.eyeGlow ?? 0;
  const eyeOffsetX = size * 0.18;
  const eyeOffsetY = -size * 0.1;
  const eyeWidth = size * 0.16; // Wider than circular version
  const eyeHeight = size * 0.09; // Creates almond shape

  if (eyeGlow > 0) {
    ctx.shadowColor = GHOST_PALE;
    ctx.shadowBlur = 25 * eyeGlow;
  }

  ctx.fillStyle = EYE_DARK;

  // Left eye (almond shape with slight inward tilt)
  ctx.save();
  ctx.translate(-eyeOffsetX, eyeOffsetY);
  ctx.rotate(-0.15); // ~8.6 degrees inward tilt
  ctx.beginPath();
  ctx.ellipse(0, 0, eyeWidth, eyeHeight, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Right eye (almond shape with slight inward tilt)
  ctx.save();
  ctx.translate(eyeOffsetX, eyeOffsetY);
  ctx.rotate(0.15); // ~8.6 degrees inward tilt
  ctx.beginPath();
  ctx.ellipse(0, 0, eyeWidth, eyeHeight, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}
