// DM Typing indicator service (F013)
// Tracks who is typing in DM conversations

import { wsLog } from "../platform/logger";
import { getRedis } from "@commune/utils/redis";

// Redis key format: dm:typing:{conversationId}
// Value: Hash of { [userId]: JSON.stringify({ username, timestamp }) }

const TYPING_TTL_SECONDS = 10; // Typing expires after 10 seconds

interface TypingUser {
  id: string;
  username: string;
}

/**
 * Mark a user as typing in a DM conversation
 */
export async function startDMTyping(
  conversationId: string,
  userId: string,
  username: string,
): Promise<void> {
  const redis = getRedis();
  const key = `dm:typing:${conversationId}`;

  // Store typing info with timestamp
  await redis.hset(
    key,
    userId,
    JSON.stringify({ username, timestamp: Date.now() }),
  );

  // Set TTL on the key (resets on each update)
  await redis.expire(key, TYPING_TTL_SECONDS);
}

/**
 * Remove a user from typing in a DM conversation
 */
export async function stopDMTyping(
  conversationId: string,
  userId: string,
): Promise<void> {
  const redis = getRedis();
  const key = `dm:typing:${conversationId}`;

  await redis.hdel(key, userId);
}

/**
 * Get all users currently typing in a DM conversation
 */
export async function getDMTypingUsers(
  conversationId: string,
): Promise<TypingUser[]> {
  const redis = getRedis();
  const key = `dm:typing:${conversationId}`;

  const data = await redis.hgetall(key);
  if (!data) return [];

  const now = Date.now();
  const users: TypingUser[] = [];

  for (const [userId, value] of Object.entries(data)) {
    try {
      const parsed = JSON.parse(value as string) as {
        username: string;
        timestamp: number;
      };

      // Only include if not expired (within TTL)
      if (now - parsed.timestamp < TYPING_TTL_SECONDS * 1000) {
        users.push({
          id: userId,
          username: parsed.username,
        });
      }
    } catch (err) {
      // Skip invalid entries
      wsLog.error("Error parsing DM typing data", { error: err });
    }
  }

  return users;
}

/**
 * Remove a user from all DM typing indicators
 * Called when user disconnects
 */
export async function removeUserFromAllDMTyping(userId: string): Promise<void> {
  const redis = getRedis();

  // Get all DM typing keys
  const keys = await redis.keys("dm:typing:*");

  // Remove user from each
  for (const key of keys) {
    await redis.hdel(key, userId);
  }
}
