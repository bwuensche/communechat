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

// ─── Redirect-safe fetch ────────────────────────────────────────────

/**
 * Maximum number of `Location` redirects we follow before giving up.
 * Real-world media CDN chains almost always resolve in ≤ 2 hops; more than
 * that usually indicates a loop or a badly-configured origin.
 */
const MAX_REDIRECT_HOPS = 3;

/**
 * Thrown when a `safeFetch` redirect chain exceeds MAX_REDIRECT_HOPS.
 */
export class TooManyRedirectsError extends Error {
  readonly name = "TooManyRedirectsError";
  constructor(url: string, hops: number) {
    super(`Too many redirects following ${url} (stopped at ${hops} hops)`);
  }
}

/**
 * Thrown when a redirect `Location` header resolves to a URL that fails
 * `validateUrl` (loopback, RFC-1918, link-local, non-http(s) scheme, etc.).
 */
export class BlockedRedirectError extends Error {
  readonly name = "BlockedRedirectError";
  constructor(from: string, to: string, reason: string) {
    super(`Redirect from ${from} to ${to} blocked: ${reason}`);
  }
}

/**
 * Fetch a caller-supplied URL, but instead of letting the runtime follow
 * redirects blindly, fetch with `redirect: "manual"` and re-run `validateUrl`
 * on every `Location` header up to MAX_REDIRECT_HOPS. This closes the
 * SSRF-via-redirect gap: `validateUrl` checks the initial URL, but a public
 * URL that 302s to `http://127.0.0.1/` would otherwise slip through.
 *
 * The caller MUST have already validated the initial `url` via `validateUrl`.
 * This helper re-validates it as a defense-in-depth anyway.
 */
export async function safeFetch(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  validateUrl(url); // defense in depth — caller should also have validated

  let currentUrl = url;
  let hops = 0;

  // Strip any caller-supplied `redirect` — we always want manual here.
  const baseInit: RequestInit = { ...init, redirect: "manual" as const };

  while (true) {
    const response = await globalThis.fetch(currentUrl, baseInit);

    // 3xx with a Location header → walk the redirect manually.
    // Bun / Node / browsers return status codes as-is under `redirect: "manual"`.
    const isRedirect =
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.has("location");

    if (!isRedirect) {
      return response;
    }

    hops += 1;
    if (hops > MAX_REDIRECT_HOPS) {
      throw new TooManyRedirectsError(url, hops - 1);
    }

    const rawLocation = response.headers.get("location")!;
    let nextUrl: string;
    try {
      nextUrl = new URL(rawLocation, currentUrl).toString();
    } catch {
      throw new BlockedRedirectError(
        currentUrl,
        rawLocation,
        "malformed Location header",
      );
    }

    // Re-run validateUrl on the resolved target. If it throws, wrap the
    // reason so callers get one consistent error class to catch.
    try {
      validateUrl(nextUrl);
    } catch (err) {
      throw new BlockedRedirectError(
        currentUrl,
        nextUrl,
        err instanceof Error ? err.message : String(err),
      );
    }

    currentUrl = nextUrl;
    // Loop to fetch the new URL.
  }
}

/**
 * Parse an RFC 7231 §7.1.3 `Retry-After` header value into milliseconds.
 * The header is either a non-negative integer (delta seconds) or an
 * HTTP-date. Returns `null` if the value is absent, malformed, or non-positive.
 *
 * `nowMs` is injected for testability; defaults to `Date.now()`.
 */
export function parseRetryAfter(
  raw: string | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (trimmed.length === 0) return null;

  // Integer form — delta seconds.
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (!Number.isFinite(secs) || secs < 0) return null;
    return Math.floor(secs * 1000);
  }

  // HTTP-date form — Date.parse handles RFC 1123/850/asctime on modern runtimes.
  const ts = Date.parse(trimmed);
  if (!Number.isFinite(ts)) return null;
  const delta = ts - nowMs;
  if (delta <= 0) return null;
  return delta;
}

/**
 * Error class for HTTP failures. Exposes the numeric `status` so callers —
 * notably the outbound retry logic — can classify errors as retryable
 * (5xx, 429) vs non-retryable (4xx). Strips Bearer tokens and client_secret
 * values from the response body before building the message. Body is
 * truncated to 200 characters.
 *
 * For 429 / 503, `retryAfterMs` is populated from the response's
 * `Retry-After` header if present and parseable. `sendWithRetry` uses this
 * as a FLOOR on the next wait duration (see `send-retry.ts`).
 */
export class HttpStatusError extends Error {
  override readonly name = "HttpStatusError";
  readonly status: number;
  /**
   * Milliseconds until the caller may retry, parsed from `Retry-After`.
   * `undefined` when the header was absent or unparseable.
   */
  readonly retryAfterMs?: number;

  constructor(
    operation: string,
    status: number,
    body: string,
    retryAfterMs?: number,
  ) {
    const safeBody = body
      .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
      .replace(/client_secret=[^&\s"']*/gi, "client_secret=[REDACTED]");
    const truncated =
      safeBody.length > 200 ? safeBody.slice(0, 200) + "..." : safeBody;
    super(`${operation}: HTTP ${status} — ${truncated}`);
    this.status = status;
    if (retryAfterMs != null) this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Build a safe Error for HTTP failures. Backwards-compatible factory that
 * returns an HttpStatusError. Callers treat the return value as an `Error`
 * today; code that needs retry classification can `instanceof HttpStatusError`
 * to read `.status`.
 *
 * If `response` is provided, its `Retry-After` header is parsed and attached
 * to the error so `sendWithRetry` can honor it. Callers who do not have
 * access to the Response (e.g., synthesized errors) may omit it.
 */
export function httpError(
  operation: string,
  status: number,
  body: string,
  response?: Response,
): HttpStatusError {
  let retryAfterMs: number | undefined;
  if (response && (status === 429 || status === 503)) {
    const parsed = parseRetryAfter(response.headers.get("retry-after"));
    if (parsed != null) retryAfterMs = parsed;
  }
  return new HttpStatusError(operation, status, body, retryAfterMs);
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
