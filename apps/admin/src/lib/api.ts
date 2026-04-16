/**
 * API utilities for authenticated requests
 *
 * All API calls use httpOnly cookies for authentication.
 * The browser automatically sends cookies with requests via credentials: 'include'.
 * State-changing requests (POST, PUT, PATCH, DELETE) include a CSRF token
 * read from the csrf_token cookie and sent in the X-CSRF-Token header.
 */

// Cookie name matches backend prefix logic (production uses __Secure- prefix)
const isSecure =
  typeof window !== "undefined" && window.location.protocol === "https:";
const CSRF_COOKIE_NAME = isSecure ? "__Secure-csrf_token" : "csrf_token";
export const CSRF_HEADER_NAME = "X-CSRF-Token";

// ============================================================================
// Rate Limit Handling
// ============================================================================

export class RateLimitError extends Error {
  resetIn?: number;

  constructor(message: string, resetIn?: number) {
    super(message);
    this.name = "RateLimitError";
    this.resetIn = resetIn;
  }
}

let lastRateLimitToastAt = 0;
const RATE_LIMIT_TOAST_COOLDOWN_MS = 3000;

/**
 * Check if a response is a 429 rate limit. If so, show a deduplicated toast
 * and throw a RateLimitError. No-op for non-429 responses.
 */
export async function handleIfRateLimited(response: Response): Promise<void> {
  if (response.status !== 429) return;

  let message = "Too many requests. Please try again later.";
  let resetIn: number | undefined;

  try {
    const body = await response.json();
    if (body.message) message = body.message;
    if (typeof body.resetIn === "number") resetIn = body.resetIn;
  } catch {
    const retryAfter = response.headers.get("Retry-After");
    if (retryAfter) {
      const parsed = parseInt(retryAfter, 10);
      if (!isNaN(parsed)) resetIn = parsed;
    }
  }

  let toastMessage = message;
  if (resetIn !== undefined) {
    if (!/[.!?]$/.test(toastMessage)) toastMessage += ".";
    const minutes = Math.ceil(resetIn / 60);
    toastMessage +=
      minutes > 1
        ? ` Try again in ${minutes} minutes.`
        : " Try again in about a minute.";
  }

  const now = Date.now();
  if (now - lastRateLimitToastAt > RATE_LIMIT_TOAST_COOLDOWN_MS) {
    lastRateLimitToastAt = now;
    console.warn("[Admin] Rate limited:", toastMessage);
  }

  throw new RateLimitError(message, resetIn);
}

/**
 * Get CSRF token from cookie
 */
export function getCsrfToken(): string | null {
  const cookies = document.cookie.split(";");
  for (const cookie of cookies) {
    const [name, value] = cookie.trim().split("=");
    if (name === CSRF_COOKIE_NAME && value) {
      return decodeURIComponent(value);
    }
  }
  return null;
}

/**
 * Check if CSRF token is available
 */
export function hasCsrfToken(): boolean {
  return getCsrfToken() !== null;
}
