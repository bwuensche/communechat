// WebSocket soundboard event handlers (F027)
// Handles sound:play events and broadcasts to channel members

import { db, channels, serverSounds } from "@commune/db";
import { eq, sql } from "drizzle-orm";
import { checkUseSoundboardPermission } from "../platform/permissions";
import { wsLog } from "../platform/logger";
import { broadcastToChannel } from "./connection-manager";
import { redis } from "../platform/redis";
import { getSoundContentUrl } from "../modules/soundboard/service";
import type { SoundPlayPayload, SoundPlayedEvent } from "@commune/types";

// Re-export for use in websocket-handler.ts
export type { SoundPlayPayload };

// Error response
export interface ErrorResponse {
  type: "error";
  code: string;
  message: string;
  originalType?: string;
}

export type SoundWSResponse = ErrorResponse | SoundPlayedEvent;

// Rate limit constants
const USER_COOLDOWN_MS = 1000; // 1 second between sounds per user
const RATE_LIMIT_KEY_PREFIX = "soundboard:ratelimit:";

/**
 * Check if user is rate limited
 */
async function isRateLimited(userId: string): Promise<boolean> {
  const key = `${RATE_LIMIT_KEY_PREFIX}${userId}`;
  const exists = await redis.exists(key);
  return exists === 1;
}

/**
 * Set rate limit for user
 */
async function setRateLimit(userId: string): Promise<void> {
  const key = `${RATE_LIMIT_KEY_PREFIX}${userId}`;
  await redis.set(key, "1", "PX", USER_COOLDOWN_MS);
}

/**
 * Handle sound:play event
 * Broadcasts the sound to all users in the channel
 */
export async function handleSoundPlay(
  userId: string,
  username: string,
  payload: SoundPlayPayload,
): Promise<SoundWSResponse> {
  const { channelId, soundId } = payload;

  // Validate payload
  if (!channelId || !soundId) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing channelId or soundId",
      originalType: "sound:play",
    };
  }

  // Get channel to find serverId
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      type: "error",
      code: "CHANNEL_NOT_FOUND",
      message: "Channel not found",
      originalType: "sound:play",
    };
  }

  // Check permission
  const permResult = await checkUseSoundboardPermission(
    userId,
    channel.serverId,
  );
  if (!permResult.ok) {
    return {
      type: "error",
      code: permResult.error.code,
      message: permResult.error.message,
      originalType: "sound:play",
    };
  }

  // Check rate limit
  if (await isRateLimited(userId)) {
    return {
      type: "error",
      code: "RATE_LIMITED",
      message: "Please wait before playing another sound",
      originalType: "sound:play",
    };
  }

  // Get sound from database
  const sound = await db.query.serverSounds.findFirst({
    where: eq(serverSounds.id, soundId),
  });

  if (!sound) {
    return {
      type: "error",
      code: "SOUND_NOT_FOUND",
      message: "Sound not found",
      originalType: "sound:play",
    };
  }

  // Verify sound belongs to the correct server
  if (sound.serverId !== channel.serverId) {
    return {
      type: "error",
      code: "INVALID_SOUND",
      message: "Sound does not belong to this server",
      originalType: "sound:play",
    };
  }

  // Set rate limit
  await setRateLimit(userId);

  const soundUrl = getSoundContentUrl(sound.id);

  // Increment play count (fire and forget)
  db.update(serverSounds)
    .set({ playCount: sql`${serverSounds.playCount} + 1` })
    .where(eq(serverSounds.id, soundId))
    .catch((err) =>
      wsLog.error("Failed to increment play count", { error: err }),
    );

  // Create the broadcast event
  const soundPlayedEvent: SoundPlayedEvent = {
    type: "sound:played",
    channelId,
    serverId: channel.serverId,
    sound: {
      id: sound.id,
      name: sound.name,
      url: soundUrl,
      volume: sound.volume,
      duration: sound.duration,
    },
    playedBy: {
      userId,
      username,
    },
  };

  // Broadcast to all channel members (including sender)
  broadcastToChannel(channelId, channel.serverId, soundPlayedEvent);

  // Return success to sender
  return soundPlayedEvent;
}
