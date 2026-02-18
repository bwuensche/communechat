// Gateway-specific Redis helpers for sessions and rate limiting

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

// Rate limit configurations for different endpoints
export interface RateLimitConfig {
  maxAttempts: number;
  windowSeconds: number;
}

export const RATE_LIMITS = {
  login: { maxAttempts: 5, windowSeconds: 15 * 60 }, // 5 attempts per 15 min
  register: { maxAttempts: 3, windowSeconds: 60 * 60 }, // 3 registrations per hour
  resendVerification: { maxAttempts: 3, windowSeconds: 15 * 60 }, // 3 resends per 15 min
  fileUpload: { maxAttempts: 30, windowSeconds: 60 }, // 30 uploads per minute
  // Stream operations (F014)
  streamStart: { maxAttempts: 5, windowSeconds: 60 }, // 5 stream starts per minute
  streamJoin: { maxAttempts: 10, windowSeconds: 60 }, // 10 stream joins per minute
  streamChat: { maxAttempts: 30, windowSeconds: 60 }, // 30 chat messages per minute
  // Message streaming operations (F037)
  messageStreamStart: { maxAttempts: 10, windowSeconds: 60 }, // 10 stream starts per minute
  messageStreamAppend: { maxAttempts: 600, windowSeconds: 60 }, // 600 appends per minute (10/sec for smooth streaming)
  messageStreamEnd: { maxAttempts: 10, windowSeconds: 60 }, // 10 stream ends per minute
  // Audit log operations (F017)
  auditLogs: { maxAttempts: 30, windowSeconds: 60 }, // 30 requests per minute
  // Password change operations
  passwordChange: { maxAttempts: 5, windowSeconds: 60 * 60 }, // 5 attempts per hour
  // Member search autocomplete (F036)
  memberSearch: { maxAttempts: 30, windowSeconds: 60 }, // 30 searches per minute per server
  // Agent API operations (F038)
  agentSearch: { maxAttempts: 20, windowSeconds: 60 }, // 20 agent searches per minute
  agentMemoryWrite: { maxAttempts: 60, windowSeconds: 60 }, // 60 memory writes per minute
  // Agent status operations
  agentStatus: { maxAttempts: 30, windowSeconds: 60 }, // 30 status updates per minute
  // Agent thread operations (F043)
  agentThreadList: { maxAttempts: 30, windowSeconds: 60 }, // 30 thread list requests per minute
  agentThreadContext: { maxAttempts: 60, windowSeconds: 60 }, // 60 thread context requests per minute
  agentThreadActivity: { maxAttempts: 30, windowSeconds: 60 }, // 30 activity requests per minute
  agentBatchMessages: { maxAttempts: 30, windowSeconds: 60 }, // 30 batch message requests per minute
  // GenUI component interactions (F044)
  componentInteraction: { maxAttempts: 30, windowSeconds: 60 }, // 30 interactions per minute
  // Message search (F046)
  messageSearch: { maxAttempts: 30, windowSeconds: 60 }, // 30 searches per minute
  // API token management (F045b)
  tokenCreate: { maxAttempts: 10, windowSeconds: 60 * 60 }, // 10 tokens per hour
} as const;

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
  return checkRateLimitGeneric(ip, "login", RATE_LIMITS.login);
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
