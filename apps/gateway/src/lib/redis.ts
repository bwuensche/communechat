// Gateway-specific Redis helpers for sessions and rate limiting

import { getRedis } from '@commune/utils/redis';

const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days in seconds
const RATE_LIMIT_TTL = 60 * 15; // 15 minutes in seconds
const MAX_LOGIN_ATTEMPTS = 5;

export interface SessionData {
  userId: string;
  deviceId: string;
  createdAt: string;
}

// Session management

export async function storeSession(
  refreshToken: string,
  data: SessionData
): Promise<void> {
  const redis = getRedis();
  const key = `session:${refreshToken}`;
  await redis.set(key, JSON.stringify(data), 'EX', SESSION_TTL);
}

export async function getSession(
  refreshToken: string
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

export async function checkRateLimit(ip: string): Promise<RateLimitResult> {
  const redis = getRedis();
  const key = `ratelimit:${ip}:login`;

  const count = await redis.incr(key);

  if (count === 1) {
    await redis.expire(key, RATE_LIMIT_TTL);
  }

  const ttl = await redis.ttl(key);

  return {
    allowed: count <= MAX_LOGIN_ATTEMPTS,
    remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - count),
    resetIn: ttl > 0 ? ttl : RATE_LIMIT_TTL,
  };
}

export async function resetRateLimit(ip: string): Promise<void> {
  const redis = getRedis();
  const key = `ratelimit:${ip}:login`;
  await redis.del(key);
}
