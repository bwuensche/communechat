// User settings types (F019)

/**
 * Screen share quality presets
 */
export type ScreenShareQuality =
  | "720p30"
  | "1080p30"
  | "1080p60"
  | "1440p30"
  | "1440p60";

/**
 * Theme options
 */
export type ThemeOption = "dark" | "light" | "system";

/**
 * Message display density
 */
export type MessageDisplayMode = "cozy" | "compact";

/**
 * Font size options
 */
export type FontSizeOption = "small" | "medium" | "large";

/**
 * Visibility options for privacy settings
 */
export type VisibilityOption = "everyone" | "friends" | "nobody";

/**
 * Media device info (simplified from MediaDeviceInfo)
 */
export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: "audioinput" | "audiooutput" | "videoinput";
}

/**
 * Device selection settings
 */
export interface DeviceSettings {
  /** Selected audio input device ID (null = system default) */
  audioInput: string | null;
  /** Selected audio output device ID (null = system default) */
  audioOutput: string | null;
  /** Selected video input device ID (null = system default) */
  videoInput: string | null;
}

/**
 * Voice and video processing settings
 */
export interface VoiceSettings {
  /** Enable echo cancellation */
  echoCancellation: boolean;
  /** Enable noise suppression */
  noiseSuppression: boolean;
  /** Enable automatic gain control */
  autoGainControl: boolean;
  /** Voice activation sensitivity (0-100, higher = more sensitive) */
  voiceSensitivity: number;
  /** Push-to-talk keybind (null = disabled) */
  pushToTalkKey: string | null;
  /** Default screen share quality */
  defaultScreenShareQuality: ScreenShareQuality;
  /** Enable noise gate (mutes mic when audio level is below sensitivity threshold) */
  noiseGateEnabled: boolean;
}

/**
 * Appearance settings
 */
export interface AppearanceSettings {
  /** Color theme */
  theme: ThemeOption;
  /** Reduce UI spacing for more content */
  compactMode: boolean;
  /** Minimize animations for accessibility */
  reducedMotion: boolean;
  /** Message display density */
  messageDisplay: MessageDisplayMode;
  /** Base font size */
  fontSize: FontSizeOption;
}

/**
 * Notification type toggles
 */
export interface NotificationTypeSettings {
  /** New messages in channels */
  messages: boolean;
  /** @mentions and @everyone */
  mentions: boolean;
  /** Direct messages */
  directMessages: boolean;
  /** Voice channel activity */
  voiceActivity: boolean;
}

/**
 * Quiet hours configuration
 */
export interface QuietHoursSettings {
  /** Enable quiet hours */
  enabled: boolean;
  /** Start time (HH:MM format) */
  start: string;
  /** End time (HH:MM format) */
  end: string;
}

/**
 * Desktop notification settings
 */
export interface NotificationSettings {
  /** Enable desktop notifications */
  desktopEnabled: boolean;
  /** Per-type notification toggles */
  types: NotificationTypeSettings;
  /** Quiet hours configuration */
  quietHours: QuietHoursSettings;
}

/**
 * Privacy settings
 */
export interface PrivacySettings {
  /** Who can see your online status */
  showActivityStatus: VisibilityOption;
  /** Show typing indicators to others */
  showTypingIndicator: boolean;
  /** Who can send you direct messages */
  allowDirectMessages: VisibilityOption;
}

/**
 * Complete user settings
 */
export interface UserSettings {
  devices: DeviceSettings;
  voice: VoiceSettings;
  appearance: AppearanceSettings;
  notifications: NotificationSettings;
  privacy: PrivacySettings;
}

/**
 * Default device settings
 */
export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  audioInput: null,
  audioOutput: null,
  videoInput: null,
};

/**
 * Default voice settings
 */
export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  voiceSensitivity: 50,
  pushToTalkKey: null,
  defaultScreenShareQuality: "1080p30",
  noiseGateEnabled: false,
};

/**
 * Default appearance settings
 */
export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  theme: "dark",
  compactMode: false,
  reducedMotion: false,
  messageDisplay: "cozy",
  fontSize: "medium",
};

/**
 * Default notification settings
 */
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  desktopEnabled: false,
  types: {
    messages: true,
    mentions: true,
    directMessages: true,
    voiceActivity: true,
  },
  quietHours: {
    enabled: false,
    start: "22:00",
    end: "08:00",
  },
};

/**
 * Default privacy settings
 */
export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  showActivityStatus: "everyone",
  showTypingIndicator: true,
  allowDirectMessages: "everyone",
};

/**
 * Get default user settings
 */
export function getDefaultUserSettings(): UserSettings {
  return {
    devices: { ...DEFAULT_DEVICE_SETTINGS },
    voice: { ...DEFAULT_VOICE_SETTINGS },
    appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
    notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
    privacy: { ...DEFAULT_PRIVACY_SETTINGS },
  };
}

/**
 * Font size CSS values
 */
export const FONT_SIZE_VALUES: Record<FontSizeOption, string> = {
  small: "14px",
  medium: "16px",
  large: "18px",
};

/**
 * Screen share quality display names
 */
export const SCREEN_SHARE_QUALITY_LABELS: Record<ScreenShareQuality, string> = {
  "720p30": "720p 30fps",
  "1080p30": "1080p 30fps",
  "1080p60": "1080p 60fps",
  "1440p30": "1440p 30fps",
  "1440p60": "1440p 60fps",
};

// ============================================================================
// Server & Platform Settings (F053)
// ============================================================================

/**
 * Ordered list of screen share quality presets (lowest to highest)
 */
export const SCREEN_SHARE_QUALITY_ORDER: ScreenShareQuality[] = [
  "720p30",
  "1080p30",
  "1080p60",
  "1440p30",
  "1440p60",
];

/**
 * Returns the lower of two quality presets based on ordering.
 * Caps `requested` quality to the minimum of all provided caps.
 */
export function capScreenShareQuality(
  requested: ScreenShareQuality,
  ...caps: (ScreenShareQuality | undefined)[]
): ScreenShareQuality {
  const order = SCREEN_SHARE_QUALITY_ORDER;
  let maxIndex = order.indexOf(requested);
  for (const cap of caps) {
    if (cap !== undefined) {
      const capIndex = order.indexOf(cap);
      if (capIndex >= 0 && capIndex < maxIndex) {
        maxIndex = capIndex;
      }
    }
  }
  return order[maxIndex] ?? requested;
}

/**
 * Settings configurable per-server by the server owner
 */
export interface ServerSettings {
  /** Max screen share quality allowed (undefined = no limit) */
  maxScreenShareQuality?: ScreenShareQuality;
  /** Max file upload size in MB (undefined = platform default) */
  fileUploadMaxSizeMb?: number;
  /** Whether screen sharing is enabled */
  screenShareEnabled?: boolean;
  /** Whether file uploads are enabled */
  fileUploadEnabled?: boolean;
  /**
   * F063: Max artifact versions retained per artifact.
   * Default 50, valid range {@link ARTIFACT_RETENTION_CAP_MIN}–{@link ARTIFACT_RETENTION_CAP_MAX}.
   * The pruning logic reads this value at save time; older versions are silently dropped once exceeded.
   */
  artifactRetentionCap?: number;
}

/**
 * F063: Minimum allowed value for `artifactRetentionCap` — prevents users from
 * setting it so low that normal editing becomes painful.
 */
export const ARTIFACT_RETENTION_CAP_MIN = 5;
/**
 * F063: Maximum allowed value for `artifactRetentionCap` — bounds worst-case
 * storage per artifact (`MAX × content_max_size`).
 */
export const ARTIFACT_RETENTION_CAP_MAX = 500;
/** F063: Default `artifactRetentionCap` if the server has not customized it. */
export const ARTIFACT_RETENTION_CAP_DEFAULT = 50;

/**
 * F063: Clamp a user-supplied retention cap into the valid range.
 * Non-integers are rounded down; values outside the range snap to the nearest bound.
 */
export function clampArtifactRetentionCap(value: number): number {
  if (!Number.isFinite(value)) return ARTIFACT_RETENTION_CAP_DEFAULT;
  const rounded = Math.floor(value);
  if (rounded < ARTIFACT_RETENTION_CAP_MIN) return ARTIFACT_RETENTION_CAP_MIN;
  if (rounded > ARTIFACT_RETENTION_CAP_MAX) return ARTIFACT_RETENTION_CAP_MAX;
  return rounded;
}

/**
 * F063: Resolve a server's effective retention cap, falling back to the default
 * when unset. Always returns a value in the valid range (defensive clamping).
 */
export function resolveArtifactRetentionCap(
  settings: ServerSettings | null | undefined,
): number {
  const raw = settings?.artifactRetentionCap;
  if (raw === undefined) return ARTIFACT_RETENTION_CAP_DEFAULT;
  return clampArtifactRetentionCap(raw);
}

/**
 * Platform-wide settings configured by global admins
 */
export interface PlatformSettings {
  /** Platform-wide max screen share quality */
  maxScreenShareQuality?: ScreenShareQuality;
  /** Platform-wide max file upload size in MB */
  fileUploadMaxSizeMb?: number;
  /** Whether user self-registration is enabled (can be overridden by REGISTRATION_ENABLED env var) */
  registrationEnabled?: boolean;
}

export const DEFAULT_SERVER_SETTINGS: Required<ServerSettings> = {
  maxScreenShareQuality: "1440p60",
  fileUploadMaxSizeMb: 25,
  screenShareEnabled: true,
  fileUploadEnabled: true,
  artifactRetentionCap: ARTIFACT_RETENTION_CAP_DEFAULT, // F063
};

export const DEFAULT_PLATFORM_SETTINGS: Required<PlatformSettings> = {
  maxScreenShareQuality: "1440p60",
  fileUploadMaxSizeMb: 25,
  registrationEnabled: true,
};
