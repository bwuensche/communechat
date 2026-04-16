// WebSocket client for commune-cli.
//
// Wraps the `ws` npm package to provide a thin, reconnecting event stream
// that the `events tail` command can consume. This is the CLI's ONLY
// WebSocket surface — all HTTP goes through `lib/client.ts` (I2).
//
// The gateway's /ws endpoint authenticates at upgrade time via
// `Authorization: Bearer <cmc_* token>` — Bun's native WebSocket API can't
// set custom headers, so we use the `ws` package which can.
//
// Reconnection mirrors the web client's policy
// (apps/web/src/stores/websocket.ts:42-44): exponential backoff with
// 5 attempts. Close codes 1000 (normal), 1008 (rate limit), and 4001
// (auth failure) are non-reconnectable.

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

  onClose(handler: WsCloseHandler): void {
    this.closeHandlers.push(handler);
  }

  connect(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.intentionallyClosed = false;
      this.ws = new WebSocket(this.wsUrl, {
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      });

      this.ws.on("open", () => {
        this.reconnectAttempt = 0;
        resolve();
      });

      this.ws.on("message", (raw: WebSocket.RawData) => {
        try {
          const parsed = JSON.parse(raw.toString());
          // Ignore pong and connected messages — only forward domain events.
          if (parsed.type === "pong" || parsed.type === "connected") return;
          for (const handler of this.eventHandlers) handler(parsed);
        } catch {
          // Non-JSON frame — ignore silently (shouldn't happen with our gateway).
        }
      });

      this.ws.on("close", (code: number, reason: Buffer) => {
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

      this.ws.on("error", (err: Error) => {
        if (
          this.reconnectAttempt === 0 &&
          this.ws?.readyState !== WebSocket.OPEN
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
      });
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
      this.ws = new WebSocket(this.wsUrl, {
        headers: { Authorization: `Bearer ${this.token}` },
      });

      this.ws.on("open", () => {
        this.reconnectAttempt = 0;
        writeProgress({
          step: "reconnect",
          status: "ok",
          details: { attempt: this.reconnectAttempt },
        });
        resolve();
      });

      this.ws.on("message", (raw: WebSocket.RawData) => {
        try {
          const parsed = JSON.parse(raw.toString());
          if (parsed.type === "pong" || parsed.type === "connected") return;
          for (const handler of this.eventHandlers) handler(parsed);
        } catch {
          // ignore
        }
      });

      this.ws.on("close", (code: number, reason: Buffer) => {
        const reasonStr = reason.toString();
        for (const handler of this.closeHandlers) handler(code, reasonStr);
        if (this.intentionallyClosed) return;
        if (NON_RECONNECTABLE_CODES.has(code)) return;
        this.scheduleReconnect(resolve, reject);
      });

      this.ws.on("error", () => {
        // Error on reconnect attempt — the close handler will fire next
        // and schedule another retry if attempts remain.
      });
    }, delay);
  }
}
