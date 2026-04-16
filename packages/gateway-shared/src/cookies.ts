// Cookie utilities for secure token storage
// Uses httpOnly, secure, sameSite cookies to prevent XSS attacks

import type { Context } from "hono";
import { randomBytes } from "crypto";

const isProduction = process.env.NODE_ENV === "production";

// Cookie names — use security prefixes in production (OWASP, RFC 6265bis)
// __Host- requires Secure + Path=/ + no Domain (access token qualifies)
// __Secure- requires Secure only (refresh + CSRF have restricted paths or are non-httpOnly)
export const ACCESS_TOKEN_COOKIE = isProduction
  ? "__Host-access_token"
  : "access_token";
export const REFRESH_TOKEN_COOKIE = isProduction
  ? "__Secure-refresh_token"
  : "refresh_token";
export const CSRF_TOKEN_COOKIE = isProduction
  ? "__Secure-csrf_token"
  : "csrf_token";

// CSRF header name (client must send this)
export const CSRF_HEADER = "X-CSRF-Token";

interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "strict" | "lax" | "none";
  path: string;
  maxAge?: number;
}

// Access token cookie: short-lived, httpOnly
const accessTokenCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "strict" : "lax",
  path: "/",
  maxAge: 15 * 60, // 15 minutes
};

// Refresh token cookie: long-lived, httpOnly
const refreshTokenCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "strict" : "lax",
  path: "/api/v1/auth", // Only sent to auth endpoints
  maxAge: 7 * 24 * 60 * 60, // 7 days
};

// CSRF token cookie: NOT httpOnly (client needs to read it)
// Secure and SameSite protect against CSRF; the token-in-header pattern protects too.
//
// TTL note (review CQ-024): the 24-hour maxAge is intentionally shorter than
// the 7-day refresh cookie. `/api/v1/auth/refresh` re-issues the CSRF cookie
// on every rotation (see routes.ts::/refresh), so within an active session
// the CSRF token stays fresh. A returning user whose refresh cookie is still
// valid but CSRF cookie has expired will see a 403 on the first mutating
// request — clients MUST treat a `CSRF_COOKIE_MISSING` / 403 as a signal to
// hit /refresh and retry, not as a hard auth failure.
const csrfTokenCookieOptions: CookieOptions = {
  httpOnly: false, // Must be readable by JavaScript
  secure: isProduction,
  sameSite: isProduction ? "strict" : "lax",
  path: "/",
  maxAge: 24 * 60 * 60, // 24 hours; re-issued on /auth/refresh
};

// Set auth cookies on response
export function setAuthCookies(
  c: Context,
  accessToken: string,
  refreshToken: string,
): void {
  // Set access token cookie
  c.header(
    "Set-Cookie",
    serializeCookie(ACCESS_TOKEN_COOKIE, accessToken, accessTokenCookieOptions),
    { append: true },
  );

  // Set refresh token cookie
  c.header(
    "Set-Cookie",
    serializeCookie(
      REFRESH_TOKEN_COOKIE,
      refreshToken,
      refreshTokenCookieOptions,
    ),
    { append: true },
  );
}

// Clear auth cookies on logout (includes CSRF token)
export function clearAuthCookies(c: Context): void {
  // Clear access token cookie
  c.header(
    "Set-Cookie",
    serializeCookie(ACCESS_TOKEN_COOKIE, "", {
      ...accessTokenCookieOptions,
      maxAge: 0, // Expire immediately
    }),
    { append: true },
  );

  // Clear refresh token cookie
  c.header(
    "Set-Cookie",
    serializeCookie(REFRESH_TOKEN_COOKIE, "", {
      ...refreshTokenCookieOptions,
      maxAge: 0, // Expire immediately
    }),
    { append: true },
  );

  // Clear CSRF token cookie
  c.header(
    "Set-Cookie",
    serializeCookie(CSRF_TOKEN_COOKIE, "", {
      ...csrfTokenCookieOptions,
      maxAge: 0, // Expire immediately
    }),
    { append: true },
  );
}

// Get cookie value from request
export function getCookie(c: Context, name: string): string | undefined {
  const cookieHeader = c.req.header("cookie");
  if (!cookieHeader) return undefined;

  const cookies = parseCookies(cookieHeader);
  // eslint-disable-next-line security/detect-object-injection -- fresh Record returned by parseCookies; name is a caller-supplied cookie name string, no prototype pollution risk
  return cookies[name];
}

// Parse cookie header into key-value pairs
function parseCookies(cookieHeader: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  const pairs = cookieHeader.split(";");

  for (const pair of pairs) {
    const [name, ...rest] = pair.split("=");
    const trimmedName = name?.trim();
    const value = rest.join("=").trim();

    if (trimmedName && value) {
      // eslint-disable-next-line security/detect-object-injection -- writing to a locally constructed fresh object; trimmedName is a parsed cookie key
      cookies[trimmedName] = decodeURIComponent(value);
    }
  }

  return cookies;
}

// Serialize cookie for Set-Cookie header
function serializeCookie(
  name: string,
  value: string,
  options: CookieOptions,
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];

  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${options.maxAge}`);
  }

  if (options.path) {
    parts.push(`Path=${options.path}`);
  }

  if (options.httpOnly) {
    parts.push("HttpOnly");
  }

  if (options.secure) {
    parts.push("Secure");
  }

  if (options.sameSite) {
    parts.push(
      `SameSite=${options.sameSite.charAt(0).toUpperCase() + options.sameSite.slice(1)}`,
    );
  }

  return parts.join("; ");
}

// Generate a cryptographically secure CSRF token
export function generateCsrfToken(): string {
  return randomBytes(32).toString("hex");
}

// Set CSRF token cookie
export function setCsrfCookie(c: Context, token: string): void {
  c.header(
    "Set-Cookie",
    serializeCookie(CSRF_TOKEN_COOKIE, token, csrfTokenCookieOptions),
    { append: true },
  );
}

// Clear CSRF token cookie
export function clearCsrfCookie(c: Context): void {
  c.header(
    "Set-Cookie",
    serializeCookie(CSRF_TOKEN_COOKIE, "", {
      ...csrfTokenCookieOptions,
      maxAge: 0,
    }),
    { append: true },
  );
}
