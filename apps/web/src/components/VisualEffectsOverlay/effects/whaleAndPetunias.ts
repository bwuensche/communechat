// Whale & Petunias effect (F028)
// Hitchhiker's Guide to the Galaxy tribute - a whale and bowl of petunias
// materialize and fall through cloud layers with thought bubbles

import type { EffectDefinition, Particle } from "./particleSystem";
import {
  createParticle,
  random,
  randomInt,
  easeOutCubic,
} from "./particleSystem";

// Colors
const WHALE_BODY_LIGHT = "#5B8FA8";
const WHALE_BODY_DARK = "#3D6B7E";
const TERRACOTTA = "#B5651D";
const PETUNIA_PINK = "#FF69B4";
const PETUNIA_DEEP = "#FF1493";
const PETUNIA_LIGHT = "#FFB6C1";
const CLOUD_WHITE = "rgba(255, 255, 255, 0.7)";
const SKY_TOP = "#87CEEB";
const SKY_BOTTOM = "#E0F6FF";
const SPARKLE_GOLD = "#FFD700";

// Thought bubble content and timing
const WHALE_THOUGHTS = [
  { time: 500, text: "What's happening?" },
  { time: 1500, text: "Who am I?" },
  { time: 2500, text: "Why am I here?" },
];

const PETUNIAS_THOUGHT = { time: 3500, text: "Oh no, not again." };

interface Cloud {
  x: number;
  y: number;
  width: number;
  opacity: number;
  speed: number;
}

interface WhaleParticle extends Particle {
  custom: {
    type: "whale" | "petunias" | "sparkle" | "splash";
    fallProgress: number;
    rotation: number;
    rotationSpeed: number;
    thoughtIndex: number;
    thoughtOpacity: number;
    wobblePhase: number;
    // For sparkles
    sparkleSize?: number;
    sparklePhase?: number;
    // For splash
    splashProgress?: number;
    splashX?: number;
    splashY?: number;
  };
}

// Cloud layers for parallax background
let clouds: Cloud[] = [];

/**
 * Initialize cloud layers
 */
function initClouds(canvasWidth: number): void {
  clouds = [];

  // Far layer (slow, faint)
  for (let i = 0; i < 5; i++) {
    clouds.push({
      x: random(0, canvasWidth),
      y: random(50, 200),
      width: random(150, 300),
      opacity: 0.3,
      speed: 10,
    });
  }

  // Mid layer
  for (let i = 0; i < 4; i++) {
    clouds.push({
      x: random(0, canvasWidth),
      y: random(150, 350),
      width: random(100, 200),
      opacity: 0.5,
      speed: 25,
    });
  }

  // Near layer (fast, more opaque)
  for (let i = 0; i < 3; i++) {
    clouds.push({
      x: random(0, canvasWidth),
      y: random(300, 500),
      width: random(80, 150),
      opacity: 0.7,
      speed: 50,
    });
  }
}

export const whaleAndPetuniasEffect: EffectDefinition = {
  name: "whaleAndPetunias",
  duration: 5000,

  init(canvas: HTMLCanvasElement): Particle[] {
    const particles: Particle[] = [];
    const centerX = canvas.width / 2;

    // Initialize clouds
    initClouds(canvas.width);

    // Create whale
    particles.push(
      createParticle({
        x: centerX - 60,
        y: -100,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 5,
        size: 120,
        color: WHALE_BODY_LIGHT,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "whale",
          fallProgress: 0,
          rotation: 0.1,
          rotationSpeed: 0.2,
          thoughtIndex: -1,
          thoughtOpacity: 0,
          wobblePhase: 0,
        },
      }) as Particle,
    );

    // Create petunias
    particles.push(
      createParticle({
        x: centerX + 80,
        y: -80,
        vx: 0,
        vy: 0,
        life: 1,
        maxLife: 5,
        size: 50,
        color: TERRACOTTA,
        rotation: 0,
        rotationSpeed: 0,
        alpha: 0,
        custom: {
          type: "petunias",
          fallProgress: 0,
          rotation: 0,
          rotationSpeed: 0.8,
          thoughtIndex: -1,
          thoughtOpacity: 0,
          wobblePhase: random(0, Math.PI * 2),
        },
      }) as Particle,
    );

    // Create initial improbability sparkles
    const sparkleCount = randomInt(15, 25);
    for (let i = 0; i < sparkleCount; i++) {
      const angle = random(0, Math.PI * 2);
      const distance = random(20, 100);
      particles.push(
        createParticle({
          x: centerX + Math.cos(angle) * distance,
          y: 50 + Math.sin(angle) * distance * 0.5,
          vx: Math.cos(angle) * random(50, 150),
          vy: Math.sin(angle) * random(30, 80) - 50,
          life: 1,
          maxLife: 1,
          size: random(3, 8),
          color: SPARKLE_GOLD,
          rotation: 0,
          rotationSpeed: 0,
          alpha: 1,
          custom: {
            type: "sparkle",
            fallProgress: 0,
            rotation: 0,
            rotationSpeed: 0,
            thoughtIndex: -1,
            thoughtOpacity: 0,
            wobblePhase: 0,
            sparkleSize: random(3, 8),
            sparklePhase: random(0, Math.PI * 2),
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
    const canvasHeight = canvas ? canvas.height : 800;
    const canvasWidth = canvas ? canvas.width : 1200;
    const centerX = canvasWidth / 2;

    // Update cloud positions
    for (const cloud of clouds) {
      cloud.y += cloud.speed * deltaTime;
      if (cloud.y > canvasHeight + 100) {
        cloud.y = -100;
        cloud.x = random(0, canvasWidth);
      }
    }

    for (const p of particles) {
      const particle = p as WhaleParticle;

      if (particle.custom.type === "whale") {
        // Entrance flash (0-300ms)
        if (elapsed < 300) {
          particle.alpha = easeOutCubic(elapsed / 300);
        } else if (elapsed >= 300) {
          particle.alpha = 1;

          // Calculate fall progress (300ms - 4000ms)
          const fallDuration = 3700;
          const fallElapsed = Math.min(elapsed - 300, fallDuration);
          particle.custom.fallProgress = fallElapsed / fallDuration;

          // Accelerating fall with easing
          const fallEase = easeOutCubic(particle.custom.fallProgress * 0.7);
          const targetY = -100 + (canvasHeight + 100) * fallEase;
          particle.y = targetY;

          // Horizontal drift
          particle.x =
            centerX - 60 + Math.sin(particle.custom.wobblePhase) * 30;
          particle.custom.wobblePhase += deltaTime * 1.5;

          // Gentle tumbling
          particle.custom.rotation += particle.custom.rotationSpeed * deltaTime;

          // Thought bubble logic
          for (let i = 0; i < WHALE_THOUGHTS.length; i++) {
            const thought = WHALE_THOUGHTS[i];
            if (
              thought &&
              elapsed >= thought.time &&
              elapsed < thought.time + 1000
            ) {
              particle.custom.thoughtIndex = i;
              const thoughtProgress = (elapsed - thought.time) / 1000;
              if (thoughtProgress < 0.2) {
                particle.custom.thoughtOpacity = easeOutCubic(
                  thoughtProgress / 0.2,
                );
              } else if (thoughtProgress > 0.8) {
                particle.custom.thoughtOpacity =
                  1 - easeOutCubic((thoughtProgress - 0.8) / 0.2);
              } else {
                particle.custom.thoughtOpacity = 1;
              }
              break;
            } else if (
              i === WHALE_THOUGHTS.length - 1 &&
              elapsed >= (thought?.time ?? 0) + 1000
            ) {
              particle.custom.thoughtIndex = -1;
              particle.custom.thoughtOpacity = 0;
            }
          }
        }

        // Exit fade (4500ms+)
        if (elapsed > 4500) {
          particle.alpha = Math.max(0, 1 - (elapsed - 4500) / 500);
        }

        // Keep particle if visible or still in fade-in phase
        if (particle.alpha > 0 || elapsed < 300) {
          livingParticles.push(particle);
        }
      } else if (particle.custom.type === "petunias") {
        // Entrance flash (0-300ms)
        if (elapsed < 300) {
          particle.alpha = easeOutCubic(elapsed / 300);
        } else if (elapsed >= 300) {
          particle.alpha = 1;

          // Calculate fall progress (slightly faster than whale)
          const fallDuration = 3500;
          const fallElapsed = Math.min(elapsed - 300, fallDuration);
          particle.custom.fallProgress = fallElapsed / fallDuration;

          // Faster falling with tumbling
          const fallEase = easeOutCubic(particle.custom.fallProgress * 0.75);
          const targetY = -80 + (canvasHeight + 80) * fallEase;
          particle.y = targetY;

          // Horizontal drift with wobble
          particle.x =
            centerX + 80 + Math.sin(particle.custom.wobblePhase * 1.5) * 20;
          particle.custom.wobblePhase += deltaTime * 2;

          // Faster tumbling
          particle.custom.rotation += particle.custom.rotationSpeed * deltaTime;

          // Petunias thought bubble
          if (
            elapsed >= PETUNIAS_THOUGHT.time &&
            elapsed < PETUNIAS_THOUGHT.time + 1000
          ) {
            particle.custom.thoughtIndex = 0;
            const thoughtProgress = (elapsed - PETUNIAS_THOUGHT.time) / 1000;
            if (thoughtProgress < 0.2) {
              particle.custom.thoughtOpacity = easeOutCubic(
                thoughtProgress / 0.2,
              );
            } else if (thoughtProgress > 0.8) {
              particle.custom.thoughtOpacity =
                1 - easeOutCubic((thoughtProgress - 0.8) / 0.2);
            } else {
              particle.custom.thoughtOpacity = 1;
            }
          } else {
            particle.custom.thoughtIndex = -1;
            particle.custom.thoughtOpacity = 0;
          }
        }

        // Exit fade (4500ms+)
        if (elapsed > 4500) {
          particle.alpha = Math.max(0, 1 - (elapsed - 4500) / 500);
        }

        // Keep particle if visible or still in fade-in phase
        if (particle.alpha > 0 || elapsed < 300) {
          livingParticles.push(particle);
        }
      } else if (particle.custom.type === "sparkle") {
        // Initial sparkles fade out quickly
        particle.x += particle.vx * deltaTime;
        particle.y += particle.vy * deltaTime;
        particle.vy += 200 * deltaTime; // Gravity

        particle.life -= deltaTime * 2;
        particle.alpha = Math.max(0, particle.life);

        if (particle.alpha > 0) {
          livingParticles.push(particle);
        }
      } else if (particle.custom.type === "splash") {
        // Splash animation
        if (particle.custom.splashProgress !== undefined) {
          particle.custom.splashProgress += deltaTime * 2;
          particle.alpha = Math.max(0, 1 - particle.custom.splashProgress);

          if (particle.alpha > 0) {
            livingParticles.push(particle);
          }
        }
      }
    }

    // Add splash at 4000ms
    if (elapsed >= 4000 && elapsed < 4100 && canvas) {
      const splashX = centerX;
      const splashY = canvasHeight - 50;

      // Add splash particles
      for (let i = 0; i < 8; i++) {
        const angle = Math.PI + random(-0.5, 0.5);
        livingParticles.push(
          createParticle({
            x: splashX + random(-30, 30),
            y: splashY,
            vx: Math.cos(angle) * random(50, 150),
            vy: Math.sin(angle) * random(100, 200),
            life: 1,
            maxLife: 1,
            size: random(10, 25),
            color: "#87CEEB",
            rotation: 0,
            rotationSpeed: 0,
            alpha: 0.8,
            custom: {
              type: "splash",
              fallProgress: 0,
              rotation: 0,
              rotationSpeed: 0,
              thoughtIndex: -1,
              thoughtOpacity: 0,
              wobblePhase: 0,
              splashProgress: 0,
              splashX: splashX + random(-30, 30),
              splashY: splashY,
            },
          }) as Particle,
        );
      }
    }

    return livingParticles;
  },

  render(ctx: CanvasRenderingContext2D, p: Particle): void {
    const particle = p as WhaleParticle;

    if (particle.custom.type === "whale") {
      renderWhale(ctx, particle);
    } else if (particle.custom.type === "petunias") {
      renderPetunias(ctx, particle);
    } else if (particle.custom.type === "sparkle") {
      renderSparkle(ctx, particle);
    } else if (particle.custom.type === "splash") {
      renderSplash(ctx, particle);
    }
  },

  renderBackground(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    elapsed: number,
  ): void {
    // Sky gradient
    const fadeIn = Math.min(1, elapsed / 500);
    const fadeOut =
      elapsed > 4500 ? Math.max(0, 1 - (elapsed - 4500) / 500) : 1;
    const alpha = fadeIn * fadeOut;

    const skyGradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    skyGradient.addColorStop(0, SKY_TOP);
    skyGradient.addColorStop(1, SKY_BOTTOM);

    ctx.save();
    ctx.globalAlpha = alpha * 0.3;
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Render clouds
    ctx.globalAlpha = alpha;
    for (const cloud of clouds) {
      renderCloud(ctx, cloud.x, cloud.y, cloud.width, cloud.opacity);
    }

    ctx.restore();
  },
};

/**
 * Render a fluffy cloud
 */
function renderCloud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  opacity: number,
): void {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.fillStyle = CLOUD_WHITE;

  // Draw cloud as overlapping circles
  const height = width * 0.4;
  ctx.beginPath();
  ctx.arc(x, y, height * 0.5, 0, Math.PI * 2);
  ctx.arc(x + width * 0.25, y - height * 0.2, height * 0.6, 0, Math.PI * 2);
  ctx.arc(x + width * 0.5, y, height * 0.5, 0, Math.PI * 2);
  ctx.arc(x + width * 0.35, y + height * 0.1, height * 0.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Render the whale
 */
function renderWhale(
  ctx: CanvasRenderingContext2D,
  particle: WhaleParticle,
): void {
  const { x, y, size, custom } = particle;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(custom.rotation);

  // Body gradient
  const bodyGradient = ctx.createLinearGradient(
    -size / 2,
    -size / 4,
    size / 2,
    size / 4,
  );
  bodyGradient.addColorStop(0, WHALE_BODY_LIGHT);
  bodyGradient.addColorStop(1, WHALE_BODY_DARK);

  // Main body (oval)
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.5, size * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = bodyGradient;
  ctx.fill();

  // Belly (lighter)
  ctx.beginPath();
  ctx.ellipse(0, size * 0.08, size * 0.35, size * 0.15, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#8FB8C8";
  ctx.fill();

  // Tail
  ctx.save();
  ctx.translate(-size * 0.45, 0);
  ctx.rotate(Math.sin(custom.wobblePhase * 2) * 0.2);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-size * 0.2, -size * 0.2, -size * 0.35, -size * 0.15);
  ctx.quadraticCurveTo(-size * 0.25, 0, -size * 0.35, size * 0.15);
  ctx.quadraticCurveTo(-size * 0.2, size * 0.2, 0, 0);
  ctx.fillStyle = WHALE_BODY_DARK;
  ctx.fill();
  ctx.restore();

  // Dorsal fin
  ctx.beginPath();
  ctx.moveTo(size * 0.1, -size * 0.25);
  ctx.quadraticCurveTo(size * 0.15, -size * 0.4, size * 0.05, -size * 0.35);
  ctx.quadraticCurveTo(0, -size * 0.3, size * 0.1, -size * 0.25);
  ctx.fillStyle = WHALE_BODY_DARK;
  ctx.fill();

  // Pectoral fin
  ctx.beginPath();
  ctx.ellipse(
    size * 0.15,
    size * 0.15,
    size * 0.12,
    size * 0.05,
    0.5,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = WHALE_BODY_DARK;
  ctx.fill();

  // Eye (large, wondering)
  ctx.beginPath();
  ctx.arc(size * 0.3, -size * 0.05, size * 0.08, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#333333";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Pupil
  ctx.beginPath();
  ctx.arc(size * 0.32, -size * 0.03, size * 0.04, 0, Math.PI * 2);
  ctx.fillStyle = "#333333";
  ctx.fill();

  // Eye highlight
  ctx.beginPath();
  ctx.arc(size * 0.28, -size * 0.07, size * 0.02, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();

  // Mouth (slight smile)
  ctx.beginPath();
  ctx.arc(size * 0.4, size * 0.05, size * 0.06, 0.2, Math.PI - 0.2);
  ctx.strokeStyle = "#333333";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();

  // Thought bubble
  if (custom.thoughtIndex >= 0 && custom.thoughtOpacity > 0) {
    const thought = WHALE_THOUGHTS[custom.thoughtIndex];
    if (thought) {
      renderThoughtBubble(
        ctx,
        x + size * 0.4,
        y - size * 0.5,
        thought.text,
        custom.thoughtOpacity,
      );
    }
  }
}

/**
 * Render the petunias in pot
 */
function renderPetunias(
  ctx: CanvasRenderingContext2D,
  particle: WhaleParticle,
): void {
  const { x, y, size, custom } = particle;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(custom.rotation);

  // Pot
  ctx.beginPath();
  ctx.moveTo(-size * 0.3, -size * 0.2);
  ctx.lineTo(-size * 0.4, size * 0.4);
  ctx.lineTo(size * 0.4, size * 0.4);
  ctx.lineTo(size * 0.3, -size * 0.2);
  ctx.closePath();

  const potGradient = ctx.createLinearGradient(-size * 0.3, 0, size * 0.3, 0);
  potGradient.addColorStop(0, "#A04D15");
  potGradient.addColorStop(0.5, TERRACOTTA);
  potGradient.addColorStop(1, "#8B4513");
  ctx.fillStyle = potGradient;
  ctx.fill();

  // Pot rim
  ctx.beginPath();
  ctx.ellipse(0, -size * 0.2, size * 0.35, size * 0.08, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#C97A45";
  ctx.fill();

  // Dirt
  ctx.beginPath();
  ctx.ellipse(0, -size * 0.2, size * 0.28, size * 0.05, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#4A3728";
  ctx.fill();

  // Flowers
  const flowerPositions = [
    { x: 0, y: -size * 0.4, scale: 1 },
    { x: -size * 0.15, y: -size * 0.35, scale: 0.8 },
    { x: size * 0.15, y: -size * 0.35, scale: 0.8 },
    { x: -size * 0.08, y: -size * 0.5, scale: 0.7 },
    { x: size * 0.08, y: -size * 0.45, scale: 0.75 },
  ];

  for (const pos of flowerPositions) {
    // Stem
    ctx.beginPath();
    ctx.moveTo(pos.x, -size * 0.2);
    ctx.lineTo(pos.x, pos.y);
    ctx.strokeStyle = "#228B22";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Flower petals
    const petalColors = [PETUNIA_PINK, PETUNIA_DEEP, PETUNIA_LIGHT];
    const flowerSize = size * 0.12 * pos.scale;

    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2 + custom.wobblePhase * 0.5;
      const petalX = pos.x + Math.cos(angle) * flowerSize * 0.6;
      const petalY = pos.y + Math.sin(angle) * flowerSize * 0.6;

      ctx.beginPath();
      ctx.ellipse(
        petalX,
        petalY,
        flowerSize * 0.5,
        flowerSize * 0.3,
        angle,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = petalColors[i % 3] ?? PETUNIA_PINK;
      ctx.fill();
    }

    // Flower center
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, flowerSize * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = "#FFE4B5";
    ctx.fill();
  }

  ctx.restore();

  // Thought bubble for petunias
  if (custom.thoughtIndex >= 0 && custom.thoughtOpacity > 0) {
    renderThoughtBubble(
      ctx,
      x + size * 0.5,
      y - size * 0.7,
      PETUNIAS_THOUGHT.text,
      custom.thoughtOpacity,
    );
  }
}

/**
 * Render a thought bubble with text
 */
function renderThoughtBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  opacity: number,
): void {
  ctx.save();
  ctx.globalAlpha = opacity;

  // Measure text for bubble sizing
  ctx.font = "bold 16px var(--font-display, system-ui)";
  const metrics = ctx.measureText(text);
  const textWidth = metrics.width;
  const padding = 16;
  const bubbleWidth = textWidth + padding * 2;
  const bubbleHeight = 36;

  // Draw trailing circles (thought bubble style)
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.beginPath();
  ctx.arc(x - bubbleWidth * 0.3, y + bubbleHeight * 0.8, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x - bubbleWidth * 0.15, y + bubbleHeight * 0.5, 8, 0, Math.PI * 2);
  ctx.fill();

  // Main bubble
  ctx.beginPath();
  const bubbleX = x - bubbleWidth * 0.1;
  const bubbleY = y - bubbleHeight / 2;

  // Scalloped/cloud-like edges
  ctx.moveTo(bubbleX, bubbleY);
  const scallops = 8;
  const scWidth = bubbleWidth / scallops;

  // Top edge
  for (let i = 0; i < scallops; i++) {
    const cx = bubbleX + scWidth * (i + 0.5);
    const cy = bubbleY - 5;
    ctx.quadraticCurveTo(cx, cy, bubbleX + scWidth * (i + 1), bubbleY);
  }

  // Right edge
  const scHeight = bubbleHeight / 4;
  for (let i = 0; i < 4; i++) {
    const cx = bubbleX + bubbleWidth + 5;
    const cy = bubbleY + scHeight * (i + 0.5);
    ctx.quadraticCurveTo(
      cx,
      cy,
      bubbleX + bubbleWidth,
      bubbleY + scHeight * (i + 1),
    );
  }

  // Bottom edge
  for (let i = scallops - 1; i >= 0; i--) {
    const cx = bubbleX + scWidth * (i + 0.5);
    const cy = bubbleY + bubbleHeight + 5;
    ctx.quadraticCurveTo(cx, cy, bubbleX + scWidth * i, bubbleY + bubbleHeight);
  }

  // Left edge
  for (let i = 3; i >= 0; i--) {
    const cx = bubbleX - 5;
    const cy = bubbleY + scHeight * (i + 0.5);
    ctx.quadraticCurveTo(cx, cy, bubbleX, bubbleY + scHeight * i);
  }

  ctx.closePath();
  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.2)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Text
  ctx.fillStyle = "#333333";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bubbleX + bubbleWidth / 2, y);

  ctx.restore();
}

/**
 * Render a sparkle
 */
function renderSparkle(
  ctx: CanvasRenderingContext2D,
  particle: WhaleParticle,
): void {
  const { x, y, custom } = particle;
  const size = custom.sparkleSize ?? 5;

  ctx.save();
  ctx.translate(x, y);

  // Star shape
  ctx.fillStyle = SPARKLE_GOLD;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const outerX = Math.cos(angle) * size;
    const outerY = Math.sin(angle) * size;
    const innerAngle = angle + Math.PI / 4;
    const innerX = Math.cos(innerAngle) * size * 0.3;
    const innerY = Math.sin(innerAngle) * size * 0.3;

    if (i === 0) {
      ctx.moveTo(outerX, outerY);
    } else {
      ctx.lineTo(outerX, outerY);
    }
    ctx.lineTo(innerX, innerY);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

/**
 * Render splash droplet
 */
function renderSplash(
  ctx: CanvasRenderingContext2D,
  particle: WhaleParticle,
): void {
  const { x, y, size, custom } = particle;
  const progress = custom.splashProgress ?? 0;

  ctx.save();

  // Droplet shape
  const dropY = y - progress * 100;
  const dropSize = size * (1 - progress * 0.5);

  ctx.beginPath();
  ctx.ellipse(x, dropY, dropSize * 0.5, dropSize, 0, 0, Math.PI * 2);

  const gradient = ctx.createRadialGradient(
    x - dropSize * 0.2,
    dropY - dropSize * 0.3,
    0,
    x,
    dropY,
    dropSize,
  );
  gradient.addColorStop(0, "rgba(255, 255, 255, 0.8)");
  gradient.addColorStop(0.5, "rgba(135, 206, 235, 0.6)");
  gradient.addColorStop(1, "rgba(70, 130, 180, 0.4)");

  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.restore();
}
