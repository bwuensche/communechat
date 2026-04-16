// Visual Effects Overlay component (F028)
// Renders full-screen canvas for particle effects

import { useEffect, useRef, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useVisualEffectsStore } from "../../../stores/visualEffects";
import { ParticleSystem, getEffectDefinition } from "./effects";
import type { VisualEffect } from "@commune/types";
import styles from "./VisualEffectsOverlay.module.css";

export function VisualEffectsOverlay() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particleSystemRef = useRef<ParticleSystem | null>(null);
  const currentEffectRef = useRef<string | null>(null);

  const { activeEffects, removeEffect, effectsEnabled } = useVisualEffectsStore(
    useShallow((s) => ({
      activeEffects: s.activeEffects,
      removeEffect: s.removeEffect,
      effectsEnabled: s.effectsEnabled,
    })),
  );

  // Initialize particle system
  useEffect(() => {
    if (!canvasRef.current) return;

    const canvas = canvasRef.current;
    particleSystemRef.current = new ParticleSystem(canvas);

    // Set initial size
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      particleSystemRef.current?.resize();
    };
    resize();

    // Handle window resize
    window.addEventListener("resize", resize);

    return () => {
      window.removeEventListener("resize", resize);
      particleSystemRef.current?.stop();
    };
  }, []);

  // Play effect
  const playEffect = useCallback(
    (effect: VisualEffect) => {
      if (!particleSystemRef.current || !effectsEnabled) {
        return;
      }

      // Don't interrupt current effect if same type
      if (currentEffectRef.current === effect.id) {
        return;
      }

      const definition = getEffectDefinition(effect.type);
      currentEffectRef.current = effect.id;

      particleSystemRef.current.start(definition, () => {
        currentEffectRef.current = null;
        removeEffect(effect.id);
      });
    },
    [effectsEnabled, removeEffect],
  );

  // Handle active effects changes
  useEffect(() => {
    if (activeEffects.length === 0) {
      particleSystemRef.current?.stop();
      currentEffectRef.current = null;
      return;
    }

    // Play the most recent effect
    const latestEffect = activeEffects[activeEffects.length - 1];
    if (latestEffect && currentEffectRef.current !== latestEffect.id) {
      playEffect(latestEffect);
    }
  }, [activeEffects, playEffect]);

  // Get attribution for current effect
  const currentEffect = activeEffects.find(
    (e) => e.id === currentEffectRef.current,
  );

  // Check if we should show the overlay (but always render canvas for initialization)
  const isActive =
    activeEffects.length > 0 || particleSystemRef.current?.isAnimating();

  return (
    <div
      className={styles.overlay}
      style={{ display: isActive ? undefined : "none" }}
    >
      <canvas ref={canvasRef} className={styles.canvas} />

      {/* Attribution toast */}
      {currentEffect && (
        <div className={styles.attribution}>
          <span className={styles.attributionEmoji}>
            {getEffectEmoji(currentEffect.type)}
          </span>
          <span className={styles.attributionText}>
            {currentEffect.triggeredBy.username} sent{" "}
            {getEffectLabel(currentEffect.type)}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Get emoji for effect type
 */
function getEffectEmoji(type: string): string {
  const emojis: Record<string, string> = {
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
  return emojis[type] || "✨";
}

/**
 * Get label for effect type
 */
function getEffectLabel(type: string): string {
  const labels: Record<string, string> = {
    fireworks: "Fireworks",
    hearts: "Hearts",
    thumbsUp: "Thumbs Up",
    confetti: "Confetti",
    spaghettiMonster: "Spaghetti Monster",
    sparkles: "Sparkles",
    whaleAndPetunias: "Whale & Petunias",
    timeToPause: "Time to Pause",
    sparta: "This is Sparta!",
    neversleeps: "Never Sleeps",
  };
  return labels[type] || type;
}
