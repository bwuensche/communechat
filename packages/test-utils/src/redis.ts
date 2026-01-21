// Redis utilities for integration testing
// Provides functions to manage Redis state during tests

import Redis from "ioredis";

// Test Redis connection string - uses same Redis instance but different keys
const TEST_REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

let redisClient: Redis | null = null;

/**
 * Get or create the test Redis client
 */
export function getTestRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(TEST_REDIS_URL);
  }
  return redisClient;
}

/**
 * Clear all rate limit keys from Redis
 * Call this in beforeEach to ensure tests start with clean rate limits
 */
export async function clearRateLimits(): Promise<void> {
  const redis = getTestRedis();

  // Find all rate limit keys
  const keys = await redis.keys("ratelimit:*");

  if (keys.length > 0) {
    await redis.del(...keys);
  }
}

/**
 * Clear specific rate limit for an IP/action combination
 */
export async function clearRateLimit(
  ip: string,
  action: string,
): Promise<void> {
  const redis = getTestRedis();
  const key = `ratelimit:${ip}:${action}`;
  await redis.del(key);
}

/**
 * Close the test Redis connection
 */
export async function closeTestRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
}
