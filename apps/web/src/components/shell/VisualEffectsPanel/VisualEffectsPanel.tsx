// Visual Effects Panel component (F028)
// Panel for selecting and triggering visual effects

import { useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useVisualEffectsStore } from "../../../stores/visualEffects";
import { EffectButton } from "./EffectButton";
import type { VisualEffectType } from "@commune/types";
import styles from "./VisualEffectsPanel.module.css";

interface VisualEffectsPanelProps {
  serverId: string;
  channelId: string;
  hasPermission: boolean;
  onClose: () => void;
}

/**
 * Effect configuration for the panel
 */
const EFFECTS: Array<{
  type: VisualEffectType;
  label: string;
  emoji: string;
  description: string;
}> = [
  {
    type: "fireworks",
    label: "Fireworks",
    emoji: "🎆",
    description: "Colorful bursts light up the sky",
  },
  {
    type: "hearts",
    label: "Hearts",
    emoji: "❤️",
    description: "Floating hearts rise with love",
  },
  {
    type: "thumbsUp",
    label: "Thumbs Up",
    emoji: "👍",
    description: "Show your approval",
  },
  {
    type: "confetti",
    label: "Confetti",
    emoji: "🎊",
    description: "Celebrate with colorful confetti",
  },
  {
    type: "sparkles",
    label: "Sparkles",
    emoji: "✨",
    description: "Magical sparkles twinkle across the screen",
  },
  {
    type: "spaghettiMonster",
    label: "FSM",
    emoji: "🍝",
    description: "His Noodly Appendage blesses you",
  },
  {
    type: "whaleAndPetunias",
    label: "Whale & Petunias",
    emoji: "🐋",
    description: "Oh no, not again...",
  },
  {
    type: "timeToPause",
    label: "Time to Pause",
    emoji: "⏸️",
    description: "Take a moment to breathe",
  },
  {
    type: "sparta",
    label: "Sparta",
    emoji: "⚔️",
    description: "THIS IS SPARTA!",
  },
  {
    type: "neversleeps",
    label: "Never Sleeps",
    emoji: "💀",
    description: "Horror effect inspired by The Ring",
  },
];

const COOLDOWN_MS = 5000;

export function VisualEffectsPanel({
  serverId,
  channelId,
  hasPermission,
  onClose,
}: VisualEffectsPanelProps) {
  const {
    triggerEffect,
    effectVolume,
    setEffectVolume,
    soundEnabled,
    setSoundEnabled,
    effectsEnabled,
    setEffectsEnabled,
  } = useVisualEffectsStore(
    useShallow((s) => ({
      triggerEffect: s.triggerEffect,
      effectVolume: s.effectVolume,
      setEffectVolume: s.setEffectVolume,
      soundEnabled: s.soundEnabled,
      setSoundEnabled: s.setSoundEnabled,
      effectsEnabled: s.effectsEnabled,
      setEffectsEnabled: s.setEffectsEnabled,
    })),
  );

  const handleTriggerEffect = useCallback(
    (type: VisualEffectType) => {
      if (!hasPermission) return;
      triggerEffect(type, channelId, serverId);
    },
    [hasPermission, triggerEffect, channelId, serverId],
  );

  return (
    <div className={styles.panel}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <svg
            className={styles.headerIcon}
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M7.5 5.6L10 7 8.6 4.5 10 2 7.5 3.4 5 2l1.4 2.5L5 7zm12 9.8L17 14l1.4 2.5L17 19l2.5-1.4L22 19l-1.4-2.5L22 14zM22 2l-2.5 1.4L17 2l1.4 2.5L17 7l2.5-1.4L22 7l-1.4-2.5zm-7.63 5.29a.996.996 0 0 0-1.41 0L1.29 18.96a.996.996 0 0 0 0 1.41l2.34 2.34c.39.39 1.02.39 1.41 0L16.7 11.05a.996.996 0 0 0 0-1.41l-2.33-2.35zm-1.03 5.49l-2.12-2.12 2.44-2.44 2.12 2.12-2.44 2.44z" />
          </svg>
          <h2 className={styles.title}>Effects</h2>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close effects panel"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      {/* Controls */}
      <div className={styles.controls}>
        {/* Master toggle */}
        <label className={styles.toggleRow}>
          <span className={styles.toggleLabel}>Show effects</span>
          <input
            type="checkbox"
            checked={effectsEnabled}
            onChange={(e) => setEffectsEnabled(e.target.checked)}
            className={styles.checkbox}
          />
          <span className={styles.toggle} />
        </label>

        {/* Sound toggle */}
        <label className={styles.toggleRow}>
          <span className={styles.toggleLabel}>Play sounds</span>
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(e) => setSoundEnabled(e.target.checked)}
            className={styles.checkbox}
          />
          <span className={styles.toggle} />
        </label>

        {/* Volume slider */}
        <div className={styles.volumeControl}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            className={styles.volumeIcon}
          >
            <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
          </svg>
          <input
            type="range"
            min="0"
            max="100"
            value={effectVolume}
            onChange={(e) => setEffectVolume(Number(e.target.value))}
            className={styles.volumeSlider}
            disabled={!soundEnabled}
          />
          <span className={styles.volumeValue}>{effectVolume}%</span>
        </div>
      </div>

      {/* Permission warning */}
      {!hasPermission && (
        <div className={styles.warningBanner}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" />
          </svg>
          <span>
            You need the "Use Visual Effects" permission to send effects
          </span>
        </div>
      )}

      {/* Effects description */}
      <p className={styles.description}>
        Send visual effects that everyone in the channel can see!
      </p>

      {/* Effect Grid */}
      <div className={styles.effectGrid}>
        {EFFECTS.map((effect) => (
          <EffectButton
            key={effect.type}
            type={effect.type}
            label={effect.label}
            emoji={effect.emoji}
            onTrigger={() => handleTriggerEffect(effect.type)}
            disabled={!hasPermission || !effectsEnabled}
            cooldownMs={COOLDOWN_MS}
          />
        ))}
      </div>

      {/* Footer hint */}
      <div className={styles.footer}>
        <p className={styles.footerHint}>Effects have a 5 second cooldown</p>
      </div>
    </div>
  );
}
