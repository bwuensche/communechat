// Cookie utilities for secure token storage
// Uses httpOnly, secure, sameSite cookies to prevent XSS attacks

import type { Context } from 'hono';

// Cookie names
export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

// Cookie options
const isProduction = process.env.NODE_ENV === 'production';

interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'strict' | 'lax' | 'none';
  path: string;
  maxAge?: number;
}

// Access token cookie: short-lived, httpOnly
const accessTokenCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? 'strict' : 'lax',
  path: '/',
  maxAge: 15 * 60, // 15 minutes
};

// Refresh token cookie: long-lived, httpOnly
const refreshTokenCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? 'strict' : 'lax',
  path: '/api/v1/auth', // Only sent to auth endpoints
  maxAge: 7 * 24 * 60 * 60, // 7 days
};

// Set auth cookies on response
export function setAuthCookies(
  c: Context,
  accessToken: string,
  refreshToken: string
): void {
  // Set access token cookie
  c.header(
    'Set-Cookie',
    serializeCookie(ACCESS_TOKEN_COOKIE, accessToken, accessTokenCookieOptions),
    { append: true }
  );

  // Set refresh token cookie
  c.header(
    'Set-Cookie',
    serializeCookie(REFRESH_TOKEN_COOKIE, refreshToken, refreshTokenCookieOptions),
    { append: true }
  );
}

// Clear auth cookies on logout
export function clearAuthCookies(c: Context): void {
  // Clear access token cookie
  c.header(
    'Set-Cookie',
    serializeCookie(ACCESS_TOKEN_COOKIE, '', {
      ...accessTokenCookieOptions,
      maxAge: 0, // Expire immediately
    }),
    { append: true }
  );

  // Clear refresh token cookie
  c.header(
    'Set-Cookie',
    serializeCookie(REFRESH_TOKEN_COOKIE, '', {
      ...refreshTokenCookieOptions,
      maxAge: 0, // Expire immediately
    }),
    { append: true }
  );
}

// Get cookie value from request
export function getCookie(c: Context, name: string): string | undefined {
  const cookieHeader = c.req.header('cookie');
  if (!cookieHeader) return undefined;

  const cookies = parseCookies(cookieHeader);
  return cookies[name];
}

// Parse cookie header into key-value pairs
function parseCookies(cookieHeader: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  const pairs = cookieHeader.split(';');

  for (const pair of pairs) {
    const [name, ...rest] = pair.split('=');
    const trimmedName = name?.trim();
    const value = rest.join('=').trim();

    if (trimmedName && value) {
      cookies[trimmedName] = decodeURIComponent(value);
    }
  }

  return cookies;
}

// Serialize cookie for Set-Cookie header
function serializeCookie(
  name: string,
  value: string,
  options: CookieOptions
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];

  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${options.maxAge}`);
  }

  if (options.path) {
    parts.push(`Path=${options.path}`);
  }

  if (options.httpOnly) {
    parts.push('HttpOnly');
  }

  if (options.secure) {
    parts.push('Secure');
  }

  if (options.sameSite) {
    parts.push(`SameSite=${options.sameSite.charAt(0).toUpperCase() + options.sameSite.slice(1)}`);
  }

  return parts.join('; ');
}
