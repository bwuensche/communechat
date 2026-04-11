/**
 * WebSocket connection management for the Commune gateway.
 */
import type { CommuneRuntime } from "./runtime.js";
import type { InboundMessage } from "./types/plugin-sdk.js";
import { getAccountConfig } from "./config.js";
import { normalizeWsEvent } from "./inbound.js";

const MAX_RETRIES = 10;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
const AUTH_FAILURE_CODE = 4001;

interface ReconnectState {
  retries: number;
  timer: ReturnType<typeof setTimeout> | null;
  stopped: boolean;
}

const reconnectStates = new Map<string, ReconnectState>();

function getWsUrl(baseUrl: string): string {
  const url = baseUrl.replace(/\/+$/, "");
  const protocol = url.startsWith("https") ? "wss" : "ws";
  const host = url.replace(/^https?:\/\//, "");
  return `${protocol}://${host}/ws`;
}

function backoffDelay(retries: number): number {
  const delay = BASE_DELAY_MS * Math.pow(2, retries);
  return Math.min(delay, MAX_DELAY_MS);
}

/**
 * Build WebSocket headers, including forward-auth headers if configured.
 * Providers return final header names so no remapping is needed.
 */
async function buildWsHeaders(
  runtime: CommuneRuntime,
  token: string,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };

  if (runtime.forwardAuth) {
    const faHeaders = await runtime.forwardAuth.getHeaders();
    for (const [key, value] of Object.entries(faHeaders)) {
      headers[key] = value;
    }
  }

  return headers;
}

/**
 * Open a WebSocket connection to the Commune gateway for a given account.
 * Routes inbound messages to the provided callback after normalization.
 */
export async function connectGateway(
  runtime: CommuneRuntime,
  accountId: string,
  onMessage: (msg: InboundMessage) => void,
): Promise<void> {
  const account = getAccountConfig(runtime.api, accountId);
  const wsUrl = getWsUrl(account.baseUrl);

  // Clean up any existing connection
  const existing = runtime.ws.get(accountId);
  if (existing) {
    existing.close();
    runtime.ws.delete(accountId);
  }

  // Initialize reconnect state (only on public entry point, not on retries)
  reconnectStates.set(accountId, {
    retries: 0,
    timer: null,
    stopped: false,
  });

  connect(runtime, accountId, account.token, wsUrl, onMessage);
}

/**
 * Inner connect function — called both by connectGateway (initial) and
 * scheduleReconnect (retries). Does NOT reset reconnect state.
 */
async function connect(
  runtime: CommuneRuntime,
  accountId: string,
  token: string,
  wsUrl: string,
  onMessage: (msg: InboundMessage) => void,
): Promise<void> {
  const log = runtime.api.logger;
  const state = reconnectStates.get(accountId);
  if (state?.stopped) return;

  log.info("Connecting to Commune gateway", { accountId, url: wsUrl });

  const headers = await buildWsHeaders(runtime, token);
  const ws = new WebSocket(wsUrl, {
    headers,
  } as unknown as string[]);

  runtime.ws.set(accountId, ws);

  ws.addEventListener("open", () => {
    log.info("WebSocket connected", { accountId });
    const rState = reconnectStates.get(accountId);
    if (rState) rState.retries = 0;
  });

  ws.addEventListener("message", (event) => {
    try {
      const data =
        typeof event.data === "string" ? JSON.parse(event.data) : event.data;

      // Handle welcome/connected message
      if (data.type === "connected") {
        log.info("Gateway connected", {
          accountId,
          userId: data.userId,
          serverCount: data.serverCount,
        });
        return;
      }

      const msg = normalizeWsEvent(data, runtime.api);
      if (msg) {
        onMessage(msg);
      }
    } catch (err) {
      log.error("Failed to parse WS message", {
        accountId,
        error: String(err),
      });
    }
  });

  ws.addEventListener("close", (event) => {
    log.warn("WebSocket closed", {
      accountId,
      code: event.code,
      reason: event.reason,
    });
    runtime.ws.delete(accountId);

    // Auth failure: do not reconnect
    if (event.code === AUTH_FAILURE_CODE) {
      log.error("Authentication failed — not reconnecting", { accountId });
      const rState = reconnectStates.get(accountId);
      if (rState) rState.stopped = true;
      return;
    }

    scheduleReconnect(runtime, accountId, token, wsUrl, onMessage);
  });

  ws.addEventListener("error", (err) => {
    log.error("WebSocket error", { accountId, error: String(err) });
  });
}

function scheduleReconnect(
  runtime: CommuneRuntime,
  accountId: string,
  token: string,
  wsUrl: string,
  onMessage: (msg: InboundMessage) => void,
): void {
  const state = reconnectStates.get(accountId);
  if (!state || state.stopped) return;

  if (state.retries >= MAX_RETRIES) {
    runtime.api.logger.error("Max reconnect attempts reached", { accountId });
    state.stopped = true;
    return;
  }

  const delay = backoffDelay(state.retries);
  state.retries++;

  runtime.api.logger.info("Scheduling reconnect", {
    accountId,
    attempt: state.retries,
    delayMs: delay,
  });

  state.timer = setTimeout(() => {
    connect(runtime, accountId, token, wsUrl, onMessage);
  }, delay);
}

/**
 * Cleanly disconnect from the Commune gateway for a given account.
 */
export async function disconnectGateway(
  runtime: CommuneRuntime,
  accountId: string,
): Promise<void> {
  const state = reconnectStates.get(accountId);
  if (state) {
    state.stopped = true;
    if (state.timer) clearTimeout(state.timer);
    reconnectStates.delete(accountId);
  }

  const ws = runtime.ws.get(accountId);
  if (ws) {
    ws.close(1000, "Plugin disconnect");
    runtime.ws.delete(accountId);
  }

  runtime.api.logger.info("Disconnected from gateway", { accountId });
}
