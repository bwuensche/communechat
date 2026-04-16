// Audio validation utilities for soundboard (F027)

import * as musicMetadata from "music-metadata";
import {
  SOUNDBOARD_LIMITS,
  SOUNDBOARD_ALLOWED_TYPES,
  type SoundboardAllowedType,
} from "@commune/types";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "audio"]);

/**
 * Audio metadata extracted from a file
 */
export interface AudioMetadata {
  duration: number; // milliseconds
  format: string;
  channels: number;
  sampleRate: number;
  bitrate?: number;
}

/**
 * Result of audio validation
 */
export type AudioValidationResult =
  | { ok: true; metadata: AudioMetadata }
  | { ok: false; error: AudioValidationError };

export type AudioValidationError =
  | { code: "FILE_TOO_LARGE"; maxSize: number; actualSize: number }
  | { code: "DURATION_TOO_LONG"; maxDuration: number; actualDuration: number }
  | {
      code: "INVALID_TYPE";
      allowedTypes: readonly string[];
      actualType: string;
    }
  | { code: "INVALID_AUDIO"; message: string };

/**
 * Extract metadata from an audio buffer
 */
export async function getAudioMetadata(
  buffer: Buffer,
  mimeType: string,
): Promise<AudioMetadata | null> {
  try {
    const metadata = await musicMetadata.parseBuffer(buffer, { mimeType });

    if (!metadata.format.duration) {
      return null;
    }

    return {
      duration: Math.round(metadata.format.duration * 1000), // Convert to milliseconds
      format: metadata.format.container || mimeType,
      channels: metadata.format.numberOfChannels || 2,
      sampleRate: metadata.format.sampleRate || 44100,
      bitrate: metadata.format.bitrate,
    };
  } catch (error) {
    log.warn("Failed to parse audio metadata", { error });
    return null;
  }
}

/**
 * Validate audio file for soundboard upload
 */
export async function validateSoundboardAudio(
  buffer: Buffer,
  filename: string,
  contentType: string,
): Promise<AudioValidationResult> {
  // Check file size
  if (buffer.length > SOUNDBOARD_LIMITS.MAX_FILE_SIZE) {
    return {
      ok: false,
      error: {
        code: "FILE_TOO_LARGE",
        maxSize: SOUNDBOARD_LIMITS.MAX_FILE_SIZE,
        actualSize: buffer.length,
      },
    };
  }

  // Check content type
  if (
    !SOUNDBOARD_ALLOWED_TYPES.includes(contentType as SoundboardAllowedType)
  ) {
    return {
      ok: false,
      error: {
        code: "INVALID_TYPE",
        allowedTypes: SOUNDBOARD_ALLOWED_TYPES,
        actualType: contentType,
      },
    };
  }

  // Extract and validate metadata
  const metadata = await getAudioMetadata(buffer, contentType);

  if (!metadata) {
    return {
      ok: false,
      error: {
        code: "INVALID_AUDIO",
        message: `Could not parse audio file: ${filename}`,
      },
    };
  }

  // Check duration
  if (metadata.duration > SOUNDBOARD_LIMITS.MAX_DURATION) {
    return {
      ok: false,
      error: {
        code: "DURATION_TOO_LONG",
        maxDuration: SOUNDBOARD_LIMITS.MAX_DURATION,
        actualDuration: metadata.duration,
      },
    };
  }

  return { ok: true, metadata };
}

/**
 * Get file extension from content type
 */
export function getAudioExtension(contentType: string): string {
  const extensions: Record<string, string> = {
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/ogg": "ogg",
    "audio/aac": "aac",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
  };
  // eslint-disable-next-line security/detect-object-injection -- locally constructed const Record with audio MIME type string-literal keys; contentType is a validated header value
  return extensions[contentType] || "mp3";
}

/**
 * Format duration for display (e.g., "0:15" or "1:30")
 */
export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

/**
 * Get human-readable error message for validation errors
 */
export function getValidationErrorMessage(error: AudioValidationError): string {
  switch (error.code) {
    case "FILE_TOO_LARGE":
      return `File too large. Maximum size is ${Math.round(error.maxSize / 1024 / 1024)}MB, got ${Math.round(error.actualSize / 1024 / 1024)}MB`;
    case "DURATION_TOO_LONG":
      return `Audio too long. Maximum duration is ${error.maxDuration / 1000}s, got ${(error.actualDuration / 1000).toFixed(1)}s`;
    case "INVALID_TYPE":
      return `Invalid audio type: ${error.actualType}. Allowed types: MP3, WAV, OGG, AAC, M4A`;
    case "INVALID_AUDIO":
      return error.message;
  }
}
