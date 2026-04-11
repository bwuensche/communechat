/**
 * Hono RPC client for the admin-gateway.
 *
 * The AdminAppType is imported from the admin-gateway package once it is built.
 * Until that package exists, we use a placeholder type so the app compiles.
 */
import { hc } from "hono/client";
import { getCsrfToken, CSRF_HEADER_NAME } from "./api";

// Import AdminAppType from admin-gateway once available.
// For now we use a loose type so the file compiles without the package.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminAppType = any;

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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const api = hc<AdminAppType>("/", { fetch: customFetch }) as any;
