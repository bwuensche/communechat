// Visual Effects state management (F028)

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { VisualEffect, VisualEffectType } from "@commune/types";
import { useWebSocketStore } from "./websocket";
import { audioService } from "../services/audio";

// Effect durations (milliseconds)
const EFFECT_DURATIONS: Record<VisualEffectType, number> = {
  fireworks: 4000,
  hearts: 3000,
  thumbsUp: 3000,
  confetti: 4000,
  spaghettiMonster: 5000,
  sparkles: 3000,
  whaleAndPetunias: 5000,
  timeToPause: 3000,
  sparta: 5000,
  neversleeps: 6000,
};

// Sound files for effects
const EFFECT_SOUNDS: Record<VisualEffectType, string> = {
  fireworks: "/sounds/effect-fireworks.wav",
  hearts: "/sounds/effect-hearts.wav",
  thumbsUp: "/sounds/effect-thumbsup.wav",
  confetti: "/sounds/effect-confetti.wav",
  spaghettiMonster: "/sounds/effect-spaghetti.wav",
  sparkles: "/sounds/effect-sparkles.wav",
  whaleAndPetunias: "/sounds/effect-whale.wav",
  timeToPause: "/sounds/effect-pause.wav",
  sparta: "/sounds/effect-sparta.mp3",
  neversleeps: "/sounds/effect-neversleeps.mp3",
};

interface VisualEffectsSettings {
  effectsEnabled: boolean;
  soundEnabled: boolean;
  effectVolume: number; // 0-100
}

interface VisualEffectsState extends VisualEffectsSettings {
  // Panel state
  panelOpen: Map<string, boolean>; // keyed by serverId

  // Active effects currently playing
  activeEffects: VisualEffect[];

  // Cooldown tracking
  lastTriggered: number; // timestamp of last trigger
  cooldownMs: number;

  // Error state
  error: string | null;

  // Actions - Panel
  togglePanel: (serverId: string) => void;
  closePanel: (serverId: string) => void;
  isPanelOpen: (serverId: string) => boolean;

  // Actions - Effects
  triggerEffect: (
    effectType: VisualEffectType,
    channelId: string,
    serverId: string,
  ) => Promise<void>;
  playEffect: (effect: VisualEffect) => void;
  removeEffect: (effectId: string) => void;
  clearAllEffects: () => void;

  // Actions - Settings
  setEffectsEnabled: (enabled: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setEffectVolume: (volume: number) => void;

  // Helpers
  isOnCooldown: () => boolean;
  getCooldownRemaining: () => number;
  clearError: () => void;
}

const DEFAULT_SETTINGS: VisualEffectsSettings = {
  effectsEnabled: true,
  soundEnabled: true,
  effectVolume: 70,
};

const COOLDOWN_MS = 5000; // 5 seconds between effects

export const useVisualEffectsStore = create<VisualEffectsState>()(
  persist(
    (set, get) => ({
      // Initial state
      ...DEFAULT_SETTINGS,
      panelOpen: new Map(),
      activeEffects: [],
      lastTriggered: 0,
      cooldownMs: COOLDOWN_MS,
      error: null,

      // Panel actions
      togglePanel: (serverId: string) => {
        set((state) => {
          const newPanelOpen = new Map(state.panelOpen);
          const isCurrentlyOpen = newPanelOpen.get(serverId) || false;
          newPanelOpen.set(serverId, !isCurrentlyOpen);
          return { panelOpen: newPanelOpen };
        });
      },

      closePanel: (serverId: string) => {
        set((state) => {
          const newPanelOpen = new Map(state.panelOpen);
          newPanelOpen.set(serverId, false);
          return { panelOpen: newPanelOpen };
        });
      },

      isPanelOpen: (serverId: string) => {
        return get().panelOpen.get(serverId) || false;
      },

      // Effect actions
      triggerEffect: async (
        effectType: VisualEffectType,
        channelId: string,
        _serverId: string,
      ) => {
        const { isOnCooldown, effectsEnabled } = get();

        // Check if effects are enabled
        if (!effectsEnabled) {
          set({ error: "Visual effects are disabled" });
          return;
        }

        // Check cooldown
        if (isOnCooldown()) {
          set({ error: "Please wait before sending another effect" });
          return;
        }

        // Send WebSocket event
        const { send, connected } = useWebSocketStore.getState();
        if (!connected) {
          set({ error: "Not connected to server" });
          return;
        }

        set({ lastTriggered: Date.now(), error: null });

        send({
          type: "effect:trigger",
          channelId,
          effectType,
        });
      },

      playEffect: (effect: VisualEffect) => {
        const { effectsEnabled, soundEnabled, effectVolume } = get();

        // Check if effects are enabled
        if (!effectsEnabled) {
          return;
        }

        // Add to active effects
        set((state) => ({
          activeEffects: [...state.activeEffects, effect],
        }));

        // Play sound if enabled
        if (soundEnabled) {
          const soundUrl = EFFECT_SOUNDS[effect.type];
          if (soundUrl) {
            audioService
              .playSoundboardSound(soundUrl, effectVolume / 100)
              .catch((err) => {
                console.error("Failed to play effect sound:", err);
              });
          }
        }

        // Schedule removal after duration
        setTimeout(() => {
          get().removeEffect(effect.id);
        }, effect.duration);
      },

      removeEffect: (effectId: string) => {
        set((state) => ({
          activeEffects: state.activeEffects.filter((e) => e.id !== effectId),
        }));
      },

      clearAllEffects: () => {
        set({ activeEffects: [] });
      },

      // Settings actions
      setEffectsEnabled: (enabled: boolean) => {
        set({ effectsEnabled: enabled });
        // Clear effects if disabling
        if (!enabled) {
          set({ activeEffects: [] });
        }
      },

      setSoundEnabled: (enabled: boolean) => {
        set({ soundEnabled: enabled });
      },

      setEffectVolume: (volume: number) => {
        set({ effectVolume: Math.max(0, Math.min(100, volume)) });
      },

      // Helpers
      isOnCooldown: () => {
        const { lastTriggered, cooldownMs } = get();
        return Date.now() - lastTriggered < cooldownMs;
      },

      getCooldownRemaining: () => {
        const { lastTriggered, cooldownMs } = get();
        const elapsed = Date.now() - lastTriggered;
        return Math.max(0, cooldownMs - elapsed);
      },

      clearError: () => {
        set({ error: null });
      },
    }),
    {
      name: "commune:visualEffects",
      partialize: (state) => ({
        // Only persist settings, not runtime state
        effectsEnabled: state.effectsEnabled,
        soundEnabled: state.soundEnabled,
        effectVolume: state.effectVolume,
      }),
    },
  ),
);

/**
 * Setup WebSocket event handlers for visual effects
 */
export function setupVisualEffectsHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();

  const handleEffectTriggered = (data: unknown) => {
    const event = data as { type: string; effect: VisualEffect };
    if (event.type === "effect:triggered") {
      useVisualEffectsStore.getState().playEffect(event.effect);
    }
  };

  addHandler("effect:triggered", handleEffectTriggered);

  // Return cleanup function
  return () => {
    removeHandler("effect:triggered", handleEffectTriggered);
  };
}

/**
 * Get effect metadata for display
 */
export function getEffectMetadata(type: VisualEffectType): {
  label: string;
  emoji: string;
  duration: number;
} {
  const metadata: Record<
    VisualEffectType,
    { label: string; emoji: string; duration: number }
  > = {
    fireworks: {
      label: "Fireworks",
      emoji: "🎆",
      duration: EFFECT_DURATIONS.fireworks,
    },
    hearts: { label: "Hearts", emoji: "❤️", duration: EFFECT_DURATIONS.hearts },
    thumbsUp: {
      label: "Thumbs Up",
      emoji: "👍",
      duration: EFFECT_DURATIONS.thumbsUp,
    },
    confetti: {
      label: "Confetti",
      emoji: "🎊",
      duration: EFFECT_DURATIONS.confetti,
    },
    spaghettiMonster: {
      label: "Spaghetti Monster",
      emoji: "🍝",
      duration: EFFECT_DURATIONS.spaghettiMonster,
    },
    sparkles: {
      label: "Sparkles",
      emoji: "✨",
      duration: EFFECT_DURATIONS.sparkles,
    },
    whaleAndPetunias: {
      label: "Whale & Petunias",
      emoji: "🐋",
      duration: EFFECT_DURATIONS.whaleAndPetunias,
    },
    timeToPause: {
      label: "Time to Pause",
      emoji: "⏸️",
      duration: EFFECT_DURATIONS.timeToPause,
    },
    sparta: {
      label: "This is Sparta!",
      emoji: "⚔️",
      duration: EFFECT_DURATIONS.sparta,
    },
    neversleeps: {
      label: "Never Sleeps",
      emoji: "💀",
      duration: EFFECT_DURATIONS.neversleeps,
    },
  };

  return metadata[type];
}

/**
 * All effect types in display order
 */
export const EFFECT_TYPES: VisualEffectType[] = [
  "fireworks",
  "hearts",
  "thumbsUp",
  "confetti",
  "spaghettiMonster",
  "sparkles",
  "whaleAndPetunias",
  "timeToPause",
];
