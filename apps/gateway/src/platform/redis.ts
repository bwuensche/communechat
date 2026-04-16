// Re-export shared Redis utilities
export {
  redis,
  type SessionData,
  type RateLimitResult,
  type RateLimitConfig,
  storeSession,
  getSession,
  deleteSession,
  invalidateAllUserSessions,
  checkRateLimitGeneric,
  checkRateLimit,
  rateLimit,
} from "@commune/gateway-shared";

// Gateway-specific rate limit configurations
export const RATE_LIMITS = {
  // PERF-009: Per-IP login limit loosened from 5 → 20 now that we also
  // enforce a per-account limit (10/15min) via checkPerAccountLoginRateLimit.
  // The per-IP bucket is a broad brute-force guard; shared NATs would lock
  // out entire offices at the old value. The per-account bucket provides
  // the real stuffing backstop regardless of source IP.
  login: { maxAttempts: 20, windowSeconds: 15 * 60 }, // 20 attempts per 15 min
  register: { maxAttempts: 3, windowSeconds: 60 * 60 }, // 3 registrations per hour
  resendVerification: { maxAttempts: 3, windowSeconds: 15 * 60 }, // 3 resends per 15 min
  fileUpload: { maxAttempts: 30, windowSeconds: 60 }, // 30 uploads per minute
  // Message streaming operations (F037)
  messageStreamStart: { maxAttempts: 10, windowSeconds: 60 },
  messageStreamAppend: { maxAttempts: 600, windowSeconds: 60 },
  messageStreamEnd: { maxAttempts: 10, windowSeconds: 60 },
  // Audit log operations (F017)
  auditLogs: { maxAttempts: 30, windowSeconds: 60 },
  // Password change operations
  passwordChange: { maxAttempts: 5, windowSeconds: 60 * 60 },
  // Member search autocomplete (F036)
  memberSearch: { maxAttempts: 30, windowSeconds: 60 },
  // Agent API operations (F038)
  agentSearch: { maxAttempts: 20, windowSeconds: 60 },
  agentMemoryWrite: { maxAttempts: 60, windowSeconds: 60 },
  // Agent status operations
  agentStatus: { maxAttempts: 30, windowSeconds: 60 },
  // Agent thread operations (F043)
  agentThreadList: { maxAttempts: 30, windowSeconds: 60 },
  agentThreadContext: { maxAttempts: 60, windowSeconds: 60 },
  agentThreadActivity: { maxAttempts: 30, windowSeconds: 60 },
  agentBatchMessages: { maxAttempts: 30, windowSeconds: 60 },
  // GenUI component interactions (F044)
  componentInteraction: { maxAttempts: 30, windowSeconds: 60 },
  // Message search (F046)
  messageSearch: { maxAttempts: 30, windowSeconds: 60 },
  // API token management (F045b)
  tokenCreate: { maxAttempts: 10, windowSeconds: 60 * 60 },
  // Inbound webhooks (F057)
  webhookIngest: { maxAttempts: 30, windowSeconds: 60 },
  webhookCreate: { maxAttempts: 10, windowSeconds: 60 * 60 },
  // User search (F013)
  userSearch: { maxAttempts: 20, windowSeconds: 60 },
  // RL-001: generic bucket covering every DM write (create, send, edit,
  // delete, group-rename, participant add/remove, leave). 60/min is ~1/s
  // steady, well above normal chat cadence but tight enough to block
  // bulk enumeration / spam from a single account.
  dmMutation: { maxAttempts: 60, windowSeconds: 60 },
  // RL-002: message history pagination. Cursor-based reads amplify — a
  // scraper can pull ~50 messages per request. 120/min caps throughput at
  // ~2 pages/s, fine for a human scrolling a channel.
  messageHistory: { maxAttempts: 120, windowSeconds: 60 },
  // RL-003: public invite lookup (unauthenticated — must key per-IP).
  // Invites are nanoid(8) ≈ 2.8e14 space so brute-forcing is already
  // intractable, but a tight cap defense-in-depth against a distributed
  // guess cluster also silences public-endpoint noise.
  inviteLookup: { maxAttempts: 20, windowSeconds: 60 },
} as const;
