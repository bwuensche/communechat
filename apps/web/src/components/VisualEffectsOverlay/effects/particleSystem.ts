// Base particle system engine for visual effects (F028)
// Provides physics simulation and rendering for canvas-based particle effects

import type { VisualEffectType } from "@commune/types";

/**
 * Base particle interface
 */
export interface Particle {
  x: number;
  y: number;
  vx: number; // velocity x
  vy: number; // velocity y
  life: number; // 0-1, decreases over time
  maxLife: number;
  size: number;
  color: string;
  rotation: number;
  rotationSpeed: number;
  alpha: number;
  // Custom data for specific effects
  custom?: Record<string, unknown>;
}

/**
 * Effect definition interface
 */
export interface EffectDefinition {
  name: VisualEffectType;
  duration: number;
  /** Initialize particles for this effect */
  init: (canvas: HTMLCanvasElement) => Particle[];
  /** Update particles each frame (return particles to keep) */
  update: (
    particles: Particle[],
    deltaTime: number,
    elapsed: number,
  ) => Particle[];
  /** Render a single particle */
  render: (ctx: CanvasRenderingContext2D, particle: Particle) => void;
  /** Optional: render background/overlay */
  renderBackground?: (
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    elapsed: number,
  ) => void;
}

/**
 * Particle system class - manages the animation loop
 */
export class ParticleSystem {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private effect: EffectDefinition | null = null;
  private animationId: number | null = null;
  private startTime: number = 0;
  private lastTime: number = 0;
  private duration: number = 0;
  private onComplete?: () => void;
  private reducedMotion: boolean = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Failed to get 2D context");
    }
    this.ctx = ctx;

    // Check for reduced motion preference
    this.reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    // Listen for changes
    window
      .matchMedia("(prefers-reduced-motion: reduce)")
      .addEventListener("change", (e) => {
        this.reducedMotion = e.matches;
      });
  }

  /**
   * Start playing an effect
   */
  start(effect: EffectDefinition, onComplete?: () => void): void {
    this.stop();

    this.effect = effect;
    this.duration = effect.duration;
    this.onComplete = onComplete;
    this.startTime = performance.now();
    this.lastTime = this.startTime;

    // Initialize particles
    this.particles = effect.init(this.canvas);

    // Start animation loop
    this.animate();
  }

  /**
   * Stop the current effect
   */
  stop(): void {
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    this.particles = [];
    this.effect = null;
    this.clear();
  }

  /**
   * Clear the canvas
   */
  private clear(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Animation loop
   */
  private animate = (): void => {
    const now = performance.now();
    const deltaTime = (now - this.lastTime) / 1000; // Convert to seconds
    const elapsed = now - this.startTime;
    this.lastTime = now;

    // Check if effect is complete
    if (elapsed >= this.duration) {
      this.stop();
      this.onComplete?.();
      return;
    }

    // Clear canvas
    this.clear();

    if (!this.effect) return;

    // Render background if defined
    if (this.effect.renderBackground) {
      this.effect.renderBackground(this.ctx, this.canvas, elapsed);
    }

    // For reduced motion, render simplified version
    if (this.reducedMotion) {
      this.renderReducedMotion(elapsed);
    } else {
      // Update particles
      this.particles = this.effect.update(this.particles, deltaTime, elapsed);

      // Render particles
      for (const particle of this.particles) {
        this.ctx.save();
        this.ctx.globalAlpha = particle.alpha * particle.life;
        this.effect.render(this.ctx, particle);
        this.ctx.restore();
      }
    }

    // Continue animation
    this.animationId = requestAnimationFrame(this.animate);
  };

  /**
   * Render simplified version for reduced motion
   */
  private renderReducedMotion(elapsed: number): void {
    if (!this.effect) return;

    const progress = elapsed / this.duration;
    const fadeIn = Math.min(1, progress * 4); // Fade in over first 25%
    const fadeOut = Math.max(0, 1 - (progress - 0.75) * 4); // Fade out over last 25%
    const alpha = Math.min(fadeIn, fadeOut);

    // Draw a simple centered indicator
    const centerX = this.canvas.width / 2;
    const centerY = this.canvas.height / 2;

    this.ctx.save();
    this.ctx.globalAlpha = alpha * 0.5;
    this.ctx.font = "48px sans-serif";
    this.ctx.textAlign = "center";
    this.ctx.textBaseline = "middle";

    // Draw effect emoji based on type
    const emojis: Record<VisualEffectType, string> = {
      fireworks: "🎆",
      hearts: "❤️",
      thumbsUp: "👍",
      confetti: "🎊",
      spaghettiMonster: "🍝",
      sparkles: "✨",
      whaleAndPetunias: "🐋",
      timeToPause: "⏸️",
      sparta: "⚔️",
      neversleeps: "💀",
    };

    this.ctx.fillText(emojis[this.effect.name] || "✨", centerX, centerY);
    this.ctx.restore();
  }

  /**
   * Resize canvas to match window
   */
  resize(): void {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  /**
   * Check if currently animating
   */
  isAnimating(): boolean {
    return this.animationId !== null;
  }

  /**
   * Get reduced motion preference
   */
  isReducedMotion(): boolean {
    return this.reducedMotion;
  }
}

// =============================================================================
// Utility functions for particle effects
// =============================================================================

/**
 * Random number between min and max
 */
export function random(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

/**
 * Random integer between min and max (inclusive)
 */
export function randomInt(min: number, max: number): number {
  return Math.floor(random(min, max + 1));
}

/**
 * Pick random element from array
 */
export function randomPick<T>(arr: T[]): T {
  const index = randomInt(0, arr.length - 1);
  const item = arr[index];
  if (item === undefined) {
    throw new Error("randomPick: array access returned undefined");
  }
  return item;
}

/**
 * Linear interpolation
 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Ease out cubic
 */
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Ease in out cubic
 */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Convert HSL to RGB hex string
 */
export function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * Create a gradient of colors
 */
export function createColorGradient(colors: string[], steps: number): string[] {
  const gradient: string[] = [];
  const segmentSize = (colors.length - 1) / (steps - 1);

  for (let i = 0; i < steps; i++) {
    const segment = Math.min(Math.floor(i * segmentSize), colors.length - 2);
    // Note: t would be used for interpolation in a full implementation
    const _t = (i * segmentSize) % 1 || 0;
    const color = colors[segment];
    if (color === undefined) {
      throw new Error("createColorGradient: segment index out of bounds");
    }
    gradient.push(color); // Simplified - just pick nearest color
  }

  return gradient;
}

/**
 * Apply gravity to particle
 */
export function applyGravity(
  particle: Particle,
  gravity: number,
  deltaTime: number,
): void {
  particle.vy += gravity * deltaTime;
}

/**
 * Apply friction to particle
 */
export function applyFriction(
  particle: Particle,
  friction: number,
  deltaTime: number,
): void {
  const factor = Math.pow(friction, deltaTime);
  particle.vx *= factor;
  particle.vy *= factor;
}

/**
 * Update particle position
 */
export function updatePosition(particle: Particle, deltaTime: number): void {
  particle.x += particle.vx * deltaTime;
  particle.y += particle.vy * deltaTime;
  particle.rotation += particle.rotationSpeed * deltaTime;
}

/**
 * Update particle life
 */
export function updateLife(particle: Particle, deltaTime: number): void {
  particle.life -= deltaTime / particle.maxLife;
}

/**
 * Create base particle with defaults
 */
export function createParticle(overrides: Partial<Particle> = {}): Particle {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 1,
    maxLife: 1,
    size: 10,
    color: "#ffffff",
    rotation: 0,
    rotationSpeed: 0,
    alpha: 1,
    ...overrides,
  };
}
