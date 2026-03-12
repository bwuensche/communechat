/**
 * Typed RPC client for the Commune API
 *
 * Uses hono/client to provide end-to-end type safety between the gateway
 * and frontend. Any route change on the backend that breaks the frontend's
 * expected request/response shapes will cause a TypeScript compilation error.
 *
 * Wraps the standard fetch with:
 * - Cookie-based authentication (credentials: "include")
 * - CSRF token injection for state-changing requests
 * - Rate-limit interception (429 → RateLimitError with toast)
 */

import { hc } from "hono/client";
import type { AppType } from "@commune/gateway";
import { getCsrfToken, CSRF_HEADER_NAME, handleIfRateLimited } from "./api";

const customFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> => {
  const headers = new Headers(init?.headers);
  const method = (init?.method || "GET").toUpperCase();

  // Add CSRF token for state-changing methods
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      headers.set(CSRF_HEADER_NAME, csrfToken);
    }
  }

  const response = await fetch(input, {
    ...init,
    headers,
    credentials: "include",
  });

  // Intercept rate limits (throws RateLimitError on 429)
  await handleIfRateLimited(response);

  return response;
};

export const api = hc<AppType>("/", { fetch: customFetch });
