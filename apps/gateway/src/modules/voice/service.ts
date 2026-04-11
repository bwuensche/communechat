// Voice room business logic
// Handles LiveKit token generation, participant state, and screen share coordination.

import { getLogger } from "@commune/utils/logger";
import { db, channels } from "@commune/db";
import { getRedis } from "@commune/utils/redis";
import { eq } from "drizzle-orm";
import { Permissions } from "@commune/types";
import {
  getChannelPermissions,
  hasPermission,
} from "../../platform/permissions";
import { publishVoiceEvent } from "../../platform/pubsub";
import { type Result, ok, err } from "../../platform/result";
import { generateLiveKitToken, getLiveKitUrl } from "../../platform/livekit";
import { getServerSettings } from "../servers/settings-service";
import { getPlatformSettings } from "../admin/settings-service";
import { capScreenShareQuality } from "@commune/types";

const log = getLogger(["commune", "gateway", "voice"]);

// TTL for the voice participants hash in Redis (1 hour).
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
  | "LIVEKIT_ERROR"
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

export type VoiceResult<T> = Result<T, VoiceErrorCode>;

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

// ============================================================================
// Redis Key Helpers
// ============================================================================

function participantsKey(channelId: string): string {
  return `voice:${channelId}:participants`;
}

function userVoiceKey(userId: string): string {
  return `voice:user:${userId}:channel`;
}

function screenshareKey(channelId: string): string {
  return `voice:${channelId}:screenshare`;
}

// ============================================================================
// Participant State Helpers
// ============================================================================

/**
 * Add a participant to a voice channel in Redis.
 */
async function addParticipant(
  channelId: string,
  participant: VoiceParticipant,
): Promise<void> {
  const redis = getRedis();
  const key = participantsKey(channelId);
  await redis.hset(key, participant.userId, JSON.stringify(participant));
  await redis.expire(key, PARTICIPANT_HASH_TTL_SECONDS);
}

/**
 * Remove a participant from a voice channel in Redis.
 */
async function removeParticipant(
  channelId: string,
  userId: string,
): Promise<boolean> {
  const redis = getRedis();
  const key = participantsKey(channelId);
  const removed = await redis.hdel(key, userId);
  if (removed > 0) {
    await redis.expire(key, PARTICIPANT_HASH_TTL_SECONDS);
  }
  return removed > 0;
}

/**
 * Update a participant's fields in Redis and refresh TTL.
 */
async function updateParticipantFields(
  channelId: string,
  userId: string,
  updates: Partial<VoiceParticipant>,
): Promise<void> {
  const redis = getRedis();
  const key = participantsKey(channelId);
  const participantJson = await redis.hget(key, userId);
  if (!participantJson) return;

  try {
    const participant = JSON.parse(participantJson);
    Object.assign(participant, updates);
    await redis.hset(key, userId, JSON.stringify(participant));
    await redis.expire(key, PARTICIPANT_HASH_TTL_SECONDS);
  } catch {
    // Skip malformed entries
  }
}

/**
 * Get all participants in a voice channel from Redis.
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

  participants.sort((a, b) => a.joinedAt - b.joinedAt);
  return participants;
}

/**
 * Check if user is already in any voice channel.
 */
export async function getUserCurrentChannel(
  userId: string,
): Promise<string | null> {
  const redis = getRedis();
  return redis.get(userVoiceKey(userId));
}

// ============================================================================
// Screen Share Helpers (Redis)
// ============================================================================

/**
 * Atomically start screen share (single-screener enforcement via SETNX).
 * Returns "ok" on success, "already_sharing" if another user has the lock,
 * or "not_in_channel" if the user isn't a participant.
 */
async function startScreenShareInRedis(
  channelId: string,
  userId: string,
): Promise<"ok" | "already_sharing" | "not_in_channel"> {
  const redis = getRedis();
  const key = screenshareKey(channelId);

  // Check user is in channel
  const isInChannel = await redis.hexists(participantsKey(channelId), userId);
  if (!isInChannel) {
    return "not_in_channel";
  }

  // Atomic single-screener enforcement
  const wasSet = await redis.setnx(key, userId);
  if (!wasSet) {
    // Check if same user (allow re-start)
    const existing = await redis.get(key);
    if (existing !== userId) {
      return "already_sharing";
    }
  }

  // Update participant streaming state
  await updateParticipantFields(channelId, userId, { streaming: true });

  return "ok";
}

/**
 * Stop screen share. Only the current screener can stop.
 */
async function stopScreenShareInRedis(
  channelId: string,
  userId: string,
): Promise<"ok" | "not_sharing"> {
  const redis = getRedis();
  const key = screenshareKey(channelId);

  const current = await redis.get(key);
  if (current !== userId) {
    return "not_sharing";
  }

  await redis.del(key);
  await updateParticipantFields(channelId, userId, { streaming: false });

  return "ok";
}

/**
 * Force stop screen share for a user (called on disconnect).
 * Only deletes if the user is the current screener. Non-throwing.
 */
async function forceStopScreenShare(
  channelId: string,
  userId: string,
): Promise<void> {
  try {
    const redis = getRedis();
    const key = screenshareKey(channelId);
    const current = await redis.get(key);
    if (current === userId) {
      await redis.del(key);
    }
  } catch (error) {
    log.error("Error force-stopping screen share", { error });
  }
}

// ============================================================================
// Voice Channel Operations
// ============================================================================

/**
 * Join a voice channel.
 */
export async function joinVoiceChannel(
  channelId: string,
  userId: string,
  username: string,
): Promise<
  VoiceResult<{ token: string; url: string; participants: VoiceParticipant[] }>
> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  if (channel.type !== "voice") {
    return err("NOT_VOICE_CHANNEL", "This is not a voice channel");
  }

  // Check CONNECT permission
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return err(
      permResult.error.code as VoiceErrorCode,
      permResult.error.message,
    );
  }

  if (!hasPermission(permResult.value, Permissions.CONNECT)) {
    return err(
      "PERMISSION_DENIED",
      "You do not have permission to connect to this voice channel",
    );
  }

  // Auto-leave current channel if in another one
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel && currentChannel !== channelId) {
    await leaveVoiceChannel(currentChannel, userId);
  }

  const canSpeak = hasPermission(permResult.value, Permissions.SPEAK);

  // Generate LiveKit token directly
  let token: string;
  try {
    token = await generateLiveKitToken(
      userId,
      username,
      channelId,
      canSpeak,
      true, // canSubscribe
    );
  } catch (error) {
    log.error("Failed to generate LiveKit token", { error });
    return err("LIVEKIT_ERROR", "Failed to generate voice token");
  }

  const url = getLiveKitUrl();

  // Add participant to Redis
  const participant: VoiceParticipant = {
    userId,
    username,
    muted: false,
    deafened: false,
    streaming: false,
    speaking: false,
    joinedAt: Date.now(),
  };

  await addParticipant(channelId, participant);

  // Get all current participants (including the new one)
  const participants = await getParticipants(channelId);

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

  return ok({ token, url, participants });
}

/**
 * Leave a voice channel.
 */
export async function leaveVoiceChannel(
  channelId: string,
  userId: string,
): Promise<VoiceResult<void>> {
  const redis = getRedis();

  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  // Clean up screen share if user was sharing
  await forceStopScreenShare(channelId, userId);

  // Remove participant from Redis
  await removeParticipant(channelId, userId);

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

  return ok(undefined);
}

/**
 * Get voice channel state.
 */
export async function getVoiceChannelState(
  channelId: string,
  userId: string,
): Promise<VoiceResult<VoiceChannelState>> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  if (channel.type !== "voice") {
    return err("NOT_VOICE_CHANNEL", "This is not a voice channel");
  }

  // Check VIEW_CHANNELS permission
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return err(
      permResult.error.code as VoiceErrorCode,
      permResult.error.message,
    );
  }

  const participants = await getParticipants(channelId);
  return ok({ channelId, participants });
}

/**
 * Update voice state (mute/deafen/speaking).
 */
export async function updateVoiceState(
  channelId: string,
  userId: string,
  state: { muted?: boolean; deafened?: boolean; speaking?: boolean },
): Promise<VoiceResult<void>> {
  // Verify user is in this channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return err("NOT_IN_CHANNEL", "You are not in this voice channel");
  }

  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  // Update state in Redis
  await updateParticipantFields(channelId, userId, state);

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

  return ok(undefined);
}

/**
 * Remove user from all voice channels (called on disconnect).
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
 * Start screen sharing in a voice channel.
 * Returns the effective quality after capping against server/platform limits.
 */
export async function startScreenShare(
  channelId: string,
  userId: string,
  quality: ScreenShareQuality = "1080p30",
): Promise<VoiceResult<{ effectiveQuality: ScreenShareQuality }>> {
  // Verify user is in this channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return err("NOT_IN_CHANNEL", "You are not in this voice channel");
  }

  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  // Check if screen share is enabled for this server (F053)
  // Fail-closed: if settings can't be read, deny the request
  const serverSettingsResult = await getServerSettings(channel.serverId);
  if (!serverSettingsResult.ok) {
    return err(
      "PERMISSION_DENIED",
      "Could not verify screen share permissions",
    );
  }
  if (!serverSettingsResult.value.screenShareEnabled) {
    return err(
      "PERMISSION_DENIED",
      "Screen sharing is disabled for this server",
    );
  }

  // Check SPEAK permission (required for screen share)
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return err(
      permResult.error.code as VoiceErrorCode,
      permResult.error.message,
    );
  }

  if (!hasPermission(permResult.value, Permissions.SPEAK)) {
    return err(
      "PERMISSION_DENIED",
      "You need SPEAK permission to share your screen",
    );
  }

  // Cap quality to effective maximum (F053)
  // Reuse already-fetched server settings to avoid duplicate DB/cache read
  const platformSettings = await getPlatformSettings();
  const effectiveQuality = capScreenShareQuality(
    quality,
    serverSettingsResult.value.maxScreenShareQuality,
    platformSettings.maxScreenShareQuality,
  );

  // Enforce single-screener via Redis SETNX
  const result = await startScreenShareInRedis(channelId, userId);
  if (result === "already_sharing") {
    return err(
      "ALREADY_SHARING",
      "Another user is already sharing in this channel",
    );
  }
  if (result === "not_in_channel") {
    return err("NOT_IN_CHANNEL", "You are not in this voice channel");
  }

  // Publish voice:state_update event with streaming: true
  await publishVoiceEvent(channel.serverId, {
    type: "voice:state_update",
    serverId: channel.serverId,
    channelId,
    userId,
    state: { streaming: true },
  });

  return ok({ effectiveQuality });
}

/**
 * Stop screen sharing.
 */
export async function stopScreenShare(
  channelId: string,
  userId: string,
): Promise<VoiceResult<void>> {
  // Verify user is in this channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return err("NOT_IN_CHANNEL", "You are not in this voice channel");
  }

  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  const result = await stopScreenShareInRedis(channelId, userId);
  if (result === "not_sharing") {
    return err("NOT_SHARING", "You are not sharing your screen");
  }

  // Publish voice:state_update event with streaming: false
  await publishVoiceEvent(channel.serverId, {
    type: "voice:state_update",
    serverId: channel.serverId,
    channelId,
    userId,
    state: { streaming: false },
  });

  return ok(undefined);
}
