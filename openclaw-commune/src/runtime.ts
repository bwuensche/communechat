/**
 * Singleton runtime for HTTP and WebSocket state.
 */
import type { PluginAPI, Peer } from "./types/plugin-sdk.js";
import { getAccountConfig } from "./config.js";

export interface CommuneRuntime {
  api: PluginAPI;
  http: {
    fetch(
      accountId: string,
      path: string,
      init?: RequestInit,
    ): Promise<Response>;
    upload(
      accountId: string,
      path: string,
      formData: FormData,
    ): Promise<Response>;
  };
  ws: Map<string, WebSocket>;
  cache: {
    selfInfo: Map<string, Peer>;
    servers: Map<string, unknown>;
  };
}

let singleton: CommuneRuntime | null = null;

/**
 * Build the full URL for an API call: baseUrl + /api/v1/ + path
 */
function buildUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  const cleanPath = path.replace(/^\/+/, "");
  return `${base}/api/v1/${cleanPath}`;
}

function createRuntime(api: PluginAPI): CommuneRuntime {
  const runtime: CommuneRuntime = {
    api,
    http: {
      async fetch(
        accountId: string,
        path: string,
        init?: RequestInit,
      ): Promise<Response> {
        const account = getAccountConfig(api, accountId);
        const url = buildUrl(account.baseUrl, path);

        const headers = new Headers(init?.headers);
        headers.set("Authorization", `Bearer ${account.token}`);
        if (!headers.has("Content-Type")) {
          headers.set("Content-Type", "application/json");
        }

        return globalThis.fetch(url, {
          ...init,
          headers,
        });
      },

      async upload(
        accountId: string,
        path: string,
        formData: FormData,
      ): Promise<Response> {
        const account = getAccountConfig(api, accountId);
        const url = buildUrl(account.baseUrl, path);

        // Do NOT set Content-Type — let the runtime set the multipart boundary
        return globalThis.fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${account.token}`,
          },
          body: formData,
        });
      },
    },
    ws: new Map(),
    cache: {
      selfInfo: new Map(),
      servers: new Map(),
    },
  };

  return runtime;
}

/**
 * Get or create the singleton CommuneRuntime.
 */
export function getCommuneRuntime(api: PluginAPI): CommuneRuntime {
  if (!singleton) {
    singleton = createRuntime(api);
  }
  return singleton;
}

/**
 * Reset the singleton (for testing).
 */
export function _resetRuntime(): void {
  singleton = null;
}
