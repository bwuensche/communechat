/**
 * Route-drift observability handshake (P1 follow-up).
 *
 * The plugin is published as `@commune/openclaw-plugin` and installed
 * independently of any particular gateway build. Unlike the standalone
 * commune-cli binary (which embeds a BUILD_ROUTE_HASH and fails hard on
 * drift), this plugin has no build-time hash and does not import
 * `@commune/types`, so it cannot perform compile-time or hard-runtime
 * enforcement.
 *
 * Instead, on each explicit `connectGateway()` invocation, we fetch the
 * gateway's unauthenticated `/api/v1/meta/version` endpoint once and log
 * what we observed. If the same `baseUrl` is reconnected later in the
 * same process and returns a DIFFERENT `routeHash`, we emit a `warn` so
 * operators get a breadcrumb pointing at a recent gateway deploy when
 * agents mysteriously start missing messages. Nothing is ever blocked.
 *
 * Design choices:
 *   - Uses `globalThis.fetch` directly, NOT `runtime.http.fetch`. The
 *     endpoint is public (no auth, no CSRF) and `runtime.http.fetch`
 *     unconditionally attaches Bearer tokens + forward-auth headers we
 *     don't want leaked at a public surface.
 *   - 5s hard timeout via AbortController. One shot, no retry.
 *   - State is a module-level Map<baseUrl, lastSeenHash>, in-memory only.
 *   - Never throws. The handshake is always fire-and-forget from the
 *     caller's perspective.
 */
import type { CommuneRuntime } from "./runtime.js";

/** Path literal mirrors `META_VERSION_PATH` from the gateway but is local to the plugin. */
export const META_VERSION_PATH = "/api/v1/meta/version";

/** Hard timeout on the handshake fetch. One shot, no retry. */
export const META_HANDSHAKE_TIMEOUT_MS = 5_000;

/**
 * Locally-defined mirror of the gateway's `MetaVersionResponse`. We do NOT
 * import from `@commune/types` because the plugin is independently-deployed
 * and must compile standalone.
 */
export interface MetaVersionResponse {
  /** e.g. "2026.4.16" or "dev". */
  commune: string;
  /** 16 hex chars, first 16 of sha256 of the route tree. */
  routeHash: string;
  /** Short SHA when available. */
  gitCommit?: string;
}

/**
 * Result of a single `/meta/version` fetch. Never thrown — `fetchMetaVersion`
 * returns one of these so callers can log consistently without try/catch.
 */
export type MetaFetchResult =
  | { kind: "ok"; body: MetaVersionResponse }
  | { kind: "not-found" }
  | { kind: "http-error"; status: number; body: string }
  | { kind: "network-error"; error: string };

/**
 * Module-level Map<normalizedBaseUrl, lastSeenRouteHash>. In-memory only;
 * cleared on process restart. Observations are stored keyed by baseUrl so
 * multi-account setups pointing at different gateways are tracked
 * independently.
 */
const lastSeenHashByBaseUrl = new Map<string, string>();

/**
 * Normalize a baseUrl the same way `getWsUrl` does: strip trailing slashes.
 * Keeps us from accidentally tracking "https://x" and "https://x/" as
 * separate gateways.
 */
function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

/**
 * Type guard: a 200 response body is only usable if it has string
 * `commune` and `routeHash`. Anything else is treated as a malformed
 * gateway response (see `fetchMetaVersion`).
 */
function isValidMetaVersionBody(body: unknown): body is MetaVersionResponse {
  if (typeof body !== "object" || body === null) return false;
  const record = body as Record<string, unknown>;
  if (typeof record.commune !== "string" || record.commune.length === 0) {
    return false;
  }
  if (typeof record.routeHash !== "string" || record.routeHash.length === 0) {
    return false;
  }
  // gitCommit is optional; if present it must be a string.
  if (record.gitCommit !== undefined && typeof record.gitCommit !== "string") {
    return false;
  }
  return true;
}

/**
 * Perform ONE unauthenticated fetch against `<baseUrl><META_VERSION_PATH>`
 * with a hard 5s timeout. Never throws; every failure mode is folded into
 * the returned discriminated union.
 *
 * The optional `signal` parameter is chained with the internal timeout
 * signal so callers that want to cancel the handshake (e.g., on shutdown)
 * can, without losing the 5s upper bound.
 */
export async function fetchMetaVersion(
  baseUrl: string,
  signal?: AbortSignal,
): Promise<MetaFetchResult> {
  const url = `${normalizeBaseUrl(baseUrl)}${META_VERSION_PATH}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), META_HANDSHAKE_TIMEOUT_MS);

  // If the caller supplied a signal, forward its abort to our controller
  // so the fetch is cancelled immediately rather than waiting for the
  // timeout.
  const onOuterAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      return {
        kind: "network-error",
        error: "Aborted before fetch started",
      };
    }
    signal.addEventListener("abort", onOuterAbort, { once: true });
  }

  try {
    const response = await globalThis.fetch(url, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal,
    });

    if (response.status === 404) {
      return { kind: "not-found" };
    }

    if (!response.ok) {
      const body = await safeReadText(response);
      return { kind: "http-error", status: response.status, body };
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch (err) {
      return {
        kind: "http-error",
        status: response.status,
        body: `malformed JSON: ${String(err)}`,
      };
    }

    if (!isValidMetaVersionBody(parsed)) {
      return {
        kind: "http-error",
        status: response.status,
        body: "response missing required fields (commune, routeHash)",
      };
    }

    return { kind: "ok", body: parsed };
  } catch (err) {
    // AbortError from the internal timeout or from the caller's signal
    // both land here. We don't distinguish — from the gateway's point of
    // view they're both "didn't answer in time".
    return { kind: "network-error", error: String(err) };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onOuterAbort);
  }
}

async function safeReadText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

/**
 * Fire the handshake against a gateway `baseUrl`, compare the observed
 * `routeHash` against any prior observation for the same `baseUrl`, and
 * log appropriately. Idempotent per invocation; intended to be called
 * once per explicit `connectGateway()` (not per retry attempt).
 *
 * Never throws. Callers should `void`-catch as a belt-and-suspenders
 * guard against future code changes.
 */
export async function performMetaHandshake(
  runtime: CommuneRuntime,
  baseUrl: string,
): Promise<void> {
  const log = runtime.api.logger;
  const key = normalizeBaseUrl(baseUrl);

  const result = await fetchMetaVersion(baseUrl);

  switch (result.kind) {
    case "ok": {
      const { commune, routeHash, gitCommit } = result.body;
      const previousHash = lastSeenHashByBaseUrl.get(key);

      if (previousHash === undefined) {
        // First observation this process — just record it.
        lastSeenHashByBaseUrl.set(key, routeHash);
        log.info("Gateway meta/version observed", {
          baseUrl: key,
          commune,
          routeHash,
          gitCommit,
        });
        return;
      }

      if (previousHash === routeHash) {
        // Unchanged since last observation — low-value noise under info,
        // but worth keeping under debug for a trace-level audit trail.
        log.debug("Gateway meta/version unchanged", {
          baseUrl: key,
          routeHash,
        });
        return;
      }

      // Hash changed — gateway was redeployed between reconnects. This is
      // the whole point of the handshake: give operators a breadcrumb.
      lastSeenHashByBaseUrl.set(key, routeHash);
      log.warn("Gateway route-hash changed since last observation", {
        baseUrl: key,
        previousHash,
        currentHash: routeHash,
        commune,
        gitCommit,
      });
      return;
    }

    case "not-found": {
      // Gateway predates 2026-04-16 (Phase 4.1). This is not an error —
      // just older software. Do NOT store a sentinel; if the operator
      // later upgrades the gateway, the first valid response should be
      // treated as a first observation, not a drift.
      log.info("Gateway predates route-hash handshake", {
        baseUrl: key,
      });
      return;
    }

    case "http-error": {
      log.warn("Gateway meta/version returned unexpected status", {
        baseUrl: key,
        status: result.status,
        bodyPreview: result.body.slice(0, 200),
      });
      return;
    }

    case "network-error": {
      log.warn("Gateway meta/version handshake failed", {
        baseUrl: key,
        error: result.error,
      });
      return;
    }
  }
}

/**
 * Test-only: clear the module-level observation map so each test starts
 * with a clean slate. Mirrors `_resetGatewayStateForTests` in gateway.ts.
 */
export function _resetMetaVersionStateForTests(): void {
  lastSeenHashByBaseUrl.clear();
}
