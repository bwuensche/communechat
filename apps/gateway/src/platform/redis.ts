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
  resetRateLimit,
  resetRateLimitGeneric,
  rateLimit,
} from "@commune/gateway-shared";

// Gateway-specific rate limit configurations
export const RATE_LIMITS = {
  login: { maxAttempts: 5, windowSeconds: 15 * 60 }, // 5 attempts per 15 min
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
} as const;
