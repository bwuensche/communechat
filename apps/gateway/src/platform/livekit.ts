// LiveKit token generation
// Replaces the Rust media service's livekit module

import { AccessToken } from "livekit-server-sdk";

/** LiveKit API key label — must match LiveKit server's LIVEKIT_KEYS config */
function getLiveKitApiKey(): string {
  const key = process.env.LIVEKIT_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL: LIVEKIT_API_KEY must be set in production");
    }
    return "commune-api";
  }
  return key;
}
const LIVEKIT_API_KEY = getLiveKitApiKey();

/** Token TTL in seconds (1 hour) */
const TOKEN_TTL_SECONDS = 3600;

/**
 * Generate a LiveKit access token for a user to join a room.
 *
 * @param userId - Participant identity
 * @param username - Participant display name
 * @param roomName - Room to join (typically the channel ID)
 * @param canPublish - Whether the user can publish audio/video (SPEAK permission)
 * @param canSubscribe - Whether the user can receive others' streams
 * @returns JWT access token string
 */
export async function generateLiveKitToken(
  userId: string,
  username: string,
  roomName: string,
  canPublish: boolean,
  canSubscribe: boolean,
): Promise<string> {
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiSecret) {
    throw new Error("LIVEKIT_API_SECRET environment variable is required");
  }

  const token = new AccessToken(LIVEKIT_API_KEY, apiSecret, {
    identity: userId,
    name: username,
    ttl: TOKEN_TTL_SECONDS,
  });

  token.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish,
    canSubscribe,
    canPublishData: true, // Allow data channel for events
  });

  return await token.toJwt();
}

/**
 * Get the LiveKit server URL from environment.
 */
export function getLiveKitUrl(): string {
  const url = process.env.LIVEKIT_URL;
  if (!url) {
    throw new Error("LIVEKIT_URL environment variable is required");
  }
  return url;
}
