// Typed API client wrapper for commune-cli.
//
// All HTTP traffic in the CLI goes through this file. Every other module
// either receives a CliClient instance (via the command context) or throws
// a CliError. Nothing else is allowed to reach for `fetch` directly.
//
// Two surfaces:
//
//   1. `client.rpc` — the `hc<AppType>()` proxy from hono/client. Use this
//      for every route that is part of the gateway's exported AppType. You
//      get compile-time breakage if a route changes signature, which is
//      exactly the safety net the plan wants.
//
//   2. `client.raw(path, init)` — escape hatch for routes that are not in
//      AppType. Today the only such route is the env-gated `/api/v1/dev/users`
//      endpoint — it is mounted imperatively in gateway/src/index.ts and
//      therefore does not contribute to AppType. If you need another raw
//      call, first ask whether the route SHOULD be in AppType.
//
// Both surfaces go through the same custom fetch, which:
//   - Prepends the configured base URL to relative paths.
//   - Injects Authorization: Bearer <token>.
//   - Attaches an X-Request-Id header (generated if the caller did not
//     provide one) so requests can be correlated with gateway logs.
//   - Enforces a request timeout via AbortController.
//   - Translates every non-2xx response into a CliError with the correct
//     exit code, pulling `code`/`message`/`hint` out of the JSON body when
//     present.
//   - Translates network failures (ECONNREFUSED, ETIMEDOUT, AbortError) into
//     E_NETWORK.

import { hc } from "hono/client";
import type { AppType } from "@commune/gateway";
import { META_VERSION_PATH, type MetaVersionResponse } from "@commune/types";
import { customAlphabet } from "nanoid";

import { DEV_BOOTSTRAP_TOKEN_HINT } from "./dev-secret";
import { CliError, cliErrorCodeFromStatus } from "./errors";
import { emitDebug, writeWarning } from "./output";
import {
  getBuildCommit,
  getBuildRouteHash,
  isStandaloneBuild,
} from "./version";

const REQUEST_TIMEOUT_MS = 15_000;
const DRIFT_HINT =
  "Install a matching commune-cli or pass --allow-version-drift / set COMMUNE_ALLOW_VERSION_DRIFT=1.";

// Must stay in sync with PROTECTED_METHODS in packages/gateway-shared/src/csrf.ts.
const CSRF_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Request id generator: matches the gateway's convention of
// `req_` + URL-safe chars. This is only used when the gateway doesn't echo
// an x-request-id back — normally we prefer whatever the gateway sent.
const nanoid = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 14);
function generateRequestId(): string {
  return `req_${nanoid()}`;
}

export interface ClientOptions {
  /** Base URL of the gateway, e.g. "http://localhost:3000". */
  apiUrl: string;
  /** Bearer token — API token (cmc_*) or JWT. Optional for public routes. */
  token?: string;
  /** DEV_BOOTSTRAP_TOKEN — used ONLY by the raw `/api/v1/dev/users` call. */
  devBootstrapToken?: string;
  /** CSRF token from login — injected as Cookie + X-CSRF-Token on state-changing requests. */
  csrfToken?: string;
  /** Optional custom fetch (dependency injection for tests). */
  fetch?: typeof fetch;
  /** Override the per-request timeout. Mostly for tests. */
  timeoutMs?: number;
  /** Emit HTTP request/response diagnostics to stderr. */
  debug?: boolean;
  /** Like debug but includes full request/response bodies. Implies debug. */
  trace?: boolean;
  /**
   * Skip the route-hash handshake with the gateway. Only meaningful for
   * standalone binaries (dev builds never run the check). When set, the
   * binary does not fetch /meta/version at all — version mismatches are
   * silently accepted. Honored via --allow-version-drift flag and the
   * COMMUNE_ALLOW_VERSION_DRIFT env var.
   */
  allowVersionDrift?: boolean;
  /**
   * Disable the handshake for this client regardless of build mode. Used
   * by `ctx.adminClient`, which talks to a different gateway (port 3005)
   * whose routes are not captured by the embedded BUILD_ROUTE_HASH.
   */
  skipVersionCheck?: boolean;
}

export interface RawRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit;
  /**
   * If true, use devBootstrapToken instead of the normal bearer token.
   * Routes that accept DEV_BOOTSTRAP_TOKEN should set this.
   */
  useDevBootstrapToken?: boolean;
  /** Skip the timeout (rare; mainly for long-lived streams). */
  noTimeout?: boolean;
}

export interface RawResponse<T = unknown> {
  status: number;
  ok: boolean;
  data: T;
  requestId: string;
}

/**
 * The envelope pure command-handler functions return to their commander
 * wrappers: the parsed payload plus the request id, for logging
 * correlation. Used by the `./commands/*` pure helpers that file.ts
 * pioneered and message/status/channel/user now follow.
 */
export interface WithRequestId<T> {
  data: T;
  requestId: string;
}

/**
 * The CliClient is the one-and-only HTTP surface for the rest of the CLI.
 * It wraps hc<AppType>() and exposes a `raw()` escape hatch.
 */
export class CliClient {
  readonly apiUrl: string;
  readonly rpc: ReturnType<typeof hc<AppType>>;
  private readonly token?: string;
  private readonly devBootstrapToken?: string;
  private readonly csrfToken?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly debug: boolean;
  private readonly trace: boolean;
  private readonly allowVersionDrift: boolean;
  private readonly skipVersionCheck: boolean;
  /**
   * Lazy cached handshake. `null` = not yet checked. Once set to a promise,
   * subsequent requests await the same result. Only populated when the
   * binary is a standalone build and the check is enabled.
   */
  private versionCheckPromise: Promise<void> | null = null;
  /**
   * Process-global flag so the `--allow-version-drift` bypass advisory
   * emits to stderr exactly once, no matter how many CliClient instances
   * are constructed in the lifetime of the process.
   */
  private static driftBypassWarned = false;

  /** Test hook — resets the once-per-process bypass advisory flag. */
  static __resetDriftBypassWarnedForTests(): void {
    CliClient.driftBypassWarned = false;
  }

  /** Whether this client has an auth token configured. */
  get hasAuth(): boolean {
    return Boolean(this.token || this.devBootstrapToken);
  }

  constructor(opts: ClientOptions) {
    this.apiUrl = opts.apiUrl.replace(/\/+$/, "");
    this.token = opts.token;
    this.devBootstrapToken = opts.devBootstrapToken;
    this.csrfToken = opts.csrfToken;
    this.fetchImpl = opts.fetch ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
    this.trace = Boolean(opts.trace);
    this.debug = this.trace || Boolean(opts.debug);
    this.allowVersionDrift = Boolean(opts.allowVersionDrift);
    this.skipVersionCheck = Boolean(opts.skipVersionCheck);

    // hc() uses the base URL and our custom fetch. We bind `customFetch` so
    // the closure captures `this`.
    this.rpc = hc<AppType>(this.apiUrl, {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        this.customFetch(input, init, false),
    });
  }

  /**
   * Fire a request and return the untouched `Response` object so the caller
   * can inspect headers (Set-Cookie, ETag, etc.). This is the escape hatch
   * used by `auth login`, which needs to read the access_token cookie.
   *
   * Unlike `raw()`, this method does NOT throw on non-2xx — you get the
   * response object and can decide what to do with it. It still throws on
   * network/transport failure, with the usual E_NETWORK mapping.
   */
  async rawResponse(
    path: string,
    init: RawRequestInit = {},
  ): Promise<Response> {
    const url = path.startsWith("http")
      ? path
      : `${this.apiUrl}${path.startsWith("/") ? "" : "/"}${path}`;
    return this.customFetch(
      url,
      {
        method: init.method ?? "GET",
        headers: init.headers,
        body: init.body,
      },
      init.useDevBootstrapToken === true,
      init.noTimeout === true,
    );
  }

  /**
   * Fire a raw request at the gateway. Returns parsed JSON in a small
   * envelope with status + requestId. Throws CliError on non-2xx or
   * network failure.
   *
   * Only use this for routes that aren't in AppType. Prefer `client.rpc.*`
   * wherever possible.
   */
  async raw<T = unknown>(
    path: string,
    init: RawRequestInit = {},
  ): Promise<RawResponse<T>> {
    const url = path.startsWith("http")
      ? path
      : `${this.apiUrl}${path.startsWith("/") ? "" : "/"}${path}`;

    const response = await this.customFetch(
      url,
      {
        method: init.method ?? "GET",
        headers: init.headers,
        body: init.body,
      },
      init.useDevBootstrapToken === true,
      init.noTimeout === true,
    );

    const requestId =
      response.headers.get("x-request-id") ?? generateRequestId();
    const parsed = await parseResponseBody(response);

    if (!response.ok) {
      throw cliErrorFromResponse(response.status, parsed, requestId);
    }

    return {
      status: response.status,
      ok: true,
      data: parsed as T,
      requestId,
    };
  }

  /**
   * Convert an `hc<AppType>()` response into the same envelope shape the raw
   * path returns, translating errors along the way. Most commands invoke
   * `client.rpc.*` directly and then pass the Response here.
   */
  async handle<T = unknown>(
    response: Response,
  ): Promise<{ data: T; requestId: string }> {
    const requestId =
      response.headers.get("x-request-id") ?? generateRequestId();
    const parsed = await parseResponseBody(response);

    if (!response.ok) {
      throw cliErrorFromResponse(response.status, parsed, requestId);
    }
    return { data: parsed as T, requestId };
  }

  /**
   * Run the route-hash handshake against the gateway at most once per
   * process. Standalone binaries embed BUILD_ROUTE_HASH at compile time;
   * if the live gateway reports a different hash, (METHOD, PATH) pairs
   * have drifted and requests may silently send wrong-shape payloads. To
   * preserve the P7 "types are the API" guarantee at the network boundary
   * we refuse the call unless `allowVersionDrift` was set.
   *
   * Noop when:
   *   - isStandaloneBuild() is false (dev tsx — AppType already protects)
   *   - allowVersionDrift is true (user opted out; skip the network call)
   *   - skipVersionCheck is true (admin client; hash does not apply)
   */
  async ensureGatewayCompatible(): Promise<void> {
    if (!isStandaloneBuild()) return;
    if (this.skipVersionCheck) return;
    if (this.allowVersionDrift) {
      if (!CliClient.driftBypassWarned) {
        CliClient.driftBypassWarned = true;
        writeWarning(
          "route-hash check bypassed via --allow-version-drift; request may misinterpret a drifted gateway.",
        );
      }
      return;
    }
    if (!this.versionCheckPromise) {
      this.versionCheckPromise = this.performVersionCheck();
    }
    return this.versionCheckPromise;
  }

  private async performVersionCheck(): Promise<void> {
    let body: MetaVersionResponse;
    try {
      const url = `${this.apiUrl}${META_VERSION_PATH}`;
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: { accept: "application/json" },
      });
      if (!response.ok) {
        // Older gateways that predate Phase 4.1 will 404 here. We treat
        // that as a hard drift: the CLI has no way to verify compatibility,
        // so refuse. Operators can pass --allow-version-drift if they know
        // the mismatch is benign.
        const detail =
          response.status === 404
            ? `Gateway has no ${META_VERSION_PATH} endpoint — it predates the route-hash handshake.`
            : `Gateway returned ${response.status} for ${META_VERSION_PATH}`;
        throw new CliError({
          code: "E_GATEWAY_VERSION_MISMATCH",
          message: detail,
          hint: DRIFT_HINT,
        });
      }
      body = (await response.json()) as MetaVersionResponse;
    } catch (err) {
      if (err instanceof CliError) throw err;
      // Network failure on the handshake itself — surface as a normal
      // network error so the user sees the real diagnostic.
      throw new CliError({
        code: "E_NETWORK",
        message:
          (err as Error).message ||
          `Failed to fetch ${META_VERSION_PATH} during route-hash handshake`,
        hint: `Is the gateway running at ${this.apiUrl}?`,
        cause: err,
      });
    }

    const embedded = getBuildRouteHash();
    if (body.routeHash === embedded) return;

    throw new CliError({
      code: "E_GATEWAY_VERSION_MISMATCH",
      message: `Gateway reports routeHash=${body.routeHash}, this binary was built with routeHash=${embedded} at ${getBuildCommit()}. Gateway commune=${body.commune}.`,
      hint: DRIFT_HINT,
    });
  }

  // -------------------------------------------------------------------------
  // Private: the one place in the package that actually calls fetch.
  // -------------------------------------------------------------------------
  private async customFetch(
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    useDevBootstrapToken: boolean,
    noTimeout = false,
  ): Promise<Response> {
    // Route-hash handshake — skipped in dev (tsx), noop after first success.
    // The handshake itself uses `fetchImpl` directly and does not go through
    // customFetch, so there is no recursion.
    if (isStandaloneBuild()) {
      const url = String(input);
      // The handshake request itself (direct fetchImpl call above) never
      // enters customFetch, but guard anyway in case a future helper uses
      // raw() to hit /meta/version.
      if (!url.endsWith(META_VERSION_PATH)) {
        await this.ensureGatewayCompatible();
      }
    }

    const headers = new Headers(init?.headers);

    // Authorization: dev-bootstrap routes use a different token.
    if (useDevBootstrapToken) {
      if (!this.devBootstrapToken) {
        throw new CliError({
          code: "E_AUTH",
          message: "Dev bootstrap token is not available",
          hint: DEV_BOOTSTRAP_TOKEN_HINT,
        });
      }
      headers.set("Authorization", `Bearer ${this.devBootstrapToken}`);
    } else if (this.token) {
      headers.set("Authorization", `Bearer ${this.token}`);
    }

    // CSRF double-submit: cmc_* tokens are CSRF-exempt on the gateway.
    if (
      this.csrfToken &&
      !useDevBootstrapToken &&
      !this.token?.startsWith("cmc_") &&
      CSRF_METHODS.has((init?.method ?? "GET").toUpperCase())
    ) {
      headers.set("X-CSRF-Token", this.csrfToken);
      const existing = headers.get("cookie");
      const csrfCookie = `csrf_token=${this.csrfToken}`;
      headers.set(
        "Cookie",
        existing ? `${existing}; ${csrfCookie}` : csrfCookie,
      );
    }

    // Always include a request id so gateway logs can correlate.
    if (!headers.has("x-request-id")) {
      headers.set("x-request-id", generateRequestId());
    }

    // JSON bodies get a content-type unless the caller already set one.
    if (
      init?.body &&
      typeof init.body === "string" &&
      !headers.has("content-type")
    ) {
      headers.set("content-type", "application/json");
    }

    const method = (init?.method ?? "GET").toUpperCase();
    const url = String(input);

    if (this.debug) {
      emitDebug("debug:request", {
        method,
        url,
        headers: redactHeaders(headers),
        body: formatRequestBody(init?.body, this.trace),
      });
    }

    const startTime = performance.now();
    const controller = new AbortController();
    const timeout = noTimeout
      ? null
      : setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(input, {
        ...init,
        headers,
        signal: controller.signal,
      });

      if (this.debug) {
        const timingMs = Math.round(performance.now() - startTime);
        const resData: Record<string, unknown> = {
          status: response.status,
          statusText: response.statusText,
          headers: redactResponseHeaders(response.headers),
          timingMs,
        };
        if (this.trace) {
          // Clone before reading body so downstream consumers still get it.
          const cloned = response.clone();
          const bodyText = await cloned.text();
          const redacted = redactBodyText(bodyText);
          resData.body =
            redacted.length > DEBUG_RESPONSE_BODY_LIMIT
              ? redacted.slice(0, DEBUG_RESPONSE_BODY_LIMIT) + "..."
              : redacted;
        }
        emitDebug("debug:response", resData);
      }

      return response;
    } catch (err) {
      // AbortError + network errors both land here.
      const message =
        (err as Error).name === "AbortError"
          ? `Request timed out after ${this.timeoutMs}ms`
          : (err as Error).message || "Network failure";
      throw new CliError({
        code: "E_NETWORK",
        message,
        hint: `Is the gateway running at ${this.apiUrl}? Try \`commune-cli status\`.`,
        cause: err,
      });
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
}

// ---------------------------------------------------------------------------
// Debug helpers (private to this module).
// ---------------------------------------------------------------------------

const DEBUG_BODY_PREVIEW_LENGTH = 200;
const DEBUG_RESPONSE_BODY_LIMIT = 2000;
const SENSITIVE_COOKIES = new Set([
  "csrf_token",
  "__secure-csrf_token",
  "access_token",
  "__host-access_token",
  "refresh_token",
  "__secure-refresh_token",
]);

// Field names whose values must be replaced with "<redacted>" before a JSON
// request or response body is surfaced via --debug / --trace. Covers:
//   - `password` — SHA-256-hashed plaintext sent on `auth login` (replayable).
//   - `token`, `rawToken` — `cmc_*` / JWT / webhook tokens in login/refresh
//      responses, in `token create` responses, and in webhook create/rotate
//      responses (shown once — never write them to a log file).
//   - `refreshToken`, `accessToken` — refresh-token endpoint payloads.
//   - `secret`, `webhookSecret`, `adminKey`, `apiKey` — misc. secret fields
//      agents may ask the CLI to set or read.
const SENSITIVE_BODY_FIELDS = new Set([
  "password",
  "token",
  "rawToken",
  "refreshToken",
  "accessToken",
  "secret",
  "webhookSecret",
  "adminKey",
  "apiKey",
]);

/**
 * Walk a JSON-parsed body and replace any value under a sensitive field name
 * with "<redacted>". Recurses into nested objects and arrays so wrapped
 * envelopes like `{ok: true, value: {token: "cmc_…"}}` are also covered.
 */
function redactSensitiveFields(input: unknown): unknown {
  if (Array.isArray(input)) return input.map(redactSensitiveFields);
  if (input && typeof input === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      input as Record<string, unknown>,
    )) {
      if (SENSITIVE_BODY_FIELDS.has(key) && value !== null) {
        result[key] = "<redacted>";
      } else {
        result[key] = redactSensitiveFields(value);
      }
    }
    return result;
  }
  return input;
}

/**
 * Best-effort body redaction for debug/trace output. If the body parses as
 * JSON, known-sensitive fields are scrubbed; otherwise the text passes
 * through unchanged (we never log more than what the caller already sent).
 */
export function redactBodyText(body: string): string {
  try {
    const parsed = JSON.parse(body) as unknown;
    return JSON.stringify(redactSensitiveFields(parsed));
  } catch {
    return body;
  }
}

type HeaderRedactor = (value: string) => string;

/** Apply per-header-name redaction transforms; pass through unmatched headers. */
function buildRedactedHeaders(
  headers: Headers,
  rules: Record<string, HeaderRedactor>,
): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    const rule = rules[key.toLowerCase()];
    result[key] = rule ? rule(value) : value;
  });
  return result;
}

const REQUEST_HEADER_RULES: Record<string, HeaderRedactor> = {
  authorization: redactAuthorization,
  cookie: redactCookieHeader,
  "x-csrf-token": () => "<redacted>",
};

const RESPONSE_HEADER_RULES: Record<string, HeaderRedactor> = {
  "set-cookie": redactSetCookieValue,
  authorization: redactAuthorization,
};

function redactHeaders(headers: Headers): Record<string, string> {
  return buildRedactedHeaders(headers, REQUEST_HEADER_RULES);
}

function redactResponseHeaders(headers: Headers): Record<string, string> {
  return buildRedactedHeaders(headers, RESPONSE_HEADER_RULES);
}

/**
 * Redact an Authorization header value:
 * - JWT (starts with "Bearer eyJ"): "Bearer <redacted>"
 * - cmc_* API token: "Bearer cmc_<redacted>" (prefix only, no entropy)
 * - Anything else (devBootstrap, adminkey_, unknown): "Bearer <redacted>"
 */
function redactAuthorization(value: string): string {
  if (!value.startsWith("Bearer ")) return "<redacted>";
  const token = value.slice(7);
  if (token.startsWith("cmc_")) return "Bearer cmc_<redacted>";
  return "Bearer <redacted>";
}

function redactCookieHeader(value: string): string {
  return value
    .split("; ")
    .map((pair) => {
      const eq = pair.indexOf("=");
      if (eq === -1) return pair;
      const name = pair.slice(0, eq).trim().toLowerCase();
      if (SENSITIVE_COOKIES.has(name)) return `${pair.slice(0, eq)}=<redacted>`;
      return pair;
    })
    .join("; ");
}

/** Blanks the cookie value but preserves name and attributes (Path, HttpOnly, etc.). */
function redactSetCookieValue(raw: string): string {
  const eq = raw.indexOf("=");
  if (eq === -1) return raw;
  const semi = raw.indexOf(";", eq);
  const attrs = semi !== -1 ? raw.slice(semi) : "";
  return `${raw.slice(0, eq)}=<redacted>${attrs}`;
}

function formatRequestBody(
  body: BodyInit | null | undefined,
  trace: boolean,
): string | undefined {
  if (body == null) return undefined;
  if (typeof FormData !== "undefined" && body instanceof FormData)
    return "[FormData]";
  if (typeof body === "string") {
    const redacted = redactBodyText(body);
    if (trace) return redacted;
    if (redacted.length <= DEBUG_BODY_PREVIEW_LENGTH) return redacted;
    return redacted.slice(0, DEBUG_BODY_PREVIEW_LENGTH) + "...";
  }
  return "[binary]";
}

/**
 * Read a response body as JSON, falling back to the raw text if it isn't
 * parseable and to `null` if the body is empty. Exported so commands using
 * `rawResponse()` (multipart uploads, binary downloads) parse body shapes
 * consistently with `raw()` / `handle()`.
 */
export async function parseResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Extract the `x-request-id` header if present, falling back to a fresh
 * generated id. Mirrors the behavior baked into `raw()` / `handle()` so
 * callers of `rawResponse()` stay consistent.
 */
export function requestIdFromResponse(response: Response): string {
  return response.headers.get("x-request-id") ?? generateRequestId();
}

/**
 * Extract a CliError from a non-2xx gateway response. The gateway's
 * convention is to return `{ code, message }` for errors, but we fall back
 * to generic messages if the body is empty or unstructured.
 *
 * Exported so commands that use `rawResponse()` (multipart uploads, binary
 * downloads) can map error bodies the same way as `raw()` does internally.
 */
export function cliErrorFromResponse(
  status: number,
  parsed: unknown,
  requestId: string,
): CliError {
  const code = cliErrorCodeFromStatus(status);
  let message = `Gateway returned ${status}`;
  let hint: string | undefined;

  if (parsed && typeof parsed === "object") {
    const body = parsed as {
      code?: string;
      message?: string;
      error?: { code?: string; message?: string; hint?: string };
    };
    if (body.error && typeof body.error === "object") {
      if (body.error.message) message = body.error.message;
      if (body.error.hint) hint = body.error.hint;
    } else {
      if (body.message) message = body.message;
      if (body.code) message = `${body.code}: ${message}`;
    }
  }

  return new CliError({ code, message, hint, requestId });
}
