// Soundboard service (F027)

import { db, servers, serverSounds, userSoundFavorites } from "@commune/db";
import type { ServerSoundRecord, NewServerSound } from "@commune/db";
import type { ServerSoundWithUrl, SOUNDBOARD_LIMITS } from "@commune/types";
import { eq, and, desc, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";
import {
  checkUseSoundboardPermission,
  checkManageSoundboardPermission,
  checkMembership,
} from "../../platform/permissions";
import {
  uploadFile as uploadToS3,
  deleteFile as deleteFromS3,
} from "../../platform/s3";
import {
  validateSoundboardAudio,
  getAudioExtension,
  getValidationErrorMessage,
} from "../../platform/audio";

const log = getLogger(["commune", "gateway", "soundboard"]);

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

export type SoundboardResult<T> = Result<T, SoundboardErrorCode>;

export function getSoundContentUrl(soundId: string): string {
  return `/api/v1/sounds/${soundId}/content`;
}

/**
 * Convert database record to public type with authenticated proxy URL
 */
async function soundToPublic(
  sound: ServerSoundRecord,
): Promise<ServerSoundWithUrl> {
  return {
    id: sound.id,
    serverId: sound.serverId,
    name: sound.name,
    filename: sound.filename,
    duration: sound.duration,
    size: sound.size,
    contentType: sound.contentType,
    uploaderId: sound.uploaderId,
    volume: sound.volume,
    playCount: sound.playCount,
    createdAt: sound.createdAt,
    url: getSoundContentUrl(sound.id),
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
      return err("SERVER_NOT_FOUND", "Server not found");
    }

    // Check MANAGE_SOUNDBOARD permission
    const permCheck = await checkManageSoundboardPermission(
      uploaderId,
      serverId,
    );
    if (!permCheck.ok) {
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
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
      return err(
        validation.error.code as SoundboardErrorCode,
        getValidationErrorMessage(validation.error),
      );
    }

    // Check if name already exists in this server
    const existingSound = await db.query.serverSounds.findFirst({
      where: and(
        eq(serverSounds.serverId, serverId),
        eq(serverSounds.name, name),
      ),
    });

    if (existingSound) {
      return err("NAME_EXISTS", `A sound named "${name}" already exists`);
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
      return err("UPLOAD_FAILED", "Failed to create sound record");
    }

    return ok(await soundToPublic(soundRecord));
  } catch (error) {
    log.error("Failed to upload sound", { error });
    return err("UPLOAD_FAILED", "Failed to upload sound");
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
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
    }

    // Fetch all sounds for this server
    const sounds = await db.query.serverSounds.findMany({
      where: eq(serverSounds.serverId, serverId),
      orderBy: [desc(serverSounds.playCount), desc(serverSounds.createdAt)],
    });

    return ok(await Promise.all(sounds.map(soundToPublic)));
  } catch (error) {
    log.error("Failed to get sounds", { error });
    return err("SERVER_NOT_FOUND", "Failed to fetch sounds");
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
      return err("SOUND_NOT_FOUND", "Sound not found");
    }

    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
    }

    return ok(await soundToPublic(sound));
  } catch (error) {
    log.error("Failed to get sound", { error });
    return err("SOUND_NOT_FOUND", "Failed to fetch sound");
  }
}

/**
 * Get raw sound record for content streaming (includes s3Key)
 */
export async function getSoundContent(
  soundId: string,
  userId: string,
): Promise<
  SoundboardResult<{ s3Key: string; contentType: string; filename: string }>
> {
  try {
    const sound = await db.query.serverSounds.findFirst({
      where: eq(serverSounds.id, soundId),
    });

    if (!sound) {
      return err("SOUND_NOT_FOUND", "Sound not found");
    }

    const permCheck = await checkUseSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
    }

    return ok({
      s3Key: sound.s3Key,
      contentType: sound.contentType,
      filename: sound.filename,
    });
  } catch (error) {
    log.error("Failed to get sound content", { error });
    return err("SOUND_NOT_FOUND", "Failed to fetch sound");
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
      return err("SOUND_NOT_FOUND", "Sound not found");
    }

    // Check if user is owner or has MANAGE_SOUNDBOARD
    const isOwner = sound.uploaderId === userId;

    if (!isOwner) {
      const permCheck = await checkManageSoundboardPermission(
        userId,
        sound.serverId,
      );
      if (!permCheck.ok) {
        return err(
          "PERMISSION_DENIED",
          "You can only delete sounds you uploaded or need MANAGE_SOUNDBOARD permission",
        );
      }
    } else {
      // Even owner needs to be a member
      const memberCheck = await checkMembership(userId, sound.serverId);
      if (!memberCheck.ok) {
        return err("NOT_MEMBER", memberCheck.error.message);
      }
    }

    // Delete from S3
    await deleteFromS3(sound.s3Key);

    // Delete from database (favorites will cascade)
    await db.delete(serverSounds).where(eq(serverSounds.id, soundId));

    return ok(true as const);
  } catch (error) {
    log.error("Failed to delete sound", { error });
    return err("SOUND_NOT_FOUND", "Failed to delete sound");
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
      return err("SOUND_NOT_FOUND", "Sound not found");
    }

    // Check MANAGE_SOUNDBOARD permission
    const permCheck = await checkManageSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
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
        return err(
          "NAME_EXISTS",
          `A sound named "${updates.name}" already exists`,
        );
      }
    }

    // Validate volume
    if (
      updates.volume !== undefined &&
      (updates.volume < 0 || updates.volume > 100)
    ) {
      return err("INVALID_AUDIO", "Volume must be between 0 and 100");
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
      return err("SOUND_NOT_FOUND", "Failed to update sound");
    }

    return ok(await soundToPublic(updatedSound));
  } catch (error) {
    log.error("Failed to update sound", { error });
    return err("SOUND_NOT_FOUND", "Failed to update sound");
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
      return err("SOUND_NOT_FOUND", "Sound not found");
    }

    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
    }

    await db
      .update(serverSounds)
      .set({ playCount: sql`${serverSounds.playCount} + 1` })
      .where(eq(serverSounds.id, soundId));

    return ok(true as const);
  } catch (error) {
    log.error("Failed to record sound playback", { error });
    return err("SOUND_NOT_FOUND", "Failed to record playback");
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
      return err("SOUND_NOT_FOUND", "Sound not found");
    }

    // Check USE_SOUNDBOARD permission
    const permCheck = await checkUseSoundboardPermission(
      userId,
      sound.serverId,
    );
    if (!permCheck.ok) {
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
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

    return ok(true as const);
  } catch (error) {
    log.error("Failed to add favorite", { error });
    return err("SOUND_NOT_FOUND", "Failed to add favorite");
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

    return ok(true as const);
  } catch (error) {
    log.error("Failed to remove favorite", { error });
    return err("SOUND_NOT_FOUND", "Failed to remove favorite");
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
      return err(
        permCheck.error.code as SoundboardErrorCode,
        permCheck.error.message,
      );
    }

    const favorites = await db.query.userSoundFavorites.findMany({
      where: and(
        eq(userSoundFavorites.userId, userId),
        eq(userSoundFavorites.serverId, serverId),
      ),
    });

    return ok(favorites.map((f) => f.soundId));
  } catch (error) {
    log.error("Failed to get favorites", { error });
    return err("SERVER_NOT_FOUND", "Failed to fetch favorites");
  }
}
