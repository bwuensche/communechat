// Voice WebSocket handlers (F006)

import {
  joinVoiceChannel,
  leaveVoiceChannel,
  updateVoiceState,
  removeUserFromAllVoiceChannels,
  startScreenShare,
  stopScreenShare,
  type ScreenShareQuality,
} from "../modules/voice/service";
import { updateActivity } from "../modules/presence/service";
import { db, actors, channels } from "@commune/db";
import { eq } from "drizzle-orm";

// Payload types for voice events
export interface VoiceJoinPayload {
  channelId: string;
}

export interface VoiceLeavePayload {
  channelId: string;
}

export interface VoiceMutePayload {
  channelId: string;
  muted: boolean;
}

export interface VoiceDeafenPayload {
  channelId: string;
  deafened: boolean;
}

// Screen share payload types (F007)
export interface ScreenShareStartPayload {
  channelId: string;
  quality?: ScreenShareQuality;
}

export interface ScreenShareStopPayload {
  channelId: string;
}

export interface VoiceStateUpdatePayload {
  channelId: string;
  state: { muted?: boolean; deafened?: boolean; speaking?: boolean };
}

// Response type
export interface WSResponse {
  type: string;
  [key: string]: unknown;
}

/**
 * Handle voice:join event
 */
export async function handleVoiceJoin(
  userId: string,
  payload: VoiceJoinPayload,
): Promise<WSResponse> {
  const { channelId } = payload;

  // Get user info for username
  const user = await db.query.users.findFirst({
    where: eq(actors.id, userId),
  });

  if (!user) {
    return {
      type: "voice:error",
      code: "USER_NOT_FOUND",
      message: "User not found",
    };
  }

  const result = await joinVoiceChannel(
    channelId,
    userId,
    user.displayName || user.username,
  );

  if (!result.ok) {
    return {
      type: "voice:error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  // F008: Update presence activity to show user is in voice channel
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
    columns: { name: true },
  });
  if (channel) {
    await updateActivity(userId, {
      type: "voice",
      details: `In #${channel.name}`,
    });
  }

  return {
    type: "voice:joined",
    channelId,
    token: result.value.token,
    url: result.value.url,
    participants: result.value.participants,
  };
}

/**
 * Handle voice:leave event
 */
export async function handleVoiceLeave(
  userId: string,
  payload: VoiceLeavePayload,
): Promise<WSResponse> {
  const { channelId } = payload;

  const result = await leaveVoiceChannel(channelId, userId);

  if (!result.ok) {
    return {
      type: "voice:error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  // F008: Clear presence activity when leaving voice channel
  await updateActivity(userId, null);

  return {
    type: "voice:left",
    channelId,
  };
}

/**
 * Handle voice:mute event
 */
export async function handleVoiceMute(
  userId: string,
  payload: VoiceMutePayload,
): Promise<WSResponse> {
  const { channelId, muted } = payload;

  const result = await updateVoiceState(channelId, userId, { muted });

  if (!result.ok) {
    return {
      type: "voice:error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: "voice:mute_updated",
    channelId,
    muted,
  };
}

/**
 * Handle voice:deafen event
 */
export async function handleVoiceDeafen(
  userId: string,
  payload: VoiceDeafenPayload,
): Promise<WSResponse> {
  const { channelId, deafened } = payload;

  const result = await updateVoiceState(channelId, userId, { deafened });

  if (!result.ok) {
    return {
      type: "voice:error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: "voice:deafen_updated",
    channelId,
    deafened,
  };
}

/**
 * Handle voice:state_update event (for speaking indicator)
 */
export async function handleVoiceStateUpdate(
  userId: string,
  payload: VoiceStateUpdatePayload,
): Promise<WSResponse> {
  const { channelId, state } = payload;

  const result = await updateVoiceState(channelId, userId, state);

  if (!result.ok) {
    return {
      type: "voice:error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: "voice:state_updated",
    channelId,
  };
}

// ============================================================================
// Screen Share Handlers (F007)
// ============================================================================

/**
 * Handle voice:screen_start event
 */
export async function handleScreenShareStart(
  userId: string,
  payload: ScreenShareStartPayload,
): Promise<WSResponse> {
  const { channelId, quality } = payload;

  const result = await startScreenShare(
    channelId,
    userId,
    quality || "1080p30",
  );

  if (!result.ok) {
    return {
      type: "voice:error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  // F008: Update presence activity to show screen sharing
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
    columns: { name: true },
  });
  if (channel) {
    await updateActivity(userId, {
      type: "voice",
      details: `Sharing screen in #${channel.name}`,
    });
  }

  return {
    type: "voice:screen_started",
    channelId,
  };
}

/**
 * Handle voice:screen_stop event
 */
export async function handleScreenShareStop(
  userId: string,
  payload: ScreenShareStopPayload,
): Promise<WSResponse> {
  const { channelId } = payload;

  const result = await stopScreenShare(channelId, userId);

  if (!result.ok) {
    return {
      type: "voice:error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  // F008: Revert to regular voice activity when stopping screen share
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
    columns: { name: true },
  });
  if (channel) {
    await updateActivity(userId, {
      type: "voice",
      details: `In #${channel.name}`,
    });
  }

  return {
    type: "voice:screen_stopped",
    channelId,
  };
}

/**
 * Clean up voice state on disconnect
 */
export async function handleVoiceDisconnect(userId: string): Promise<void> {
  await removeUserFromAllVoiceChannels(userId);
  // F008: Clear presence activity when disconnecting
  await updateActivity(userId, null);
}
