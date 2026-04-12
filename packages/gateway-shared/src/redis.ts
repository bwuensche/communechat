// Shared Redis helpers for sessions and rate limiting

import { getRedis } from "@commune/utils/redis";
import type { MetricsCounter } from "./metrics";

let rateLimitCounter: MetricsCounter | null = null;
export function setRateLimitMetricsCounter(c: MetricsCounter) {
  rateLimitCounter = c;
}

export const redis = getRedis();

const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days in seconds

export interface SessionData {
  userId: string;
  deviceId: string;
  createdAt: string;
}

// Session management

export async function storeSession(
  refreshToken: string,
  data: SessionData,
): Promise<void> {
  const redis = getRedis();
  const key = `session:${refreshToken}`;
  await redis.set(key, JSON.stringify(data), "EX", SESSION_TTL);

  // Track this refresh token in the user's session SET for bulk invalidation
  const userSetKey = `user-sessions:${data.userId}`;
  await redis.sadd(userSetKey, refreshToken);
  await redis.expire(userSetKey, SESSION_TTL);
}

export async function getSession(
  refreshToken: string,
): Promise<SessionData | null> {
  const redis = getRedis();
  const key = `session:${refreshToken}`;
  const data = await redis.get(key);
  return data ? JSON.parse(data) : null;
}

export async function deleteSession(
  refreshToken: string,
  userId?: string,
): Promise<void> {
  const redis = getRedis();
  const key = `session:${refreshToken}`;

  // If userId not provided, read the session to get it
  let resolvedUserId = userId;
  if (!resolvedUserId) {
    const data = await redis.get(key);
    if (data) {
      const session: SessionData = JSON.parse(data);
      resolvedUserId = session.userId;
    }
  }

  await redis.del(key);

  // Remove token from user's session SET if we know the userId
  if (resolvedUserId) {
    await redis.srem(`user-sessions:${resolvedUserId}`, refreshToken);
  }
}

/**
 * Invalidate all sessions for a user. Optionally keep one session alive
 * (e.g., the current session during password change).
 */
export async function invalidateAllUserSessions(
  userId: string,
  exceptToken?: string,
): Promise<void> {
  const redis = getRedis();
  const userSetKey = `user-sessions:${userId}`;

  // Get all refresh tokens for this user
  const tokens = await redis.smembers(userSetKey);

  // Build list of session keys to delete (exclude the excepted token)
  const keysToDelete: string[] = tokens
    .filter((token) => token !== exceptToken)
    .map((token) => `session:${token}`);

  // Always delete the SET itself
  keysToDelete.push(userSetKey);

  await redis.del(...keysToDelete);

  // If we're keeping one session, re-create the SET with just that token
  if (exceptToken && tokens.includes(exceptToken)) {
    await redis.sadd(userSetKey, exceptToken);
    await redis.expire(userSetKey, SESSION_TTL);
  }
}

// Rate limiting

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetIn: number;
}

export interface RateLimitConfig {
  maxAttempts: number;
  windowSeconds: number;
}

// Generic rate limiting function
export async function checkRateLimitGeneric(
  identifier: string,
  action: string,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  const redis = getRedis();
  const key = `ratelimit:${identifier}:${action}`;

  const count = await redis.incr(key);

  if (count === 1) {
    await redis.expire(key, config.windowSeconds);
  }

  const ttl = await redis.ttl(key);

  const allowed = count <= config.maxAttempts;
  if (!allowed) {
    rateLimitCounter?.inc({ type: action });
  }

  return {
    allowed,
    remaining: Math.max(0, config.maxAttempts - count),
    resetIn: ttl > 0 ? ttl : config.windowSeconds,
  };
}

// Legacy function for login (backward compatible)
export async function checkRateLimit(ip: string): Promise<RateLimitResult> {
  return checkRateLimitGeneric(ip, "login", {
    maxAttempts: 5,
    windowSeconds: 15 * 60,
  });
}

export async function resetRateLimit(ip: string): Promise<void> {
  const redis = getRedis();
  const key = `ratelimit:${ip}:login`;
  await redis.del(key);
}

// Generic rate limit reset
export async function resetRateLimitGeneric(
  identifier: string,
  action: string,
): Promise<void> {
  const redis = getRedis();
  const key = `ratelimit:${identifier}:${action}`;
  await redis.del(key);
}

// Simple rate limit function for route handlers
export async function rateLimit(
  key: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<boolean> {
  const count = await redis.incr(key);

  if (count === 1) {
    await redis.expire(key, windowSeconds);
  }

  return count > maxAttempts;
}
