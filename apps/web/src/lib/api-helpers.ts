// Composable utilities to eliminate async boilerplate in Zustand stores.
//
// apiCall   – extract typed data from a Hono RPC response, throw on failure.
// withLoading – wrap an async action with loading/error state management.
// formDataFetch – CSRF-aware FormData upload for file endpoints.

import { getCsrfToken, CSRF_HEADER_NAME, handleIfRateLimited } from "./api";

/**
 * Extract typed JSON from a Hono RPC response. Throws a standardised Error
 * on non-OK responses, parsing the body for a `message` field when available.
 */
export async function apiCall<T>(
  responsePromise: Promise<Response>,
  fallbackMessage: string,
): Promise<T> {
  const response = await responsePromise;
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message =
      body && typeof body === "object" && "message" in body && body.message
        ? String(body.message)
        : fallbackMessage;
    throw new Error(message);
  }
  return (await response.json()) as T;
}

/**
 * Wrap an async action with loading/error state management.
 *
 * Supports custom key names for stores that use non-standard loading/error
 * keys (e.g. `statsLoading`, `usersError`).
 */
export async function withLoading<T>(
  set: (partial: Record<string, unknown>) => void,
  action: () => Promise<T>,
  options?: { loadingKey?: string; errorKey?: string; rethrow?: boolean },
): Promise<T | undefined> {
  const loadingKey = options?.loadingKey ?? "loading";
  const errorKey = options?.errorKey ?? "error";
  set({ [loadingKey]: true, [errorKey]: null });
  try {
    const result = await action();
    set({ [loadingKey]: false });
    return result;
  } catch (error) {
    set({
      [errorKey]: error instanceof Error ? error.message : String(error),
      [loadingKey]: false,
    });
    if (options?.rethrow) throw error;
    return undefined;
  }
}

/**
 * CSRF-aware FormData upload for endpoints that can't use the Hono RPC client
 * (file uploads, avatar uploads, etc.).
 */
export async function formDataFetch<T>(
  url: string,
  method: string,
  formData: FormData,
  fallbackMessage: string,
): Promise<T> {
  const csrfToken = getCsrfToken();
  const response = await fetch(url, {
    method,
    credentials: "include",
    headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
    body: formData,
  });

  await handleIfRateLimited(response);

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message =
      body && typeof body === "object" && "message" in body && body.message
        ? String(body.message)
        : fallbackMessage;
    throw new Error(message);
  }
  return (await response.json()) as T;
}
