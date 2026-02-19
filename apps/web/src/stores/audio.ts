// Audio notification state management (F018)

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  SoundEvent,
  AudioPreferences,
  SoundSettings,
} from "@commune/types";
import { getDefaultAudioPreferences, SOUND_METADATA } from "@commune/types";
import { audioService } from "../services/audio";
import { usePresenceStore } from "./presence";

interface AudioState {
  // Preferences
  preferences: AudioPreferences;

  // State
  isInitialized: boolean;

  // Actions - Master controls
  setMasterEnabled: (enabled: boolean) => void;
  setMasterVolume: (volume: number) => void;
  setRespectDnd: (respect: boolean) => void;

  // Actions - Individual sounds
  setSoundEnabled: (sound: SoundEvent, enabled: boolean) => void;
  setSoundVolume: (sound: SoundEvent, volume: number) => void;

  // Actions - Playback
  playSound: (sound: SoundEvent) => Promise<void>;
  previewSound: (sound: SoundEvent) => Promise<void>;

  // Actions - Management
  resetToDefaults: () => void;
  init: () => void;
}

/**
 * Calculate effective volume for a sound
 * Returns value between 0 and 1
 */
function calculateVolume(
  preferences: AudioPreferences,
  sound: SoundEvent,
): number {
  const masterVolume = preferences.masterVolume / 100;
  const soundVolume = preferences.sounds[sound]?.volume ?? 70;
  return masterVolume * (soundVolume / 100);
}

/**
 * Check if a sound should be played based on current state
 */
function shouldPlaySound(
  preferences: AudioPreferences,
  sound: SoundEvent,
): boolean {
  // Check master enabled
  if (!preferences.masterEnabled) {
    return false;
  }

  // Check DND status
  if (preferences.respectDnd) {
    const { myStatus } = usePresenceStore.getState();
    if (myStatus === "dnd") {
      return false;
    }
  }

  // Check individual sound enabled
  const soundSettings = preferences.sounds[sound];
  if (!soundSettings?.enabled) {
    return false;
  }

  return true;
}

export const useAudioStore = create<AudioState>()(
  persist(
    (set, get) => ({
      preferences: getDefaultAudioPreferences(),
      isInitialized: false,

      setMasterEnabled: (enabled: boolean) => {
        set((state) => ({
          preferences: {
            ...state.preferences,
            masterEnabled: enabled,
          },
        }));
      },

      setMasterVolume: (volume: number) => {
        // Clamp volume between 0 and 100
        const clampedVolume = Math.max(0, Math.min(100, volume));
        set((state) => ({
          preferences: {
            ...state.preferences,
            masterVolume: clampedVolume,
          },
        }));
      },

      setRespectDnd: (respect: boolean) => {
        set((state) => ({
          preferences: {
            ...state.preferences,
            respectDnd: respect,
          },
        }));
      },

      setSoundEnabled: (sound: SoundEvent, enabled: boolean) => {
        set((state) => ({
          preferences: {
            ...state.preferences,
            sounds: {
              ...state.preferences.sounds,
              [sound]: {
                ...state.preferences.sounds[sound],
                enabled,
              },
            },
          },
        }));
      },

      setSoundVolume: (sound: SoundEvent, volume: number) => {
        // Clamp volume between 0 and 100
        const clampedVolume = Math.max(0, Math.min(100, volume));
        set((state) => ({
          preferences: {
            ...state.preferences,
            sounds: {
              ...state.preferences.sounds,
              [sound]: {
                ...state.preferences.sounds[sound],
                volume: clampedVolume,
              },
            },
          },
        }));
      },

      playSound: async (sound: SoundEvent) => {
        const { preferences } = get();

        if (!shouldPlaySound(preferences, sound)) {
          return;
        }

        const volume = calculateVolume(preferences, sound);
        await audioService.play(sound, volume);
      },

      previewSound: async (sound: SoundEvent) => {
        const { preferences } = get();
        const volume = calculateVolume(preferences, sound);
        await audioService.playPreview(sound, volume);
      },

      resetToDefaults: () => {
        set({ preferences: getDefaultAudioPreferences() });
      },

      init: () => {
        const { isInitialized, preferences } = get();

        if (isInitialized) return;

        // Preload high-priority sounds
        const highPrioritySounds: SoundEvent[] = [
          "message:sent",
          "message:received",
          "mention:received",
          "dm:received",
        ];

        // Only preload enabled sounds
        const enabledSounds = highPrioritySounds.filter(
          (sound) => preferences.sounds[sound]?.enabled,
        );

        if (enabledSounds.length > 0) {
          audioService.preload(enabledSounds).catch(console.error);
        }

        // Set up error handler
        audioService.setOptions({
          onError: (error, sound) => {
            console.warn(`Audio playback error for ${sound}:`, error.message);
          },
        });

        set({ isInitialized: true });
      },
    }),
    {
      name: "commune:audioPreferences",
      partialize: (state) => ({
        preferences: state.preferences,
      }),
      // Merge function to handle missing sound settings after updates
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<AudioState>;
        const defaults = getDefaultAudioPreferences();

        // Ensure all sound settings exist (handles new sounds added in updates)
        const mergedSounds = { ...defaults.sounds };
        if (persisted.preferences?.sounds) {
          for (const [key, value] of Object.entries(
            persisted.preferences.sounds,
          )) {
            if (key in mergedSounds) {
              mergedSounds[key as SoundEvent] = value as SoundSettings;
            }
          }
        }

        return {
          ...currentState,
          preferences: {
            ...defaults,
            ...persisted.preferences,
            sounds: mergedSounds,
          },
        };
      },
    },
  ),
);

/**
 * Get sounds grouped by category for settings UI
 */
export function getSoundsByCategory() {
  const categories = {
    messages: [] as typeof SOUND_METADATA,
    voice: [] as typeof SOUND_METADATA,
    interactions: [] as typeof SOUND_METADATA,
    system: [] as typeof SOUND_METADATA,
  };

  for (const meta of SOUND_METADATA) {
    categories[meta.category].push(meta);
  }

  return categories;
}
