/**
 * WebSocket connection management for the Commune gateway.
 */
import type { CommuneRuntime } from "./runtime.js";
import type { InboundMessage } from "./types/plugin-sdk.js";
import { getAccountConfig } from "./config.js";
import { normalizeWsEvent, tryNormalizeArtifactEvent } from "./inbound.js";
import { dispatchArtifactEvent } from "./artifact-events.js";

const MAX_RETRIES = 10;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
const AUTH_FAILURE_CODE = 4001;

// Reconnect backfill safety bounds (F061 Theme A)
const BACKFILL_MAX_MESSAGES_PER_CHANNEL = 500;
const BACKFILL_MAX_GAP_MS = 60 * 60 * 1000; // 1 hour
const BACKFILL_PAGE_LIMIT = 100;

interface AccountState {
  retries: number;
  timer: ReturnType<typeof setTimeout> | null;
  stopped: boolean;
  /** Per-channel cursor. id = last seen message ID; seenAt = wall-clock ms when it was observed. */
  lastSeenByChannel: Map<string, { id: string; seenAt: number }>;
  /** Whether this account has successfully connected at least once. Backfill only runs on reconnects. */
  hasConnectedBefore: boolean;
}

const accountStates = new Map<string, AccountState>();

/**
 * Get or lazily create per-account state. Exported for testing.
 */
export function getAccountState(accountId: string): AccountState {
  let state = accountStates.get(accountId);
  if (!state) {
    state = {
      retries: 0,
      timer: null,
      stopped: false,
      lastSeenByChannel: new Map(),
      hasConnectedBefore: false,
    };
    accountStates.set(accountId, state);
  }
  return state;
}

/**
 * Reset all account state. Test-only.
 */
export function _resetGatewayStateForTests(): void {
  for (const state of accountStates.values()) {
    if (state.timer) clearTimeout(state.timer);
  }
  accountStates.clear();
}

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

  // Initialize connection state (only on public entry point, not on retries).
  // Preserve lastSeenByChannel if state already exists (e.g., full disconnect
  // + explicit reconnect via connectGateway — backfill should still run).
  const state = getAccountState(accountId);
  state.retries = 0;
  state.timer = null;
  state.stopped = false;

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
  const state = getAccountState(accountId);
  if (state.stopped) return;

  log.info("Connecting to Commune gateway", { accountId, url: wsUrl });

  const headers = await buildWsHeaders(runtime, token);
  const ws = new WebSocket(wsUrl, {
    headers,
  } as unknown as string[]);

  runtime.ws.set(accountId, ws);

  ws.addEventListener("open", () => {
    log.info("WebSocket connected", { accountId });
    const rState = getAccountState(accountId);
    rState.retries = 0;
  });

  ws.addEventListener("message", (event) => {
    try {
      const data =
        typeof event.data === "string" ? JSON.parse(event.data) : event.data;

      // Handle welcome/connected message. This is where the server
      // signals the session is ready; run backfill on reconnect before
      // re-entering the live event loop.
      if (data.type === "connected") {
        log.info("Gateway connected", {
          accountId,
          userId: data.userId,
          serverCount: data.serverCount,
        });
        const rState = getAccountState(accountId);
        if (rState.hasConnectedBefore) {
          // Fire-and-forget; backfill should not block live events.
          void performReconnectBackfill(runtime, accountId, onMessage).catch(
            (err) => {
              log.error("Reconnect backfill failed unexpectedly", {
                accountId,
                error: String(err),
              });
            },
          );
        } else {
          rState.hasConnectedBefore = true;
        }
        return;
      }

      // F063: artifact events (lock_acquired / lock_released / updated)
      // bypass the InboundMessage path — they're dispatched through the
      // module-level artifact-events bus so tools and hooks can subscribe
      // without going through the channel adapter's onMessage callback.
      const artifactEvent = tryNormalizeArtifactEvent(data);
      if (artifactEvent) {
        dispatchArtifactEvent(artifactEvent);
        return;
      }

      const msg = normalizeWsEvent(data, runtime.api);
      if (msg) {
        // Update cursor for message:new / message:updated that pass policy.
        // Only track messages (not reactions/deletes/interactions) — those
        // are not the subject of the backfill cursor.
        if (
          (data.type === "message:new" || data.type === "message:updated") &&
          !msg.isReaction &&
          !msg.isComponentInteraction
        ) {
          const rState = getAccountState(accountId);
          rState.lastSeenByChannel.set(msg.channelId, {
            id: msg.id,
            seenAt: Date.now(),
          });
        }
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
      const rState = getAccountState(accountId);
      rState.stopped = true;
      return;
    }

    scheduleReconnect(runtime, accountId, token, wsUrl, onMessage);
  });

  ws.addEventListener("error", (err) => {
    log.error("WebSocket error", { accountId, error: String(err) });
  });
}

/**
 * Reconnect backfill (F061 Theme A).
 *
 * On reconnect, for each channel that had a live message observed before the
 * disconnect, fetch any messages newer than the last-seen cursor via
 * `GET /api/v1/channels/:channelId/messages?after=<lastMessageId>&limit=100`.
 * Each returned message is funneled through `normalizeWsEvent` so `onMessage`
 * receives it exactly as if it were a live WS event.
 *
 * Safety bounds per channel:
 *   - Upper bound of 500 messages OR 1 hour of gap (whichever smaller)
 *   - On exceeding bounds: single warning, skip backfill for the channel
 *   - Per-channel failures are isolated (caught + logged, do not block peers)
 *
 * Backfills run in parallel across channels via Promise.allSettled so one
 * slow channel does not delay another.
 */
export async function performReconnectBackfill(
  runtime: CommuneRuntime,
  accountId: string,
  onMessage: (msg: InboundMessage) => void,
): Promise<void> {
  const log = runtime.api.logger;
  const state = getAccountState(accountId);
  const entries = Array.from(state.lastSeenByChannel.entries());
  if (entries.length === 0) return;

  log.info("Starting reconnect backfill", {
    accountId,
    channelCount: entries.length,
  });

  await Promise.allSettled(
    entries.map(([channelId, cursor]) =>
      backfillChannel(runtime, accountId, channelId, cursor.id, onMessage),
    ),
  );
}

async function backfillChannel(
  runtime: CommuneRuntime,
  accountId: string,
  channelId: string,
  lastSeenId: string,
  onMessage: (msg: InboundMessage) => void,
): Promise<void> {
  const log = runtime.api.logger;
  const state = getAccountState(accountId);

  // Gap bail-out: if last seen is older than 1 hour, skip — we assume the
  // channel has rolled over far enough that a targeted backfill is pointless.
  const channelCursor = state.lastSeenByChannel.get(channelId);
  if (
    channelCursor != null &&
    Date.now() - channelCursor.seenAt > BACKFILL_MAX_GAP_MS
  ) {
    log.warn("Reconnect backfill skipped — gap exceeds 1 hour", {
      accountId,
      channelId,
      gapMs: Date.now() - channelCursor.seenAt,
    });
    return;
  }

  let cursor = lastSeenId;
  let totalFetched = 0;
  let lastAppliedId: string | null = null;
  let hasMore = true;

  try {
    // Paginate forward from the cursor.
    // The messages endpoint returns `{ messages: [...], hasMore }` with
    // messages in ascending order (oldest first).
    while (hasMore) {
      if (totalFetched >= BACKFILL_MAX_MESSAGES_PER_CHANNEL) {
        log.warn("Reconnect backfill skipped — gap exceeds 500 messages", {
          accountId,
          channelId,
          fetched: totalFetched,
        });
        return;
      }

      const remaining = BACKFILL_MAX_MESSAGES_PER_CHANNEL - totalFetched;
      const limit = Math.min(BACKFILL_PAGE_LIMIT, remaining);
      const path = `channels/${encodeURIComponent(
        channelId,
      )}/messages?after=${encodeURIComponent(cursor)}&limit=${limit}`;

      const response = await runtime.http.fetch(accountId, path, {
        method: "GET",
      });

      if (!response.ok) {
        const body = await safeReadText(response);
        log.warn("Reconnect backfill fetch failed", {
          accountId,
          channelId,
          status: response.status,
          body: body.slice(0, 200),
        });
        return;
      }

      const data = (await response.json()) as {
        messages?: Array<Record<string, unknown>>;
        hasMore?: boolean;
      };
      const messages = Array.isArray(data.messages) ? data.messages : [];

      if (messages.length === 0) {
        hasMore = false;
        break;
      }

      for (const m of messages) {
        // L025: the gateway's `after=<messageId>` cursor compares `createdAt`
        // as a JS Date, which loses microsecond precision from the original
        // Postgres timestamp. That can cause the anchor row to re-appear in
        // the first page of results. Filter it out explicitly so we don't
        // re-emit it. Subsequent pages can never contain the anchor because
        // they advance `cursor` to `lastId` (the newest returned message).
        if (typeof m.id === "string" && m.id === lastSeenId) continue;
        // Normalize via the same path live events take.
        const synthetic = { type: "message:new", message: m };
        const normalized = normalizeWsEvent(synthetic, runtime.api);
        if (normalized) {
          onMessage(normalized);
          lastAppliedId = normalized.id;
        }
      }

      totalFetched += messages.length;

      // Advance cursor to the last returned message ID for pagination.
      const lastInPage = messages[messages.length - 1];
      const lastId =
        lastInPage && typeof lastInPage.id === "string" ? lastInPage.id : null;
      if (!lastId) {
        hasMore = false;
        break;
      }
      cursor = lastId;
      hasMore = data.hasMore === true;
    }

    // Update per-channel cursor if we applied anything, so a subsequent
    // reconnect picks up where this one left off.
    if (lastAppliedId) {
      state.lastSeenByChannel.set(channelId, {
        id: lastAppliedId,
        seenAt: Date.now(),
      });
      log.info("Reconnect backfill complete", {
        accountId,
        channelId,
        count: totalFetched,
      });
    }
  } catch (err) {
    // Per-channel failure isolation — log and continue.
    log.warn("Reconnect backfill fetch failed", {
      accountId,
      channelId,
      error: String(err),
    });
  }
}

async function safeReadText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

function scheduleReconnect(
  runtime: CommuneRuntime,
  accountId: string,
  token: string,
  wsUrl: string,
  onMessage: (msg: InboundMessage) => void,
): void {
  const state = getAccountState(accountId);
  if (state.stopped) return;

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
  const state = accountStates.get(accountId);
  if (state) {
    state.stopped = true;
    if (state.timer) clearTimeout(state.timer);
    accountStates.delete(accountId);
  }

  const ws = runtime.ws.get(accountId);
  if (ws) {
    ws.close(1000, "Plugin disconnect");
    runtime.ws.delete(accountId);
  }

  runtime.api.logger.info("Disconnected from gateway", { accountId });
}
