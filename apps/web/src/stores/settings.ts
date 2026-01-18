// User settings state management (F019)

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  UserSettings,
  NotificationSettings,
  ThemeOption,
  FontSizeOption,
  MessageDisplayMode,
  ScreenShareQuality,
  VisibilityOption,
} from "@commune/types";
import {
  getDefaultUserSettings,
  DEFAULT_DEVICE_SETTINGS,
  DEFAULT_VOICE_SETTINGS,
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PRIVACY_SETTINGS,
  FONT_SIZE_VALUES,
} from "@commune/types";

interface SettingsState {
  settings: UserSettings;

  // Device actions
  setAudioInput: (deviceId: string | null) => void;
  setAudioOutput: (deviceId: string | null) => void;
  setVideoInput: (deviceId: string | null) => void;

  // Voice actions
  setEchoCancellation: (enabled: boolean) => void;
  setNoiseSuppression: (enabled: boolean) => void;
  setAutoGainControl: (enabled: boolean) => void;
  setVoiceSensitivity: (value: number) => void;
  setPushToTalkKey: (key: string | null) => void;
  setDefaultScreenShareQuality: (quality: ScreenShareQuality) => void;
  setNoiseGateEnabled: (enabled: boolean) => void;

  // Appearance actions
  setTheme: (theme: ThemeOption) => void;
  setCompactMode: (enabled: boolean) => void;
  setReducedMotion: (enabled: boolean) => void;
  setMessageDisplay: (mode: MessageDisplayMode) => void;
  setFontSize: (size: FontSizeOption) => void;

  // Notification actions
  setDesktopNotificationsEnabled: (enabled: boolean) => void;
  setNotificationType: (
    type: keyof NotificationSettings["types"],
    enabled: boolean,
  ) => void;
  setQuietHoursEnabled: (enabled: boolean) => void;
  setQuietHoursStart: (time: string) => void;
  setQuietHoursEnd: (time: string) => void;

  // Privacy actions
  setShowActivityStatus: (visibility: VisibilityOption) => void;
  setShowTypingIndicator: (enabled: boolean) => void;
  setAllowDirectMessages: (visibility: VisibilityOption) => void;

  // Bulk actions
  resetDevices: () => void;
  resetVoice: () => void;
  resetAppearance: () => void;
  resetNotifications: () => void;
  resetPrivacy: () => void;
  resetAll: () => void;

  // Apply settings to DOM
  applyAppearanceSettings: () => void;
}

/**
 * Apply theme to document
 */
function applyTheme(theme: ThemeOption) {
  const root = document.documentElement;

  if (theme === "system") {
    const prefersDark = window.matchMedia(
      "(prefers-color-scheme: dark)",
    ).matches;
    root.setAttribute("data-theme", prefersDark ? "dark" : "light");
  } else {
    root.setAttribute("data-theme", theme);
  }
}

/**
 * Apply font size to document
 */
function applyFontSize(size: FontSizeOption) {
  document.documentElement.style.setProperty(
    "--base-font-size",
    FONT_SIZE_VALUES[size],
  );
}

/**
 * Apply reduced motion preference
 */
function applyReducedMotion(reduced: boolean) {
  if (reduced) {
    document.documentElement.classList.add("reduce-motion");
  } else {
    document.documentElement.classList.remove("reduce-motion");
  }
}

/**
 * Apply compact mode
 */
function applyCompactMode(compact: boolean) {
  if (compact) {
    document.documentElement.classList.add("compact-mode");
  } else {
    document.documentElement.classList.remove("compact-mode");
  }
}

/**
 * Apply message display mode
 */
function applyMessageDisplay(mode: MessageDisplayMode) {
  document.documentElement.setAttribute("data-message-display", mode);
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      settings: getDefaultUserSettings(),

      // Device actions
      setAudioInput: (deviceId) => {
        set((state) => ({
          settings: {
            ...state.settings,
            devices: { ...state.settings.devices, audioInput: deviceId },
          },
        }));
      },

      setAudioOutput: (deviceId) => {
        set((state) => ({
          settings: {
            ...state.settings,
            devices: { ...state.settings.devices, audioOutput: deviceId },
          },
        }));
      },

      setVideoInput: (deviceId) => {
        set((state) => ({
          settings: {
            ...state.settings,
            devices: { ...state.settings.devices, videoInput: deviceId },
          },
        }));
      },

      // Voice actions
      setEchoCancellation: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            voice: { ...state.settings.voice, echoCancellation: enabled },
          },
        }));
      },

      setNoiseSuppression: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            voice: { ...state.settings.voice, noiseSuppression: enabled },
          },
        }));
      },

      setAutoGainControl: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            voice: { ...state.settings.voice, autoGainControl: enabled },
          },
        }));
      },

      setVoiceSensitivity: (value) => {
        const clamped = Math.max(0, Math.min(100, value));
        set((state) => ({
          settings: {
            ...state.settings,
            voice: { ...state.settings.voice, voiceSensitivity: clamped },
          },
        }));
      },

      setPushToTalkKey: (key) => {
        set((state) => ({
          settings: {
            ...state.settings,
            voice: { ...state.settings.voice, pushToTalkKey: key },
          },
        }));
      },

      setDefaultScreenShareQuality: (quality) => {
        set((state) => ({
          settings: {
            ...state.settings,
            voice: {
              ...state.settings.voice,
              defaultScreenShareQuality: quality,
            },
          },
        }));
      },

      setNoiseGateEnabled: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            voice: { ...state.settings.voice, noiseGateEnabled: enabled },
          },
        }));
      },

      // Appearance actions
      setTheme: (theme) => {
        set((state) => ({
          settings: {
            ...state.settings,
            appearance: { ...state.settings.appearance, theme },
          },
        }));
        applyTheme(theme);
      },

      setCompactMode: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            appearance: { ...state.settings.appearance, compactMode: enabled },
          },
        }));
        applyCompactMode(enabled);
      },

      setReducedMotion: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            appearance: {
              ...state.settings.appearance,
              reducedMotion: enabled,
            },
          },
        }));
        applyReducedMotion(enabled);
      },

      setMessageDisplay: (mode) => {
        set((state) => ({
          settings: {
            ...state.settings,
            appearance: { ...state.settings.appearance, messageDisplay: mode },
          },
        }));
        applyMessageDisplay(mode);
      },

      setFontSize: (size) => {
        set((state) => ({
          settings: {
            ...state.settings,
            appearance: { ...state.settings.appearance, fontSize: size },
          },
        }));
        applyFontSize(size);
      },

      // Notification actions
      setDesktopNotificationsEnabled: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            notifications: {
              ...state.settings.notifications,
              desktopEnabled: enabled,
            },
          },
        }));
      },

      setNotificationType: (type, enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            notifications: {
              ...state.settings.notifications,
              types: { ...state.settings.notifications.types, [type]: enabled },
            },
          },
        }));
      },

      setQuietHoursEnabled: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            notifications: {
              ...state.settings.notifications,
              quietHours: {
                ...state.settings.notifications.quietHours,
                enabled,
              },
            },
          },
        }));
      },

      setQuietHoursStart: (time) => {
        set((state) => ({
          settings: {
            ...state.settings,
            notifications: {
              ...state.settings.notifications,
              quietHours: {
                ...state.settings.notifications.quietHours,
                start: time,
              },
            },
          },
        }));
      },

      setQuietHoursEnd: (time) => {
        set((state) => ({
          settings: {
            ...state.settings,
            notifications: {
              ...state.settings.notifications,
              quietHours: {
                ...state.settings.notifications.quietHours,
                end: time,
              },
            },
          },
        }));
      },

      // Privacy actions
      setShowActivityStatus: (visibility) => {
        set((state) => ({
          settings: {
            ...state.settings,
            privacy: {
              ...state.settings.privacy,
              showActivityStatus: visibility,
            },
          },
        }));
      },

      setShowTypingIndicator: (enabled) => {
        set((state) => ({
          settings: {
            ...state.settings,
            privacy: {
              ...state.settings.privacy,
              showTypingIndicator: enabled,
            },
          },
        }));
      },

      setAllowDirectMessages: (visibility) => {
        set((state) => ({
          settings: {
            ...state.settings,
            privacy: {
              ...state.settings.privacy,
              allowDirectMessages: visibility,
            },
          },
        }));
      },

      // Reset actions
      resetDevices: () => {
        set((state) => ({
          settings: {
            ...state.settings,
            devices: { ...DEFAULT_DEVICE_SETTINGS },
          },
        }));
      },

      resetVoice: () => {
        set((state) => ({
          settings: {
            ...state.settings,
            voice: { ...DEFAULT_VOICE_SETTINGS },
          },
        }));
      },

      resetAppearance: () => {
        const defaults = { ...DEFAULT_APPEARANCE_SETTINGS };
        set((state) => ({
          settings: {
            ...state.settings,
            appearance: defaults,
          },
        }));
        // Apply defaults
        applyTheme(defaults.theme);
        applyCompactMode(defaults.compactMode);
        applyReducedMotion(defaults.reducedMotion);
        applyMessageDisplay(defaults.messageDisplay);
        applyFontSize(defaults.fontSize);
      },

      resetNotifications: () => {
        set((state) => ({
          settings: {
            ...state.settings,
            notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
          },
        }));
      },

      resetPrivacy: () => {
        set((state) => ({
          settings: {
            ...state.settings,
            privacy: { ...DEFAULT_PRIVACY_SETTINGS },
          },
        }));
      },

      resetAll: () => {
        const defaults = getDefaultUserSettings();
        set({ settings: defaults });
        // Apply appearance defaults
        applyTheme(defaults.appearance.theme);
        applyCompactMode(defaults.appearance.compactMode);
        applyReducedMotion(defaults.appearance.reducedMotion);
        applyMessageDisplay(defaults.appearance.messageDisplay);
        applyFontSize(defaults.appearance.fontSize);
      },

      applyAppearanceSettings: () => {
        const { settings } = get();
        applyTheme(settings.appearance.theme);
        applyCompactMode(settings.appearance.compactMode);
        applyReducedMotion(settings.appearance.reducedMotion);
        applyMessageDisplay(settings.appearance.messageDisplay);
        applyFontSize(settings.appearance.fontSize);
      },
    }),
    {
      name: "commune:userSettings",
      partialize: (state) => ({
        settings: state.settings,
      }),
      // Merge function to handle new settings added in updates
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<SettingsState>;
        const defaults = getDefaultUserSettings();

        return {
          ...currentState,
          settings: {
            devices: { ...defaults.devices, ...persisted.settings?.devices },
            voice: { ...defaults.voice, ...persisted.settings?.voice },
            appearance: {
              ...defaults.appearance,
              ...persisted.settings?.appearance,
            },
            notifications: {
              ...defaults.notifications,
              ...persisted.settings?.notifications,
              types: {
                ...defaults.notifications.types,
                ...persisted.settings?.notifications?.types,
              },
              quietHours: {
                ...defaults.notifications.quietHours,
                ...persisted.settings?.notifications?.quietHours,
              },
            },
            privacy: { ...defaults.privacy, ...persisted.settings?.privacy },
          },
        };
      },
      onRehydrateStorage: () => (state) => {
        // Apply appearance settings after rehydration
        if (state) {
          state.applyAppearanceSettings();
        }
      },
    },
  ),
);

/**
 * Check if currently in quiet hours
 */
export function isInQuietHours(): boolean {
  const { settings } = useSettingsStore.getState();
  const { quietHours } = settings.notifications;

  if (!quietHours.enabled) return false;

  const now = new Date();
  const currentTime = `${now.getHours().toString().padStart(2, "0")}:${now.getMinutes().toString().padStart(2, "0")}`;

  // Handle overnight quiet hours (e.g., 22:00 to 08:00)
  if (quietHours.start > quietHours.end) {
    return currentTime >= quietHours.start || currentTime < quietHours.end;
  }

  // Handle same-day quiet hours (e.g., 14:00 to 16:00)
  return currentTime >= quietHours.start && currentTime < quietHours.end;
}

/**
 * Initialize system theme listener for "system" theme option
 */
export function initSystemThemeListener() {
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  const handleChange = () => {
    const { settings } = useSettingsStore.getState();
    if (settings.appearance.theme === "system") {
      applyTheme("system");
    }
  };

  mediaQuery.addEventListener("change", handleChange);

  return () => {
    mediaQuery.removeEventListener("change", handleChange);
  };
}
