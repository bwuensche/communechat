// Audio notification types (F018)

/**
 * All sound events that can trigger audio playback
 */
export type SoundEvent =
  // Message sounds
  | 'message:sent'        // Own message confirmed
  | 'message:received'    // New message in inactive channel/DM
  | 'mention:received'    // @username or @everyone mention
  | 'dm:received'         // DM notification (when not viewing that DM)
  // Voice sounds
  | 'voice:join'          // User joined your voice channel
  | 'voice:leave'         // User left your voice channel
  | 'voice:connected'     // You connected to voice
  // Interaction sounds
  | 'reaction:received'   // Reaction on your message
  | 'thread:reply'        // Reply in thread you're involved in
  | 'upload:complete'     // File upload finished
  // System sounds
  | 'error';              // Error notification

/**
 * Settings for an individual sound
 */
export interface SoundSettings {
  /** Whether this sound is enabled */
  enabled: boolean;
  /** Volume level 0-100 (relative to master) */
  volume: number;
}

/**
 * Full audio preferences configuration
 */
export interface AudioPreferences {
  /** Global mute toggle */
  masterEnabled: boolean;
  /** Master volume 0-100 */
  masterVolume: number;
  /** Auto-mute when user status is DND */
  respectDnd: boolean;
  /** Per-sound settings */
  sounds: Record<SoundEvent, SoundSettings>;
}

/**
 * Sound metadata for UI display
 */
export interface SoundMetadata {
  /** Sound event identifier */
  id: SoundEvent;
  /** Display name */
  name: string;
  /** Description for settings UI */
  description: string;
  /** Category for grouping in settings */
  category: 'messages' | 'voice' | 'interactions' | 'system';
  /** Whether enabled by default */
  defaultEnabled: boolean;
  /** Default volume level */
  defaultVolume: number;
}

/**
 * All available sounds with their metadata
 */
export const SOUND_METADATA: SoundMetadata[] = [
  // Messages
  {
    id: 'message:sent',
    name: 'Message Sent',
    description: 'Confirmation when your message is sent',
    category: 'messages',
    defaultEnabled: true,
    defaultVolume: 50,
  },
  {
    id: 'message:received',
    name: 'Message Received',
    description: 'Notification for new messages in inactive channels',
    category: 'messages',
    defaultEnabled: true,
    defaultVolume: 70,
  },
  {
    id: 'mention:received',
    name: 'Mention',
    description: 'Alert when someone @mentions you',
    category: 'messages',
    defaultEnabled: true,
    defaultVolume: 80,
  },
  {
    id: 'dm:received',
    name: 'Direct Message',
    description: 'Notification for new direct messages',
    category: 'messages',
    defaultEnabled: true,
    defaultVolume: 80,
  },
  // Voice
  {
    id: 'voice:join',
    name: 'User Joined',
    description: 'Sound when someone joins your voice channel',
    category: 'voice',
    defaultEnabled: true,
    defaultVolume: 60,
  },
  {
    id: 'voice:leave',
    name: 'User Left',
    description: 'Sound when someone leaves your voice channel',
    category: 'voice',
    defaultEnabled: true,
    defaultVolume: 60,
  },
  {
    id: 'voice:connected',
    name: 'Connected',
    description: 'Confirmation when you join a voice channel',
    category: 'voice',
    defaultEnabled: true,
    defaultVolume: 70,
  },
  // Interactions
  {
    id: 'reaction:received',
    name: 'Reaction',
    description: 'Sound when someone reacts to your message',
    category: 'interactions',
    defaultEnabled: false,
    defaultVolume: 40,
  },
  {
    id: 'thread:reply',
    name: 'Thread Reply',
    description: 'Notification for replies in your threads',
    category: 'interactions',
    defaultEnabled: false,
    defaultVolume: 50,
  },
  {
    id: 'upload:complete',
    name: 'Upload Complete',
    description: 'Sound when file upload finishes',
    category: 'interactions',
    defaultEnabled: false,
    defaultVolume: 50,
  },
  // System
  {
    id: 'error',
    name: 'Error',
    description: 'Alert for errors and failed actions',
    category: 'system',
    defaultEnabled: true,
    defaultVolume: 60,
  },
];

/**
 * Get default audio preferences
 */
export function getDefaultAudioPreferences(): AudioPreferences {
  const sounds = {} as Record<SoundEvent, SoundSettings>;

  for (const meta of SOUND_METADATA) {
    sounds[meta.id] = {
      enabled: meta.defaultEnabled,
      volume: meta.defaultVolume,
    };
  }

  return {
    masterEnabled: true,
    masterVolume: 70,
    respectDnd: true,
    sounds,
  };
}

/**
 * Sound file paths (relative to /sounds/)
 * Generated using scripts/generate-notification-sounds.ts
 */
export const SOUND_FILES: Record<SoundEvent, string> = {
  'message:sent': 'message-send.wav',
  'message:received': 'message-receive.wav',
  'mention:received': 'mention.wav',
  'dm:received': 'dm-receive.wav',
  'voice:join': 'voice-join.wav',
  'voice:leave': 'voice-leave.wav',
  'voice:connected': 'voice-connected.wav',
  'reaction:received': 'reaction-add.wav',
  'thread:reply': 'thread-reply.wav',
  'upload:complete': 'upload-complete.wav',
  'error': 'error.wav',
};

/**
 * Category display names
 */
export const SOUND_CATEGORIES = {
  messages: 'Messages',
  voice: 'Voice',
  interactions: 'Interactions',
  system: 'System',
} as const;
