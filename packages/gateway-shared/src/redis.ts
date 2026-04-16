// Shared Redis helpers for sessions and rate limiting

import { getRedis } from "@commune/utils/redis";
import type { MetricsCounter } from "./metrics";

let rateLimitCounter: MetricsCounter | null = null;
export function setRateLimitMetricsCounter(c: MetricsCounter) {
  rateLimitCounter = c;
}

export const redis = getRedis();

const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days in seconds
export const ABSOLUTE_SESSION_TTL = 30 * 24 * 60 * 60; // 30 days in seconds

import { sha256Hex } from "./crypto";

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
  const hashed = sha256Hex(refreshToken);
  const key = `session:${hashed}`;
  const userSetKey = `user-sessions:${data.userId}`;

  const pipeline = redis.pipeline();
  pipeline.set(key, JSON.stringify(data), "EX", SESSION_TTL);
  pipeline.sadd(userSetKey, hashed);
  pipeline.expire(userSetKey, SESSION_TTL);
  await pipeline.exec();
}

export async function getSession(
  refreshToken: string,
): Promise<SessionData | null> {
  const redis = getRedis();
  const key = `session:${sha256Hex(refreshToken)}`;
  const data = await redis.get(key);
  return data ? JSON.parse(data) : null;
}

export async function deleteSession(
  refreshToken: string,
  userId?: string,
): Promise<void> {
  const redis = getRedis();
  const hashed = sha256Hex(refreshToken);
  const key = `session:${hashed}`;

  // If userId not provided, read the session to get it
  let resolvedUserId = userId;
  if (!resolvedUserId) {
    const data = await redis.get(key);
    if (data) {
      const session: SessionData = JSON.parse(data);
      resolvedUserId = session.userId;
    }
  }

  const pipeline = redis.pipeline();
  pipeline.del(key);
  if (resolvedUserId) {
    pipeline.srem(`user-sessions:${resolvedUserId}`, hashed);
  }
  await pipeline.exec();
}

/**
 * Invalidate all sessions for a user. Optionally keep one session alive
 * (e.g., the current session during password change).
 * @param exceptToken - raw (unhashed) refresh token to keep alive
 */
export async function invalidateAllUserSessions(
  userId: string,
  exceptToken?: string,
): Promise<void> {
  const redis = getRedis();
  const userSetKey = `user-sessions:${userId}`;
  const hashedExcept = exceptToken ? sha256Hex(exceptToken) : undefined;

  // Get all hashed refresh tokens for this user
  const hashedTokens = await redis.smembers(userSetKey);

  // Build list of session keys to delete (exclude the excepted token)
  const keysToDelete: string[] = hashedTokens
    .filter((token) => token !== hashedExcept)
    .map((token) => `session:${token}`);

  // Always delete the SET itself
  keysToDelete.push(userSetKey);

  await redis.del(...keysToDelete);

  // If we're keeping one session, re-create the SET with just the hashed token
  if (hashedExcept && hashedTokens.includes(hashedExcept)) {
    await redis.sadd(userSetKey, hashedExcept);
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

// Atomic Lua script for rate limiting — INCR + EXPIRE + TTL in a single
// round-trip. Eliminates the race condition where EXPIRE could be lost if the
// process crashes between INCR and EXPIRE, and avoids a separate TTL call.
const RATE_LIMIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return {count, ttl}
`;

// Generic rate limiting function.
//
// FAIL-CLOSED: Redis errors propagate to the caller — a Redis outage means
// auth routes return 500 rather than allowing unrestricted traffic through
// (CQ-008). This is intentional: rate limiting is the only credential-
// stuffing defense, so degrading to "allow all" would be unsafe. Callers
// that want fail-open semantics must wrap this in their own try/catch.
export async function checkRateLimitGeneric(
  identifier: string,
  action: string,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  const redis = getRedis();
  const key = `ratelimit:${identifier}:${action}`;

  const result = (await redis.eval(
    RATE_LIMIT_SCRIPT,
    1,
    key,
    config.windowSeconds,
  )) as [number, number];

  const [count, ttl] = result;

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

// Legacy function for login (backward compatible).
// Note: the per-IP budget is intentionally loose (PERF-009) because the
// per-account budget (checkPerAccountLoginRateLimit in auth-login.ts) is the
// authoritative stuffing guard. A strict per-IP limit here caused shared NATs
// to lock out entire offices.
export async function checkRateLimit(ip: string): Promise<RateLimitResult> {
  return checkRateLimitGeneric(ip, "login", {
    maxAttempts: 20,
    windowSeconds: 15 * 60,
  });
}

// Simple rate limit function for route handlers
export async function rateLimit(
  key: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<boolean> {
  const redis = getRedis();
  const result = (await redis.eval(
    RATE_LIMIT_SCRIPT,
    1,
    key,
    windowSeconds,
  )) as [number, number];

  return result[0] > maxAttempts;
}
