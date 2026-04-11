// Soundboard types (F027)

/**
 * A sound uploaded to a server's soundboard
 */
export interface ServerSound {
  id: string;
  serverId: string;
  name: string;
  filename: string;
  s3Key: string;
  duration: number; // milliseconds
  size: number; // bytes
  contentType: string;
  uploaderId: string;
  volume: number; // default playback volume 0-100
  playCount: number;
  createdAt: Date;
}

/**
 * ServerSound with public URL for frontend use
 */
export interface ServerSoundWithUrl {
  id: string;
  serverId: string;
  name: string;
  filename: string;
  duration: number; // milliseconds
  size: number; // bytes
  contentType: string;
  uploaderId: string;
  volume: number; // default playback volume 0-100
  playCount: number;
  createdAt: Date;
  url: string;
  uploaderName?: string; // Optional uploader display name
}

/**
 * A user's favorite sound on a server
 */
export interface UserSoundFavorite {
  soundId: string;
  userId: string;
  serverId: string;
  createdAt: Date;
}

/**
 * Soundboard settings for a user (per-server preferences)
 */
export interface SoundboardSettings {
  defaultVolume: number; // 0-100
  showFavoritesFirst: boolean;
}

/**
 * Soundboard validation constraints
 */
export const SOUNDBOARD_LIMITS = {
  MAX_FILE_SIZE: 5 * 1024 * 1024, // 5MB
  MAX_DURATION: 30 * 1000, // 30 seconds in milliseconds
  MAX_NAME_LENGTH: 64,
  MAX_SOUNDS_PER_SERVER: 100,
} as const;

/**
 * Allowed audio MIME types for soundboard uploads
 */
export const SOUNDBOARD_ALLOWED_TYPES = [
  "audio/mpeg", // MP3
  "audio/wav", // WAV
  "audio/ogg", // OGG
  "audio/aac", // AAC
  "audio/mp4", // M4A
  "audio/x-wav", // Alternative WAV MIME
  "audio/x-m4a", // Alternative M4A MIME
] as const;

export type SoundboardAllowedType = (typeof SOUNDBOARD_ALLOWED_TYPES)[number];

// =============================================================================
// WebSocket Event Types for Soundboard Broadcasting
// =============================================================================

/**
 * Client -> Server: Request to play a sound to channel participants
 */
export interface SoundPlayPayload {
  type: "sound:play";
  channelId: string;
  soundId: string;
}

/**
 * Server -> Client: Sound played notification broadcast to channel
 */
export interface SoundPlayedEvent {
  type: "sound:played";
  channelId: string;
  serverId: string;
  sound: {
    id: string;
    name: string;
    url: string;
    volume: number;
    duration: number;
  };
  playedBy: {
    userId: string;
    username: string;
  };
}
