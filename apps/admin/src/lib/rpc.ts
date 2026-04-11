/**
 * Hono RPC client for the admin-gateway.
 */
import { hc } from "hono/client";
import { getCsrfToken, CSRF_HEADER_NAME } from "./api";
import type { AdminAppType } from "@commune/admin-gateway";

const customFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> => {
  const headers = new Headers(init?.headers);
  const method = (init?.method || "GET").toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      headers.set(CSRF_HEADER_NAME, csrfToken);
    }
  }
  return fetch(input, { ...init, headers, credentials: "include" });
};

export const api = hc<AdminAppType>("/", { fetch: customFetch });
