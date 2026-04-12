import type { Context, Next } from "hono";
import { getLogger } from "@commune/utils/logger";
import { timingSafeEqual, createHash } from "crypto";
import { getValidatedClientIp } from "./global-admin-middleware";

const log = getLogger(["commune", "admin-gateway", "api-key"]);

// System sentinel user ID for API key authenticated requests
export const SYSTEM_IAC_USER_ID = "00000000-0000-0000-0000-000000000000";

export const API_KEY_PREFIX = "adminkey_";
export const MIN_API_KEY_LENGTH = 32;

/**
 * Constant-time API key validation. SHA-256 hashes both sides to equal-length
 * digests before comparing — prevents leaking the configured key's length
 * via timing. Exported so tests can exercise the same code path the
 * middleware uses.
 */
export function validateApiKey(
  providedKey: string,
  configuredKeyHash: Buffer,
): boolean {
  const providedKeyHash = createHash("sha256").update(providedKey).digest();
  return timingSafeEqual(providedKeyHash, configuredKeyHash);
}

declare module "hono" {
  interface ContextVariableMap {
    isApiKeyAuth: boolean;
    rateLimitId: string;
  }
}

// Hash the configured key to a fixed-length digest at startup.
// Comparing SHA-256 digests prevents length-leaking via timing
// and ensures timingSafeEqual always receives equal-length buffers.
let configuredKeyHash: Buffer | null = null;

const rawKey = process.env.ADMIN_API_KEY;
if (rawKey) {
  if (rawKey.length < MIN_API_KEY_LENGTH) {
    log.error(
      `ADMIN_API_KEY is too short (must be at least ${MIN_API_KEY_LENGTH} characters). API key auth disabled.`,
    );
  } else {
    configuredKeyHash = createHash("sha256").update(rawKey).digest();
    log.info("API key authentication enabled");
  }
}

/**
 * Middleware for API key authentication.
 *
 * Checks for `Authorization: Bearer adminkey_<key>` header.
 * - If no ADMIN_API_KEY configured: passthrough (no-op).
 * - If header absent or doesn't start with adminkey_: passthrough to JWT auth.
 * - If key matches: sets auth context and continues.
 * - If key doesn't match: returns 401 immediately.
 */
export async function apiKeyMiddleware(c: Context, next: Next) {
  // No API key configured — feature disabled, pass through
  if (!configuredKeyHash) {
    return next();
  }

  const authHeader = c.req.header("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next();
  }

  const token = authHeader.slice(7);

  // Only handle adminkey_ prefixed tokens; let JWT auth handle others
  if (!token.startsWith(API_KEY_PREFIX)) {
    return next();
  }

  const providedKey = token.slice(API_KEY_PREFIX.length);

  if (!validateApiKey(providedKey, configuredKeyHash)) {
    log.warn("API key auth: invalid key");
    return c.json({ code: "INVALID_API_KEY", message: "Invalid API key" }, 401);
  }

  // Valid API key — set auth context
  c.set("userId", SYSTEM_IAC_USER_ID);
  c.set("isGlobalAdmin", true);
  c.set("authResolved", true);
  c.set("isApiKeyAuth", true);

  // Derive a unique rate-limit identifier from the API key hash so that
  // different CI/CD pipelines using different keys get separate rate-limit buckets
  // instead of sharing the sentinel SYSTEM_IAC_USER_ID bucket.
  const rateLimitId = `iac_${createHash("sha256").update(providedKey).digest("hex").slice(0, 16)}`;
  c.set("rateLimitId", rateLimitId);

  // Extract validated IP and user agent for audit logging
  c.set("ipAddress", getValidatedClientIp(c));
  c.set("userAgent", c.req.header("user-agent") || null);

  return next();
}
