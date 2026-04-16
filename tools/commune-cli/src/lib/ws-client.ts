// Reconnecting WebSocket client for commune-cli.
//
// Uses the `ws` package because Bun's native WebSocket can't set custom
// headers at upgrade (needed for `Authorization: Bearer <cmc_*>`).
// Reconnection: exponential backoff (1s/2s/4s/8s/16s), max 5 attempts.
// Close codes 1000, 1008, 4001 are non-reconnectable.

import WebSocket from "ws";

import { CliError } from "./errors";
import { writeProgress } from "./output";

export interface WsClientOptions {
  apiUrl: string;
  token: string;
}

export type WsEventHandler = (event: unknown) => void;
export type WsCloseHandler = (code: number, reason: string) => void;

const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY_MS = 1000;
const NON_RECONNECTABLE_CODES = new Set([1000, 1008, 4001]);

export class WsClient {
  private readonly wsUrl: string;
  private readonly token: string;
  private ws: WebSocket | null = null;
  private eventHandlers: WsEventHandler[] = [];
  private closeHandlers: WsCloseHandler[] = [];
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionallyClosed = false;

  constructor(opts: WsClientOptions) {
    const parsed = new URL(opts.apiUrl);
    parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    parsed.pathname = "/ws";
    this.wsUrl = parsed.toString();
    this.token = opts.token;
  }

  onEvent(handler: WsEventHandler): void {
    this.eventHandlers.push(handler);
  }

  offEvent(handler: WsEventHandler): void {
    const idx = this.eventHandlers.indexOf(handler);
    if (idx !== -1) this.eventHandlers.splice(idx, 1);
  }

  onClose(handler: WsCloseHandler): void {
    this.closeHandlers.push(handler);
  }

  connect(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.intentionallyClosed = false;
      this.ws = new WebSocket(this.wsUrl, {
        headers: { Authorization: `Bearer ${this.token}` },
      });
      this.attachHandlers(this.ws, resolve, reject, false);
    });
  }

  close(code = 1000): void {
    this.intentionallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close(code);
    }
    this.ws = null;
  }

  private attachHandlers(
    ws: WebSocket,
    resolve: () => void,
    reject: (err: Error) => void,
    isReconnect: boolean,
  ): void {
    ws.on("open", () => {
      const attemptThatSucceeded = this.reconnectAttempt;
      this.reconnectAttempt = 0;
      if (isReconnect) {
        writeProgress({
          step: "reconnect",
          status: "ok",
          details: { attempt: attemptThatSucceeded },
        });
      }
      resolve();
    });

    ws.on("message", (raw: WebSocket.RawData) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed.type === "pong" || parsed.type === "connected") return;
        for (const handler of this.eventHandlers) handler(parsed);
      } catch {
        // Non-JSON frame — shouldn't happen with our gateway.
      }
    });

    ws.on("close", (code: number, reason: Buffer) => {
      const reasonStr = reason.toString();
      for (const handler of this.closeHandlers) handler(code, reasonStr);
      if (this.intentionallyClosed) return;

      if (NON_RECONNECTABLE_CODES.has(code)) {
        if (code === 4001) {
          reject(
            new CliError({
              code: "E_AUTH",
              message: `WebSocket closed with code ${code}: ${reasonStr || "authentication failed"}`,
              hint: "Check that your API token has the ws:connect scope. Run `commune-cli token list` to inspect scopes.",
            }),
          );
        }
        return;
      }

      this.scheduleReconnect(resolve, reject);
    });

    ws.on("error", (err: Error) => {
      if (
        !isReconnect &&
        this.reconnectAttempt === 0 &&
        ws.readyState !== WebSocket.OPEN
      ) {
        reject(
          new CliError({
            code: "E_NETWORK",
            message: `WebSocket connection failed: ${err.message}`,
            hint: "Is the gateway running? Check the URL with `commune-cli status`.",
            cause: err,
          }),
        );
      }
      // On reconnect, the close handler fires next and schedules another retry.
    });
  }

  private scheduleReconnect(
    resolve: () => void,
    reject: (err: Error) => void,
  ): void {
    if (this.reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
      reject(
        new CliError({
          code: "E_NETWORK",
          message: `WebSocket disconnected after ${MAX_RECONNECT_ATTEMPTS} reconnect attempts`,
          hint: "The gateway may be restarting. Retry in a few seconds.",
        }),
      );
      return;
    }

    const delay = RECONNECT_BASE_DELAY_MS * 2 ** this.reconnectAttempt;
    this.reconnectAttempt++;

    writeProgress({
      step: "reconnect",
      status: "started",
      details: { attempt: this.reconnectAttempt, delayMs: delay },
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      // Clean up the old socket to prevent stale event handler accumulation.
      // Under a flapping connection, the old ws may still be in CLOSING state
      // and could fire one more close event — removeAllListeners prevents that
      // from forking the reconnect chain.
      if (this.ws) {
        this.ws.removeAllListeners();
        this.ws.terminate();
        this.ws = null;
      }
      this.ws = new WebSocket(this.wsUrl, {
        headers: { Authorization: `Bearer ${this.token}` },
      });
      this.attachHandlers(this.ws, resolve, reject, true);
    }, delay);
  }
}
