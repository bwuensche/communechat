/**
 * API utilities for authenticated requests
 *
 * All API calls use httpOnly cookies for authentication.
 * The browser automatically sends cookies with requests via credentials: 'include'.
 * This approach is more secure than localStorage as tokens are not accessible via JavaScript.
 *
 * State-changing requests (POST, PUT, PATCH, DELETE) include a CSRF token
 * read from the csrf_token cookie and sent in the X-CSRF-Token header.
 */

const API_BASE = "/api/v1";
const CSRF_COOKIE_NAME = "csrf_token";
export const CSRF_HEADER_NAME = "X-CSRF-Token";

// credentials is always 'include' for cookie auth
type FetchOptions = Omit<RequestInit, "credentials">;

/**
 * Get CSRF token from cookie
 * The server sets this cookie on login/refresh (non-httpOnly so JS can read it)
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

/**
 * Attempt to refresh CSRF token by calling the @me endpoint
 * The server will issue a fresh CSRF cookie if one is missing
 */
export async function refreshCsrfToken(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/users/@me`, {
      credentials: "include",
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Ensure CSRF token is available, attempting to refresh if not
 * Returns the token or null if refresh failed
 */
export async function ensureCsrfToken(): Promise<string | null> {
  let token = getCsrfToken();
  if (token) return token;

  // Try to refresh by calling @me endpoint (server will issue fresh CSRF)
  const refreshed = await refreshCsrfToken();
  if (refreshed) {
    token = getCsrfToken();
  }

  return token;
}

/**
 * Get headers with CSRF token for state-changing requests
 */
function getHeadersWithCsrf(existingHeaders?: HeadersInit): HeadersInit {
  const csrfToken = getCsrfToken();
  const headers: Record<string, string> = {};

  // Copy existing headers
  if (existingHeaders) {
    if (existingHeaders instanceof Headers) {
      existingHeaders.forEach((value, key) => {
        headers[key] = value;
      });
    } else if (Array.isArray(existingHeaders)) {
      for (const [key, value] of existingHeaders) {
        headers[key] = value;
      }
    } else {
      Object.assign(headers, existingHeaders);
    }
  }

  // Add CSRF token if available
  if (csrfToken) {
    headers[CSRF_HEADER_NAME] = csrfToken;
  } else {
    console.warn(
      "[API] CSRF token unavailable - state-changing request may fail. " +
        "Try refreshing the page or logging in again.",
    );
  }

  return headers;
}

/**
 * Make an authenticated API request
 * Automatically includes credentials for cookie-based auth
 */
export async function apiFetch(
  endpoint: string,
  options: FetchOptions = {},
): Promise<Response> {
  const url = endpoint.startsWith("http") ? endpoint : `${API_BASE}${endpoint}`;

  return fetch(url, {
    ...options,
    credentials: "include", // Always send cookies for authentication
  });
}

/**
 * Make an authenticated GET request
 */
export async function apiGet(
  endpoint: string,
  options: FetchOptions = {},
): Promise<Response> {
  return apiFetch(endpoint, {
    ...options,
    method: "GET",
  });
}

/**
 * Make an authenticated POST request with JSON body
 * Includes CSRF token for protection against cross-site request forgery
 */
export async function apiPost<T = unknown>(
  endpoint: string,
  body?: T,
  options: FetchOptions = {},
): Promise<Response> {
  return apiFetch(endpoint, {
    ...options,
    method: "POST",
    headers: getHeadersWithCsrf({
      "Content-Type": "application/json",
      ...options.headers,
    }),
    body: body ? JSON.stringify(body) : undefined,
  });
}

/**
 * Make an authenticated PUT request with JSON body
 */
export async function apiPut<T = unknown>(
  endpoint: string,
  body?: T,
  options: FetchOptions = {},
): Promise<Response> {
  return apiFetch(endpoint, {
    ...options,
    method: "PUT",
    headers: getHeadersWithCsrf({
      "Content-Type": "application/json",
      ...options.headers,
    }),
    body: body ? JSON.stringify(body) : undefined,
  });
}

/**
 * Make an authenticated PATCH request with JSON body
 */
export async function apiPatch<T = unknown>(
  endpoint: string,
  body?: T,
  options: FetchOptions = {},
): Promise<Response> {
  return apiFetch(endpoint, {
    ...options,
    method: "PATCH",
    headers: getHeadersWithCsrf({
      "Content-Type": "application/json",
      ...options.headers,
    }),
    body: body ? JSON.stringify(body) : undefined,
  });
}

/**
 * Make an authenticated DELETE request
 */
export async function apiDelete(
  endpoint: string,
  options: FetchOptions = {},
): Promise<Response> {
  return apiFetch(endpoint, {
    ...options,
    method: "DELETE",
    headers: getHeadersWithCsrf(options.headers),
  });
}

/**
 * Get current user from auth store
 * Use this instead of localStorage.getItem('user')
 */
export function getCurrentUser() {
  // Import dynamically to avoid circular dependencies
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useAuthStore } = require("../stores/auth");
  return useAuthStore.getState().user;
}

/**
 * Get current user ID
 * Returns undefined if not authenticated
 */
export function getCurrentUserId(): string | undefined {
  const user = getCurrentUser();
  return user?.id;
}
