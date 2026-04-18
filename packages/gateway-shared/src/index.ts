// Shared platform utilities for Commune gateways

// Result types
export { type ServiceError, type Result, ok, err } from "./result";

// Crypto utilities
export { sha256Hex } from "./crypto";

// JWT utilities
export {
  type TokenPayload,
  type TokenError,
  type TokenResult,
  type TokenAudience,
  type TokenIssueOptions,
  type TokenVerifyOptions,
  AUDIENCES,
  ACCESS_TOKEN_LIFETIME_SECONDS,
  generateAccessToken,
  generateRefreshToken,
  verifyToken,
  generateTokenPair,
} from "./jwt";

// Access token denylist (emergency revocation)
export {
  ACCESS_TOKEN_DENYLIST_PREFIX,
  revokeAccessToken,
  isAccessTokenDenylisted,
} from "./access-token-denylist";

// Password utilities
export {
  ARGON2_OPTIONS,
  hashPassword,
  verifyPassword,
  passwordNeedsRehash,
  isPasswordHashSaturated,
  setPasswordMetricsCounters,
  PasswordHashSaturatedError,
} from "./password";

// Login helpers (shared timing equalization, per-account rate limit, rehash)
export {
  verifyPasswordConstantTime,
  checkPerAccountLoginRateLimit,
  maybeRehashInBackground,
} from "./auth-login";

// Cookie utilities
export {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  CSRF_HEADER,
  setAuthCookies,
  clearAuthCookies,
  getCookie,
  generateCsrfToken,
  setCsrfCookie,
  clearCsrfCookie,
} from "./cookies";

// CSRF middleware
export { createCsrfMiddleware } from "./csrf";

// Route helpers
export {
  getErrorStatus,
  serviceError,
  serviceResponse,
  escapeLikePattern,
} from "./route-helpers";

// Security headers
export { securityHeaders } from "./security-headers";

// Body limit middleware
export { bodyLimit, FILE_UPLOAD_BODY_LIMIT } from "./body-limit";

// Redis helpers
export {
  redis,
  ABSOLUTE_SESSION_TTL,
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
  setRateLimitMetricsCounter,
} from "./redis";

// Auth gate
export { markPublic, authGate } from "./auth-gate";

// Request context
export { requestContextMiddleware } from "./request-context";

// Client IP extraction
export { getClientIp, type GetClientIpOptions } from "./client-ip";

// Metrics (F059)
export {
  createMetrics,
  type MetricsOptions,
  type MetricsInstance,
  type MetricsCounter,
  type MetricsSimpleCounter,
  type MetricsHistogram,
  type JobMetricsHandles,
} from "./metrics";
