// Typing indicator service using Redis (F004b)
// Uses a sorted set with timestamps to track who is typing

import { getRedis } from "@commune/utils/redis";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "ws", "typing"]);

const TYPING_TIMEOUT_MS = 10000; // 10 seconds

interface TypingUser {
  id: string;
  username: string;
}

/**
 * Mark a user as typing in a channel
 */
export async function startTyping(
  channelId: string,
  userId: string,
  username: string,
): Promise<void> {
  const redis = getRedis();
  const key = `typing:${channelId}`;
  const now = Date.now();

  // Store user data as JSON with timestamp as score
  const userData = JSON.stringify({ id: userId, username });
  await redis.zadd(key, now, userData);

  // Set expiry on the key (cleanup if channel becomes inactive)
  await redis.expire(key, Math.ceil(TYPING_TIMEOUT_MS / 1000) + 1);
}

/**
 * Mark a user as no longer typing in a channel
 */
export async function stopTyping(
  channelId: string,
  userId: string,
): Promise<void> {
  const redis = getRedis();
  const key = `typing:${channelId}`;

  // Get all members and remove the one matching this userId
  const members = await redis.zrange(key, 0, -1);
  for (const member of members) {
    try {
      const parsed = JSON.parse(member) as TypingUser;
      if (parsed.id === userId) {
        await redis.zrem(key, member);
        break;
      }
    } catch (error) {
      log.warn("Failed to parse typing entry in stopTyping", {
        error,
        channelId,
      });
    }
  }
}

/**
 * Get all users currently typing in a channel
 * Automatically removes entries older than TYPING_TIMEOUT_MS
 */
export async function getTypingUsers(channelId: string): Promise<TypingUser[]> {
  const redis = getRedis();
  const key = `typing:${channelId}`;
  const cutoff = Date.now() - TYPING_TIMEOUT_MS;

  // Remove expired entries (score < cutoff)
  await redis.zremrangebyscore(key, "-inf", cutoff);

  // Get remaining users
  const members = await redis.zrange(key, 0, -1);
  const users: TypingUser[] = [];

  for (const member of members) {
    try {
      const parsed = JSON.parse(member) as TypingUser;
      users.push(parsed);
    } catch (error) {
      log.warn("Failed to parse typing entry in getTypingUsers", {
        error,
        channelId,
      });
    }
  }

  return users;
}

/**
 * Clear all typing indicators for a channel
 */
export async function clearTyping(channelId: string): Promise<void> {
  const redis = getRedis();
  const key = `typing:${channelId}`;
  await redis.del(key);
}

/**
 * Remove a user from all typing indicators (on disconnect)
 */
export async function removeUserFromAllTyping(userId: string): Promise<void> {
  const redis = getRedis();

  // Get all typing keys
  const keys = await redis.keys("typing:*");

  for (const key of keys) {
    const members = await redis.zrange(key, 0, -1);
    for (const member of members) {
      try {
        const parsed = JSON.parse(member) as TypingUser;
        if (parsed.id === userId) {
          await redis.zrem(key, member);
        }
      } catch (error) {
        log.warn("Failed to parse typing entry in removeUserFromAllTyping", {
          error,
          userId,
        });
      }
    }
  }
}
