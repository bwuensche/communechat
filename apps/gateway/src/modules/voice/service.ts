// Voice room business logic

import { db, channels } from "@commune/db";
import { getRedis } from "@commune/utils/redis";
import { eq } from "drizzle-orm";
import { Permissions } from "@commune/types";
import {
  getChannelPermissions,
  hasPermission,
} from "../../platform/permissions";
import { publishVoiceEvent } from "../../platform/pubsub";

// Media service URL (use 127.0.0.1 instead of localhost to avoid IPv6 resolution issues)
const MEDIA_SERVICE_URL =
  process.env.MEDIA_SERVICE_URL || "http://127.0.0.1:3002";

// TTL for the voice participants hash in Redis (1 hour).
// Must match PARTICIPANT_HASH_TTL_SECONDS in media service.
// Refreshed on every write to keep active channels alive.
const PARTICIPANT_HASH_TTL_SECONDS = 3600;

// Error types
export type VoiceErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "CHANNEL_FULL"
  | "NOT_VOICE_CHANNEL"
  | "NOT_IN_CHANNEL"
  | "MEDIA_SERVICE_ERROR"
  | "ALREADY_CONNECTED"
  | "ALREADY_SHARING"
  | "NOT_SHARING";

// Screen share quality type (F007)
export type ScreenShareQuality =
  | "720p30"
  | "1080p30"
  | "1080p60"
  | "1440p30"
  | "1440p60";

export interface VoiceError {
  code: VoiceErrorCode;
  message: string;
}

export type VoiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: VoiceError };

// Voice participant type
export interface VoiceParticipant {
  userId: string;
  username: string;
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
  speaking: boolean;
  joinedAt: number;
}

// Voice channel state
export interface VoiceChannelState {
  channelId: string;
  participants: VoiceParticipant[];
}

// Redis key for voice participants
function participantsKey(channelId: string): string {
  return `voice:${channelId}:participants`;
}

// Redis key for tracking user's current voice channel
function userVoiceKey(userId: string): string {
  return `voice:user:${userId}:channel`;
}

/**
 * Get all participants in a voice channel from Redis
 */
export async function getParticipants(
  channelId: string,
): Promise<VoiceParticipant[]> {
  const redis = getRedis();
  const key = participantsKey(channelId);
  const entries = await redis.hgetall(key);

  const participants: VoiceParticipant[] = [];
  for (const [, json] of Object.entries(entries)) {
    try {
      participants.push(JSON.parse(json));
    } catch {
      // Skip malformed entries
    }
  }

  // Sort by join time
  participants.sort((a, b) => a.joinedAt - b.joinedAt);
  return participants;
}

/**
 * Check if user is already in any voice channel
 */
export async function getUserCurrentChannel(
  userId: string,
): Promise<string | null> {
  const redis = getRedis();
  return redis.get(userVoiceKey(userId));
}

/**
 * Join a voice channel
 */
export async function joinVoiceChannel(
  channelId: string,
  userId: string,
  username: string,
): Promise<
  VoiceResult<{ token: string; url: string; participants: VoiceParticipant[] }>
> {
  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  if (channel.type !== "voice") {
    return {
      ok: false,
      error: {
        code: "NOT_VOICE_CHANNEL",
        message: "This is not a voice channel",
      },
    };
  }

  // Check CONNECT permission
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: {
        code: permResult.error.code as VoiceErrorCode,
        message: permResult.error.message,
      },
    };
  }

  if (!hasPermission(permResult.value, Permissions.CONNECT)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to connect to this voice channel",
      },
    };
  }

  // Check if already in another voice channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel && currentChannel !== channelId) {
    // Leave the current channel first
    await leaveVoiceChannel(currentChannel, userId);
  }

  // Determine if user can speak
  const canSpeak = hasPermission(permResult.value, Permissions.SPEAK);

  // Call media service to get token
  try {
    const response = await fetch(
      `${MEDIA_SERVICE_URL}/rooms/${channelId}/join`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          username,
          canSpeak,
        }),
      },
    );

    if (!response.ok) {
      const error = await response.text();
      console.error("Media service error:", error);
      return {
        ok: false,
        error: {
          code: "MEDIA_SERVICE_ERROR",
          message: "Failed to connect to voice server",
        },
      };
    }

    const data = (await response.json()) as {
      token: string;
      url: string;
      participants: VoiceParticipant[];
    };

    // Track user's current voice channel
    const redis = getRedis();
    await redis.set(userVoiceKey(userId), channelId);

    // Publish voice:join event
    await publishVoiceEvent(channel.serverId, {
      type: "voice:join",
      serverId: channel.serverId,
      channelId,
      userId,
      username,
      state: {
        muted: false,
        deafened: false,
        streaming: false,
        speaking: false,
      },
    });

    return {
      ok: true,
      value: {
        token: data.token,
        url: data.url,
        participants: data.participants,
      },
    };
  } catch (error) {
    console.error("Failed to call media service:", error);
    return {
      ok: false,
      error: {
        code: "MEDIA_SERVICE_ERROR",
        message: "Failed to connect to voice server",
      },
    };
  }
}

/**
 * Leave a voice channel
 */
export async function leaveVoiceChannel(
  channelId: string,
  userId: string,
): Promise<VoiceResult<void>> {
  const redis = getRedis();

  // Get channel info for broadcasting
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  // Call media service to remove participant
  try {
    await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
  } catch (error) {
    console.error("Failed to notify media service of leave:", error);
    // Continue anyway - we still want to clean up local state
  }

  // Clear user's current channel tracking
  await redis.del(userVoiceKey(userId));

  // Publish voice:leave event if we know the server
  if (channel) {
    await publishVoiceEvent(channel.serverId, {
      type: "voice:leave",
      serverId: channel.serverId,
      channelId,
      userId,
    });
  }

  return { ok: true, value: undefined };
}

/**
 * Get voice channel state
 */
export async function getVoiceChannelState(
  channelId: string,
  userId: string,
): Promise<VoiceResult<VoiceChannelState>> {
  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  if (channel.type !== "voice") {
    return {
      ok: false,
      error: {
        code: "NOT_VOICE_CHANNEL",
        message: "This is not a voice channel",
      },
    };
  }

  // Check VIEW_CHANNELS permission
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: {
        code: permResult.error.code as VoiceErrorCode,
        message: permResult.error.message,
      },
    };
  }

  // Get participants from media service
  try {
    const response = await fetch(
      `${MEDIA_SERVICE_URL}/rooms/${channelId}/participants`,
    );
    if (!response.ok) {
      return {
        ok: true,
        value: { channelId, participants: [] },
      };
    }

    const data = (await response.json()) as {
      participants: VoiceParticipant[];
    };
    return {
      ok: true,
      value: {
        channelId,
        participants: data.participants || [],
      },
    };
  } catch {
    // If media service is unavailable, return empty participants
    return {
      ok: true,
      value: { channelId, participants: [] },
    };
  }
}

/**
 * Update voice state (mute/deafen/speaking)
 */
export async function updateVoiceState(
  channelId: string,
  userId: string,
  state: { muted?: boolean; deafened?: boolean; speaking?: boolean },
): Promise<VoiceResult<void>> {
  const redis = getRedis();

  // Verify user is in this channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return {
      ok: false,
      error: {
        code: "NOT_IN_CHANNEL",
        message: "You are not in this voice channel",
      },
    };
  }

  // Get channel info for broadcasting
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  // Update state in Redis (media service handles this)
  const key = participantsKey(channelId);
  const participantJson = await redis.hget(key, userId);

  if (participantJson) {
    try {
      const participant = JSON.parse(participantJson);
      if (state.muted !== undefined) participant.muted = state.muted;
      if (state.deafened !== undefined) participant.deafened = state.deafened;
      if (state.speaking !== undefined) participant.speaking = state.speaking;
      await redis.hset(key, userId, JSON.stringify(participant));
      await redis.expire(key, PARTICIPANT_HASH_TTL_SECONDS);
    } catch {
      // Ignore parse errors
    }
  }

  // Publish voice:state_update event
  await publishVoiceEvent(channel.serverId, {
    type: "voice:state_update",
    serverId: channel.serverId,
    channelId,
    userId,
    state: {
      muted: state.muted,
      deafened: state.deafened,
      speaking: state.speaking,
    },
  });

  return { ok: true, value: undefined };
}

/**
 * Remove user from all voice channels (called on disconnect)
 */
export async function removeUserFromAllVoiceChannels(
  userId: string,
): Promise<void> {
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel) {
    await leaveVoiceChannel(currentChannel, userId);
  }
}

// ============================================================================
// Screen Share Functions (F007)
// ============================================================================

/**
 * Start screen sharing in a voice channel
 */
export async function startScreenShare(
  channelId: string,
  userId: string,
  quality: ScreenShareQuality = "1080p30",
): Promise<VoiceResult<void>> {
  // Verify user is in this channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return {
      ok: false,
      error: {
        code: "NOT_IN_CHANNEL",
        message: "You are not in this voice channel",
      },
    };
  }

  // Get channel info for permission check and broadcasting
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  // Check SPEAK permission (required for screen share)
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: {
        code: permResult.error.code as VoiceErrorCode,
        message: permResult.error.message,
      },
    };
  }

  if (!hasPermission(permResult.value, Permissions.SPEAK)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You need SPEAK permission to share your screen",
      },
    };
  }

  // Call media service
  try {
    const response = await fetch(
      `${MEDIA_SERVICE_URL}/rooms/${channelId}/screen/start`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, quality }),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 409) {
        return {
          ok: false,
          error: {
            code: "ALREADY_SHARING",
            message: "Another user is already sharing in this channel",
          },
        };
      }
      if (response.status === 400) {
        return {
          ok: false,
          error: {
            code: "NOT_IN_CHANNEL",
            message: errorText || "You are not in this voice channel",
          },
        };
      }
      return {
        ok: false,
        error: {
          code: "MEDIA_SERVICE_ERROR",
          message: errorText || "Failed to start screen share",
        },
      };
    }
  } catch (error) {
    console.error("Failed to call media service for screen share:", error);
    return {
      ok: false,
      error: {
        code: "MEDIA_SERVICE_ERROR",
        message: "Failed to start screen share",
      },
    };
  }

  // Publish voice:state_update event with streaming: true
  await publishVoiceEvent(channel.serverId, {
    type: "voice:state_update",
    serverId: channel.serverId,
    channelId,
    userId,
    state: { streaming: true },
  });

  return { ok: true, value: undefined };
}

/**
 * Stop screen sharing
 */
export async function stopScreenShare(
  channelId: string,
  userId: string,
): Promise<VoiceResult<void>> {
  // Verify user is in this channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return {
      ok: false,
      error: {
        code: "NOT_IN_CHANNEL",
        message: "You are not in this voice channel",
      },
    };
  }

  // Get channel info for broadcasting
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  // Call media service
  try {
    const response = await fetch(
      `${MEDIA_SERVICE_URL}/rooms/${channelId}/screen/stop`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 404) {
        return {
          ok: false,
          error: {
            code: "NOT_SHARING",
            message: "You are not sharing your screen",
          },
        };
      }
      return {
        ok: false,
        error: {
          code: "MEDIA_SERVICE_ERROR",
          message: errorText || "Failed to stop screen share",
        },
      };
    }
  } catch (error) {
    console.error("Failed to call media service for screen stop:", error);
    // Continue anyway - we still want to broadcast the state change
  }

  // Publish voice:state_update event with streaming: false
  await publishVoiceEvent(channel.serverId, {
    type: "voice:state_update",
    serverId: channel.serverId,
    channelId,
    userId,
    state: { streaming: false },
  });

  return { ok: true, value: undefined };
}
