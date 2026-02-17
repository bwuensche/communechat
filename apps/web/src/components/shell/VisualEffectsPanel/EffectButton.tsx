// Effect Button component (F028)
// Individual button for triggering visual effects with hover preview and cooldown

import { useState, useRef, useCallback, useEffect } from "react";
import type { VisualEffectType } from "@commune/types";
import styles from "./EffectButton.module.css";

interface EffectButtonProps {
  type: VisualEffectType;
  label: string;
  emoji: string;
  onTrigger: () => void;
  disabled?: boolean;
  cooldownMs?: number;
}

/**
 * Effect button with animated hover preview and cooldown indicator
 */
export function EffectButton({
  type,
  label,
  emoji,
  onTrigger,
  disabled = false,
  cooldownMs = 5000,
}: EffectButtonProps) {
  const [isHovering, setIsHovering] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const cooldownTimerRef = useRef<number | null>(null);
  const lastTriggerRef = useRef<number>(0);

  const isOnCooldown = cooldownRemaining > 0;

  // Handle cooldown timer
  useEffect(() => {
    if (cooldownRemaining <= 0) {
      if (cooldownTimerRef.current) {
        window.clearInterval(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      }
      return;
    }

    cooldownTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - lastTriggerRef.current;
      const remaining = Math.max(0, cooldownMs - elapsed);
      setCooldownRemaining(remaining);
    }, 100);

    return () => {
      if (cooldownTimerRef.current) {
        window.clearInterval(cooldownTimerRef.current);
      }
    };
  }, [cooldownRemaining, cooldownMs]);

  const handleClick = useCallback(() => {
    if (disabled || isOnCooldown) return;

    lastTriggerRef.current = Date.now();
    setCooldownRemaining(cooldownMs);
    onTrigger();
  }, [disabled, isOnCooldown, cooldownMs, onTrigger]);

  // Calculate cooldown progress (0-1)
  const cooldownProgress = cooldownRemaining / cooldownMs;

  return (
    <button
      className={`${styles.button} ${isOnCooldown ? styles.onCooldown : ""} ${disabled ? styles.disabled : ""}`}
      onClick={handleClick}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      disabled={disabled || isOnCooldown}
      type="button"
      aria-label={`Send ${label} effect`}
      data-effect-type={type}
    >
      {/* Background glow on hover */}
      <div
        className={`${styles.glow} ${isHovering && !isOnCooldown ? styles.glowActive : ""}`}
      />

      {/* Cooldown ring */}
      {isOnCooldown && (
        <svg className={styles.cooldownRing} viewBox="0 0 100 100">
          <circle
            className={styles.cooldownTrack}
            cx="50"
            cy="50"
            r="46"
            fill="none"
            strokeWidth="4"
          />
          <circle
            className={styles.cooldownProgress}
            cx="50"
            cy="50"
            r="46"
            fill="none"
            strokeWidth="4"
            strokeDasharray={`${cooldownProgress * 289} 289`}
            transform="rotate(-90 50 50)"
          />
        </svg>
      )}

      {/* Emoji with animation */}
      <span
        className={`${styles.emoji} ${isHovering && !isOnCooldown ? styles.emojiAnimated : ""}`}
      >
        {emoji}
      </span>

      {/* Label */}
      <span className={styles.label}>{label}</span>

      {/* Cooldown text */}
      {isOnCooldown && (
        <span className={styles.cooldownText}>
          {Math.ceil(cooldownRemaining / 1000)}s
        </span>
      )}

      {/* Particle preview on hover */}
      {isHovering && !isOnCooldown && (
        <div className={styles.previewParticles}>
          <EffectPreview type={type} />
        </div>
      )}
    </button>
  );
}

/**
 * Mini particle preview animation for hover state
 */
function EffectPreview({ type }: { type: VisualEffectType }) {
  // Each effect type has a unique hover preview animation
  const previewClass =
    styles[`preview${type.charAt(0).toUpperCase() + type.slice(1)}`];

  return (
    <div className={`${styles.preview} ${previewClass || ""}`}>
      {/* CSS animations handle the preview effects */}
      <span
        className={styles.particle}
        style={{ "--_delay": "0s" } as React.CSSProperties}
      />
      <span
        className={styles.particle}
        style={{ "--_delay": "0.1s" } as React.CSSProperties}
      />
      <span
        className={styles.particle}
        style={{ "--_delay": "0.2s" } as React.CSSProperties}
      />
      <span
        className={styles.particle}
        style={{ "--_delay": "0.3s" } as React.CSSProperties}
      />
      <span
        className={styles.particle}
        style={{ "--_delay": "0.4s" } as React.CSSProperties}
      />
    </div>
  );
}
