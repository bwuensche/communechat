// Shared Redis helpers for sessions and rate limiting

import { getRedis } from "@commune/utils/redis";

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
}

export async function getSession(
  refreshToken: string,
): Promise<SessionData | null> {
  const redis = getRedis();
  const key = `session:${refreshToken}`;
  const data = await redis.get(key);
  return data ? JSON.parse(data) : null;
}

export async function deleteSession(refreshToken: string): Promise<void> {
  const redis = getRedis();
  const key = `session:${refreshToken}`;
  await redis.del(key);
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

  return {
    allowed: count <= config.maxAttempts,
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
