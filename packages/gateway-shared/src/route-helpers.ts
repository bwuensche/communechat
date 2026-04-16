// Centralized error-to-HTTP status mapping and response helpers

import type { Context } from "hono";
import type { Result, ServiceError } from "./result";

type StatusCode = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 502 | 503;

const ERROR_STATUS_MAP: Record<string, StatusCode> = {
  // 403 — Forbidden (permission / membership)
  NOT_MEMBER: 403,
  PERMISSION_DENIED: 403,
  NOT_OWNER: 403,
  NOT_AUTHOR: 403,
  NOT_PARTICIPANT: 403,
  NOT_AN_AGENT: 403,
  FORBIDDEN: 403,
  THREAD_ARCHIVED: 403,
  NOT_AUTHORIZED: 403,
  REGISTRATION_DISABLED: 403,

  // 404 — Not Found
  KEY_NOT_FOUND: 404,
  MESSAGE_NOT_FOUND: 404,
  CHANNEL_NOT_FOUND: 404,
  SERVER_NOT_FOUND: 404,
  FILE_NOT_FOUND: 404,
  SOUND_NOT_FOUND: 404,
  THREAD_NOT_FOUND: 404,
  ROLE_NOT_FOUND: 404,
  INVITE_NOT_FOUND: 404,
  USER_NOT_FOUND: 404,
  CONVERSATION_NOT_FOUND: 404,
  TOKEN_NOT_FOUND: 404,
  AUDIT_LOG_NOT_FOUND: 404,
  REACTION_NOT_FOUND: 404,
  CATEGORY_NOT_FOUND: 404,
  OVERRIDE_NOT_FOUND: 404,
  MEMBER_NOT_FOUND: 404,
  REPORT_NOT_FOUND: 404,
  ATTACHMENT_NOT_FOUND: 404,
  NOT_FOUND: 404,

  // 401 — Unauthorized (auth)
  INVALID_CREDENTIALS: 401,
  TOKEN_INVALID: 401,
  TOKEN_EXPIRED: 401,
  ACCOUNT_SUSPENDED: 401,
  PASSWORD_RESET_REQUIRED: 401,

  // 403 — Forbidden (auth / permission / membership)
  EMAIL_NOT_VERIFIED: 403,

  // 409 — Conflict
  THREAD_EXISTS: 409,
  ALREADY_MEMBER: 409,
  ALREADY_SHARING: 409,
  EMAIL_EXISTS: 409,
  USERNAME_EXISTS: 409,
  USER_ALREADY_SUSPENDED: 409,
  USER_ALREADY_ADMIN: 409,

  // 413 — Payload Too Large
  FILE_TOO_LARGE: 413,

  // 429 — Rate Limited
  RATE_LIMITED: 429,
  RATE_LIMIT_EXCEEDED: 429,

  // 500 — Internal Server Error
  INTERNAL_ERROR: 500,
  UPLOAD_FAILED: 500,
  REGISTRATION_ERROR: 500,
  SEARCH_FAILED: 500,
  DATABASE_ERROR: 500,

  // 500 — LiveKit token generation failure
  LIVEKIT_ERROR: 500,

  // 503 — Service Unavailable (back-pressure)
  SERVICE_UNAVAILABLE: 503,
};

/**
 * Resolve an error code to an HTTP status code.
 * Falls back to 400 (Bad Request) for unrecognized codes.
 */
export function getErrorStatus(code: string): StatusCode | 400 {
  // eslint-disable-next-line security/detect-object-injection -- const lookup table with string-literal keys; code is an internal error code string, not user input
  return ERROR_STATUS_MAP[code] ?? 400;
}

/**
 * Return an error JSON response from a ServiceError.
 * Usage in routes: `return serviceError(c, result.error)`
 */
export function serviceError(c: Context, error: ServiceError): Response {
  const status = getErrorStatus(error.code);
  return c.json({ code: error.code, message: error.message }, status);
}

/**
 * Return a JSON response from a Result.
 * On success, wraps value as `{ ok: true, value }` (or custom wrapper).
 * On failure, maps error code to HTTP status.
 */
/**
 * Escape SQL LIKE pattern special characters (%, _, \) so they match literally.
 * Use with `ESCAPE '\\'` in the LIKE clause.
 */
export function escapeLikePattern(pattern: string): string {
  return pattern.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function serviceResponse<T>(
  c: Context,
  result: Result<T>,
  successStatus: 200 | 201 = 200,
): Response {
  if (!result.ok) {
    return serviceError(c, result.error);
  }
  return c.json({ ok: true, value: result.value }, successStatus);
}
