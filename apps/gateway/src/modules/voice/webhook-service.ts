// LiveKit Webhook Service
// Handles LiveKit webhook events for voice room cleanup

import { leaveVoiceChannel, getParticipants } from "./service";
import { getRedis } from "@commune/utils/redis";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "voice", "webhook"]);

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
  log.debug("participant_left", { userId, channelId });

  // leaveVoiceChannel is idempotent - safe to call even if user already left
  const result = await leaveVoiceChannel(channelId, userId);

  if (!result.ok) {
    // Log but don't fail - the user may have already been removed
    log.warn("leaveVoiceChannel returned error", {
      userId,
      code: result.error.code,
    });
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
  log.debug("room_finished", { channelId });

  // Get any remaining participants (shouldn't be any, but clean up just in case)
  const participants = await getParticipants(channelId);

  if (participants.length > 0) {
    log.warn("room_finished but participants remain, cleaning up", {
      channelId,
      count: participants.length,
    });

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
  log.debug("participant_joined", { userId, username, channelId });
  // No action needed - joins are already tracked through our voice API
}
