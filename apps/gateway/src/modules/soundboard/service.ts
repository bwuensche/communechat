// Soundboard service (F027)

import { db, servers, serverSounds, userSoundFavorites } from "@commune/db";
import type { ServerSoundRecord, NewServerSound } from "@commune/db";
import type { ServerSoundWithUrl, SOUNDBOARD_LIMITS } from "@commune/types";
import { eq, and, desc, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  checkUseSoundboardPermission,
  checkManageSoundboardPermission,
  checkMembership,
} from "../../platform/permissions";
import {
  uploadFile as uploadToS3,
  deleteFile as deleteFromS3,
  getFileUrl,
} from "../../platform/s3";
import {
  validateSoundboardAudio,
  getAudioExtension,
  getValidationErrorMessage,
} from "../../platform/audio";

// Error types
export type SoundboardErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "SERVER_NOT_FOUND"
  | "SOUND_NOT_FOUND"
  | "INVALID_AUDIO"
  | "DURATION_TOO_LONG"
  | "FILE_TOO_LARGE"
  | "UPLOAD_FAILED"
  | "NAME_EXISTS"
  | "INVALID_TYPE";

export interface SoundboardError {
  code: SoundboardErrorCode;
  message: string;
}

export type SoundboardResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: SoundboardError };

/**
 * Convert database record to public type with URL
 */
function soundToPublic(sound: ServerSoundRecord): ServerSoundWithUrl {
  return {
    id: sound.id,
    serverId: sound.serverId,
    name: sound.name,
    filename: sound.filename,
    s3Key: sound.s3Key,
    duration: sound.duration,
    size: sound.size,
    contentType: sound.contentType,
    uploaderId: sound.uploaderId,
    volume: sound.volume,
    playCount: sound.playCount,
    createdAt: sound.createdAt,
    url: getFileUrl(sound.s3Key),
  };
}

/**
 * Check if server exists
 */
async function serverExists(serverId: string): Promise<boolean> {
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });
  return !!server;
}

// ============ Sound Operations ============

/**
 * Upload a new sound to a server's soundboard
 */
export async function uploadSound(
  serverId: string,
  uploaderId: string,
  file: File,
  name: string,
): Promise<SoundboardResult<ServerSoundWithUrl>> {
  try {
    // Check server exists
    if (!(await serverExists(serverId))) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    // Check MANAGE_SOUNDBOARD permission
    const permCheck = await checkManageSoundboardPermission(
      uploaderId,
      serverId,
    );
    if (!permCheck.ok) {
      return {
        ok: false,
        error: {
          code: permCheck.error.code as SoundboardErrorCode,
          message: permCheck.error.message,
        },
      };
    }

    // Read file buffer
    const buffer = Buffer.from(await file.arrayBuffer());

    // Validate audio file
    const validation = await validateSoundboardAudio(
      buffer,
      file.name,
      file.type,
    );
    if (!validation.ok) {
      return {
        ok: false,
        error: {
          code: validation.error.code as SoundboardErrorCode,
          message: getValidationErrorMessage(validation.error),
        },
      };
    }

    // Check if name already exists in this server
    const existingSound = await db.query.serverSounds.findFirst({
      where: and(
        eq(serverSounds.serverId, serverId),
        eq(serverSounds.name, name),
      ),
    });

    if (existingSound) {
      return {
        ok: false,
        error: {
          code: "NAME_EXISTS",
          message: `A sound named "${name}" already exists`,
        },
      };
    }

    // Generate S3 key
    const extension = getAudioExtension(file.type);
    const soundId = nanoid();
    const s3Key = `sounds/${serverId}/${soundId}.${extension}`;

    // Upload to S3
    await uploadToS3(buffer, s3Key, file.type);

    // Create database record
    const [soundRecord] = await db
      .insert(serverSounds)
      .values({
        serverId,
        name,
        filename: file.name,
        s3Key,
        duration: validation.metadata.duration,
        size: buffer.length,
        contentType: file.type,
        uploaderId,
      })
      .returning();

    if (!soundRecord) {
      // Clean up S3 if DB insert fails
      await deleteFromS3(s3Key);
      return {
        ok: false,
        error: {
          code: "UPLOAD_FAILED",
          message: "Failed to create sound record",
        },
      };
    }

    return { ok: true, value: soundToPublic(soundRecord) };
  } catch (error) {
    console.error("Failed to upload sound:", error);
    return {
      ok: false,
      error: { code: "UPLOAD_FAILED", message: "Failed to upload sound" },
    };
  }
}

/**
 * Get all sounds for a server
 */
export async function getSounds(
  serverId: string,
  userId: string,
): Promise<SoundboardResult<ServerSoundWithUrl[]>> {
  try {
    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(userId, serverId);
    if (!permCheck.ok) {
      return {
        ok: false,
        error: {
          code: permCheck.error.code as SoundboardErrorCode,
          message: permCheck.error.message,
        },
      };
    }

    // Fetch all sounds for this server
    const sounds = await db.query.serverSounds.findMany({
      where: eq(serverSounds.serverId, serverId),
      orderBy: [desc(serverSounds.playCount), desc(serverSounds.createdAt)],
    });

    return { ok: true, value: sounds.map(soundToPublic) };
  } catch (error) {
    console.error("Failed to get sounds:", error);
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Failed to fetch sounds" },
    };
  }
}

/**
 * Get a single sound by ID
 */
export async function getSound(
  soundId: string,
  userId: string,
): Promise<SoundboardResult<ServerSoundWithUrl>> {
  try {
    // Find sound
    const sound = await db.query.serverSounds.findFirst({
      where: eq(serverSounds.id, soundId),
    });

    if (!sound) {
      return {
        ok: false,
        error: { code: "SOUND_NOT_FOUND", message: "Sound not found" },
      };
    }

    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return {
        ok: false,
        error: {
          code: permCheck.error.code as SoundboardErrorCode,
          message: permCheck.error.message,
        },
      };
    }

    return { ok: true, value: soundToPublic(sound) };
  } catch (error) {
    console.error("Failed to get sound:", error);
    return {
      ok: false,
      error: { code: "SOUND_NOT_FOUND", message: "Failed to fetch sound" },
    };
  }
}

/**
 * Delete a sound (MANAGE_SOUNDBOARD permission or owner)
 */
export async function deleteSound(
  soundId: string,
  userId: string,
): Promise<SoundboardResult<true>> {
  try {
    // Find sound
    const sound = await db.query.serverSounds.findFirst({
      where: eq(serverSounds.id, soundId),
    });

    if (!sound) {
      return {
        ok: false,
        error: { code: "SOUND_NOT_FOUND", message: "Sound not found" },
      };
    }

    // Check if user is owner or has MANAGE_SOUNDBOARD
    const isOwner = sound.uploaderId === userId;

    if (!isOwner) {
      const permCheck = await checkManageSoundboardPermission(
        userId,
        sound.serverId,
      );
      if (!permCheck.ok) {
        return {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            message:
              "You can only delete sounds you uploaded or need MANAGE_SOUNDBOARD permission",
          },
        };
      }
    } else {
      // Even owner needs to be a member
      const memberCheck = await checkMembership(userId, sound.serverId);
      if (!memberCheck.ok) {
        return {
          ok: false,
          error: { code: "NOT_MEMBER", message: memberCheck.error.message },
        };
      }
    }

    // Delete from S3
    await deleteFromS3(sound.s3Key);

    // Delete from database (favorites will cascade)
    await db.delete(serverSounds).where(eq(serverSounds.id, soundId));

    return { ok: true, value: true };
  } catch (error) {
    console.error("Failed to delete sound:", error);
    return {
      ok: false,
      error: { code: "SOUND_NOT_FOUND", message: "Failed to delete sound" },
    };
  }
}

/**
 * Update sound metadata (name, volume)
 */
export async function updateSound(
  soundId: string,
  userId: string,
  updates: { name?: string; volume?: number },
): Promise<SoundboardResult<ServerSoundWithUrl>> {
  try {
    // Find sound
    const sound = await db.query.serverSounds.findFirst({
      where: eq(serverSounds.id, soundId),
    });

    if (!sound) {
      return {
        ok: false,
        error: { code: "SOUND_NOT_FOUND", message: "Sound not found" },
      };
    }

    // Check MANAGE_SOUNDBOARD permission
    const permCheck = await checkManageSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return {
        ok: false,
        error: {
          code: permCheck.error.code as SoundboardErrorCode,
          message: permCheck.error.message,
        },
      };
    }

    // If updating name, check for duplicates
    if (updates.name && updates.name !== sound.name) {
      const existingSound = await db.query.serverSounds.findFirst({
        where: and(
          eq(serverSounds.serverId, sound.serverId),
          eq(serverSounds.name, updates.name),
        ),
      });

      if (existingSound) {
        return {
          ok: false,
          error: {
            code: "NAME_EXISTS",
            message: `A sound named "${updates.name}" already exists`,
          },
        };
      }
    }

    // Validate volume
    if (
      updates.volume !== undefined &&
      (updates.volume < 0 || updates.volume > 100)
    ) {
      return {
        ok: false,
        error: {
          code: "INVALID_AUDIO",
          message: "Volume must be between 0 and 100",
        },
      };
    }

    // Update record
    const [updatedSound] = await db
      .update(serverSounds)
      .set({
        ...(updates.name && { name: updates.name }),
        ...(updates.volume !== undefined && { volume: updates.volume }),
      })
      .where(eq(serverSounds.id, soundId))
      .returning();

    if (!updatedSound) {
      return {
        ok: false,
        error: { code: "SOUND_NOT_FOUND", message: "Failed to update sound" },
      };
    }

    return { ok: true, value: soundToPublic(updatedSound) };
  } catch (error) {
    console.error("Failed to update sound:", error);
    return {
      ok: false,
      error: { code: "SOUND_NOT_FOUND", message: "Failed to update sound" },
    };
  }
}

/**
 * Record a sound playback (increments play count)
 */
export async function recordPlayback(
  soundId: string,
  userId: string,
): Promise<SoundboardResult<true>> {
  try {
    // Find sound
    const sound = await db.query.serverSounds.findFirst({
      where: eq(serverSounds.id, soundId),
    });

    if (!sound) {
      return {
        ok: false,
        error: { code: "SOUND_NOT_FOUND", message: "Sound not found" },
      };
    }

    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return {
        ok: false,
        error: {
          code: permCheck.error.code as SoundboardErrorCode,
          message: permCheck.error.message,
        },
      };
    }

    await db
      .update(serverSounds)
      .set({ playCount: sql`${serverSounds.playCount} + 1` })
      .where(eq(serverSounds.id, soundId));

    return { ok: true, value: true };
  } catch (error) {
    console.error("Failed to record sound playback:", error);
    return {
      ok: false,
      error: { code: "SOUND_NOT_FOUND", message: "Failed to record playback" },
    };
  }
}

// ============ Favorites Operations ============

/**
 * Add a sound to user's favorites
 */
export async function addFavorite(
  soundId: string,
  userId: string,
): Promise<SoundboardResult<true>> {
  try {
    // Find sound
    const sound = await db.query.serverSounds.findFirst({
      where: eq(serverSounds.id, soundId),
    });

    if (!sound) {
      return {
        ok: false,
        error: { code: "SOUND_NOT_FOUND", message: "Sound not found" },
      };
    }

    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return {
        ok: false,
        error: {
          code: permCheck.error.code as SoundboardErrorCode,
          message: permCheck.error.message,
        },
      };
    }

    // Check if already favorited
    const existing = await db.query.userSoundFavorites.findFirst({
      where: and(
        eq(userSoundFavorites.soundId, soundId),
        eq(userSoundFavorites.userId, userId),
      ),
    });

    // Add to favorites if not already exists
    if (!existing) {
      await db.insert(userSoundFavorites).values({
        soundId,
        userId,
        serverId: sound.serverId,
      });
    }

    return { ok: true, value: true };
  } catch (error) {
    console.error("Failed to add favorite:", error);
    return {
      ok: false,
      error: { code: "SOUND_NOT_FOUND", message: "Failed to add favorite" },
    };
  }
}

/**
 * Remove a sound from user's favorites
 */
export async function removeFavorite(
  soundId: string,
  userId: string,
): Promise<SoundboardResult<true>> {
  try {
    await db
      .delete(userSoundFavorites)
      .where(
        and(
          eq(userSoundFavorites.soundId, soundId),
          eq(userSoundFavorites.userId, userId),
        ),
      );

    return { ok: true, value: true };
  } catch (error) {
    console.error("Failed to remove favorite:", error);
    return {
      ok: false,
      error: { code: "SOUND_NOT_FOUND", message: "Failed to remove favorite" },
    };
  }
}

/**
 * Get user's favorite sound IDs for a server
 */
export async function getFavorites(
  serverId: string,
  userId: string,
): Promise<SoundboardResult<string[]>> {
  try {
    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(userId, serverId);
    if (!permCheck.ok) {
      return {
        ok: false,
        error: {
          code: permCheck.error.code as SoundboardErrorCode,
          message: permCheck.error.message,
        },
      };
    }

    const favorites = await db.query.userSoundFavorites.findMany({
      where: and(
        eq(userSoundFavorites.userId, userId),
        eq(userSoundFavorites.serverId, serverId),
      ),
    });

    return { ok: true, value: favorites.map((f) => f.soundId) };
  } catch (error) {
    console.error("Failed to get favorites:", error);
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Failed to fetch favorites" },
    };
  }
}
