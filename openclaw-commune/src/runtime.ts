/**
 * Singleton runtime for HTTP and WebSocket state.
 */
import type { PluginAPI, ChannelDirectoryEntry } from "./types/plugin-sdk.js";
import { getAccountConfig } from "./config.js";
import {
  resolveForwardAuthConfig,
  createForwardAuthProvider,
  type ForwardAuthProvider,
} from "./forward-auth/index.js";

// ─── Security helpers ────────────────────────────────────────────────

/** RFC-1918 and special-purpose address ranges that must never be fetched. */
const BLOCKED_CIDRS: Array<{ pattern: RegExp; description: string }> = [
  { pattern: /^127\./, description: "loopback" },
  { pattern: /^10\./, description: "RFC-1918" },
  { pattern: /^172\.(1[6-9]|2\d|3[01])\./, description: "RFC-1918" },
  { pattern: /^192\.168\./, description: "RFC-1918" },
  { pattern: /^169\.254\./, description: "link-local" },
  { pattern: /^0\./, description: "unspecified" },
];

/**
 * Validate that a URL is safe to fetch:
 * - Only http: and https: schemes
 * - No RFC-1918, loopback, or link-local addresses
 * - No IPv6 loopback or mapped addresses
 *
 * Throws if the URL is unsafe.
 */
export function validateUrl(raw: string): void {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `URL scheme "${parsed.protocol}" is not allowed — only http and https are permitted`,
    );
  }

  const hostname = parsed.hostname.toLowerCase();

  // Block IPv6 loopback and mapped addresses
  if (
    hostname === "[::1]" ||
    hostname.startsWith("[::ffff:") ||
    hostname === "localhost"
  ) {
    throw new Error(`URL hostname "${hostname}" resolves to a blocked address`);
  }

  // Block RFC-1918, loopback, and link-local IPv4
  for (const { pattern, description } of BLOCKED_CIDRS) {
    if (pattern.test(hostname)) {
      throw new Error(
        `URL hostname "${hostname}" is in a blocked range (${description})`,
      );
    }
  }
}

/**
 * Build a safe Error for HTTP failures.
 * Strips any Bearer tokens from the response body before including it.
 * Body is truncated to 200 characters.
 */
export function httpError(
  operation: string,
  status: number,
  body: string,
): Error {
  const safeBody = body
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/client_secret=[^&\s"']*/gi, "client_secret=[REDACTED]");
  const truncated =
    safeBody.length > 200 ? safeBody.slice(0, 200) + "..." : safeBody;
  return new Error(`${operation}: HTTP ${status} — ${truncated}`);
}

const FETCH_TIMEOUT_MS = 30_000;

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
    selfInfo: Map<string, ChannelDirectoryEntry>;
    servers: Map<string, unknown>;
  };
  /** Forward-auth provider, if configured. Null when not enabled. */
  forwardAuth: ForwardAuthProvider | null;
}

let singleton: CommuneRuntime | null = null;

/**
 * Build the full URL for an API call: baseUrl + /api/v1/ + path.
 * Validates the baseUrl to prevent SSRF.
 */
export function buildUrl(baseUrl: string, path: string): string {
  validateUrl(baseUrl);
  const base = baseUrl.replace(/\/+$/, "");
  const cleanPath = path.replace(/^\/+/, "");
  return `${base}/api/v1/${cleanPath}`;
}

function createRuntime(api: PluginAPI): CommuneRuntime {
  // Initialize forward-auth provider if configured
  let forwardAuth: ForwardAuthProvider | null = null;
  const faConfig = resolveForwardAuthConfig(api.config);
  if (faConfig) {
    forwardAuth = createForwardAuthProvider(faConfig);
    api.logger.info("Forward-auth enabled", { provider: faConfig.provider });
  }

  /**
   * Merge forward-auth headers into an existing Headers object.
   * Providers return headers with final names (e.g., X-Authentik-Authorization).
   */
  async function injectForwardAuthHeaders(headers: Headers): Promise<void> {
    if (!forwardAuth) return;
    const faHeaders = await forwardAuth.getHeaders();
    for (const [key, value] of Object.entries(faHeaders)) {
      headers.set(key, value);
    }
  }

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

        await injectForwardAuthHeaders(headers);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        try {
          return await globalThis.fetch(url, {
            ...init,
            signal: controller.signal,
            headers,
          });
        } finally {
          clearTimeout(timeout);
        }
      },

      async upload(
        accountId: string,
        path: string,
        formData: FormData,
      ): Promise<Response> {
        const account = getAccountConfig(api, accountId);
        const url = buildUrl(account.baseUrl, path);

        // Do NOT set Content-Type — let the runtime set the multipart boundary
        const headers = new Headers({
          Authorization: `Bearer ${account.token}`,
        });

        await injectForwardAuthHeaders(headers);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        try {
          return await globalThis.fetch(url, {
            method: "POST",
            signal: controller.signal,
            headers,
            body: formData,
          });
        } finally {
          clearTimeout(timeout);
        }
      },
    },
    ws: new Map(),
    cache: {
      selfInfo: new Map(),
      servers: new Map(),
    },
    forwardAuth,
  };

  return runtime;
}

/**
 * Store the plugin API reference and create the runtime singleton.
 * Called once from index.ts during plugin registration.
 */
export function setRuntime(api: PluginAPI): void {
  singleton = createRuntime(api);
}

/**
 * Get the singleton CommuneRuntime.
 * Throws if setRuntime() has not been called.
 */
export function getCommuneRuntime(): CommuneRuntime {
  if (!singleton) {
    throw new Error(
      "Commune runtime not initialized — call setRuntime() first",
    );
  }
  return singleton;
}

/**
 * Get the first available account ID from the runtime's WS connections or cache.
 * Throws if no accounts are connected.
 */
export function getDefaultAccountId(runtime: CommuneRuntime): string {
  // Try the first connected WS
  const firstWs = runtime.ws.keys().next();
  if (!firstWs.done) return firstWs.value;

  // Try the first cached self
  const firstSelf = runtime.cache.selfInfo.keys().next();
  if (!firstSelf.done) return firstSelf.value;

  throw new Error("No Commune account connected");
}

/**
 * Reset the singleton (for testing).
 */
export function _resetRuntime(): void {
  singleton = null;
}
