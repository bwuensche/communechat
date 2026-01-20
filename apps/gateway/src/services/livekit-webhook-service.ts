// LiveKit Webhook Service
// Handles LiveKit webhook events for voice room cleanup

import { leaveVoiceChannel, getParticipants } from "./voice-service";
import { getRedis } from "@commune/utils/redis";

/**
 * Handle participant_left event from LiveKit
 *
 * Called when LiveKit detects a participant has disconnected.
 * This is faster than WebSocket disconnect for network loss scenarios.
 *
 * @param channelId - The voice channel ID (LiveKit room name)
 * @param userId - The user ID (LiveKit participant identity)
 */
export async function handleParticipantLeft(
  channelId: string,
  userId: string,
): Promise<void> {
  console.log(
    `[livekit-webhook] participant_left: user=${userId} channel=${channelId}`,
  );

  // leaveVoiceChannel is idempotent - safe to call even if user already left
  const result = await leaveVoiceChannel(channelId, userId);

  if (!result.ok) {
    // Log but don't fail - the user may have already been removed
    console.warn(
      `[livekit-webhook] leaveVoiceChannel returned error for user=${userId}: ${result.error.code}`,
    );
  }
}

/**
 * Handle room_finished event from LiveKit
 *
 * Called when a LiveKit room is closed (all participants left).
 * Ensures any stale participant data is cleaned up.
 *
 * @param channelId - The voice channel ID (LiveKit room name)
 */
export async function handleRoomFinished(channelId: string): Promise<void> {
  console.log(`[livekit-webhook] room_finished: channel=${channelId}`);

  // Get any remaining participants (shouldn't be any, but clean up just in case)
  const participants = await getParticipants(channelId);

  if (participants.length > 0) {
    console.warn(
      `[livekit-webhook] room_finished but ${participants.length} participants remain, cleaning up`,
    );

    // Clean up each remaining participant
    for (const participant of participants) {
      await leaveVoiceChannel(channelId, participant.userId);
    }
  }

  // Clean up the participants hash in Redis if it still exists
  const redis = getRedis();
  await redis.del(`voice:${channelId}:participants`);
}

/**
 * Handle participant_joined event from LiveKit
 *
 * This is informational - we already track joins through our own API.
 * But we log it for debugging/correlation.
 *
 * @param channelId - The voice channel ID (LiveKit room name)
 * @param userId - The user ID (LiveKit participant identity)
 * @param username - The username (LiveKit participant name)
 */
export async function handleParticipantJoined(
  channelId: string,
  userId: string,
  username: string,
): Promise<void> {
  console.log(
    `[livekit-webhook] participant_joined: user=${userId} (${username}) channel=${channelId}`,
  );
  // No action needed - joins are already tracked through our voice API
}
