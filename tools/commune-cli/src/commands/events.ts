// `commune-cli events tail` — stream real-time events as NDJSON.
//
// The gateway auto-subscribes the authenticated user to all their servers
// on WS connect — there's no explicit "subscribe to channel X" message.
// Filter flags (--channel-id, --type) are applied CLIENT-SIDE: the CLI
// receives all events and drops non-matching ones before emitting.
//
// Output flows through `writeAsyncStream` in output.ts which handles
// the NDJSON envelope wrapping and the final `done` envelope after the
// async generator returns.

import type { Command } from "commander";

import { runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";
import { WsClient } from "../lib/ws-client";
import { writeAsyncStream } from "../lib/output";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface EventsTailOptions {
  channelId?: string;
  type?: string;
  limit?: string;
  timeout?: string;
}

export interface TailOptions {
  channelId?: string;
  types?: readonly string[];
  limit?: number;
  timeoutMs?: number;
}

// ---------------------------------------------------------------------------
// Pure helper (exported for unit tests)
// ---------------------------------------------------------------------------

/**
 * Filter predicate for incoming WS events. Returns true if the event
 * passes the configured filters.
 *
 * `--channel-id` matches events that carry a `channelId` field equal to
 * the given value. Events without `channelId` (presence, member join/leave,
 * server update, audit log, DM events) are dropped when this filter is active.
 *
 * `--type` matches the event's `type` discriminator against a set of
 * allowed types (e.g. "message:new,typing:update").
 */
export function matchesFilters(
  event: Record<string, unknown>,
  opts: TailOptions,
): boolean {
  if (opts.channelId) {
    if (event.channelId !== opts.channelId) return false;
  }
  if (opts.types && opts.types.length > 0) {
    if (!opts.types.includes(event.type as string)) return false;
  }
  return true;
}

/**
 * Create an async generator that yields filtered events from a WsClient.
 * Stops when:
 * - `signal` is aborted (SIGINT)
 * - `limit` events have been yielded
 * - `timeoutMs` wall-clock time has elapsed
 *
 * The generator returns cleanly in all three cases — the consumer
 * (`writeAsyncStream`) emits the final `done` envelope after the
 * `for await` loop exits.
 */
export async function* tailEvents(
  wsClient: WsClient,
  opts: TailOptions,
  signal: AbortSignal,
): AsyncGenerator<unknown> {
  let yielded = 0;

  // Buffer events from the WS callback into a queue that the generator
  // loop can pull from. This bridges the callback-style `onEvent` API
  // with the pull-based async generator model.
  const queue: unknown[] = [];
  let resolve: (() => void) | null = null;

  wsClient.onEvent((event) => {
    queue.push(event);
    if (resolve) {
      resolve();
      resolve = null;
    }
  });

  // Timeout: schedule a wake-up that causes the loop to exit.
  let timedOut = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  if (opts.timeoutMs && opts.timeoutMs > 0) {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      if (resolve) {
        resolve();
        resolve = null;
      }
    }, opts.timeoutMs);
  }

  // SIGINT abort: wake the loop so it can exit.
  const onAbort = () => {
    if (resolve) {
      resolve();
      resolve = null;
    }
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    while (!signal.aborted && !timedOut) {
      // Drain everything currently in the queue.
      while (queue.length > 0) {
        const event = queue.shift()!;
        if (!matchesFilters(event as Record<string, unknown>, opts)) continue;
        yield event;
        yielded++;
        if (opts.limit && yielded >= opts.limit) return;
      }

      if (signal.aborted || timedOut) return;

      // Wait for the next event or wake-up signal.
      await new Promise<void>((r) => {
        resolve = r;
      });
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    wsClient.close();
  }
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const events = program
    .command("events")
    .description("Stream real-time gateway events");

  const tailCmd = events
    .command("tail")
    .description(
      "Stream real-time events as NDJSON. Receives all events for every server the user belongs to; filter flags are applied client-side.",
    )
    .option(
      "--channel-id <id>",
      "Only emit events for this channel (client-side filter)",
    )
    .option(
      "--type <types>",
      "Only emit these event types, comma-separated (e.g. message:new,typing:update)",
    )
    .option("--limit <n>", "Stop after N events")
    .option("--timeout <ms>", "Stop after this many milliseconds")
    .action(
      runHandler<EventsTailOptions>(async (opts, ctx) => {
        if (!ctx.profile.token) {
          throw new CliError({
            code: "E_AUTH",
            message:
              "An API token with ws:connect scope is required for events tail",
            hint: "Run `commune-cli dev bootstrap` to create a token, or `commune-cli auth login` + `commune-cli token create --scopes ws:connect`.",
          });
        }

        const limit = opts.limit ? Number.parseInt(opts.limit, 10) : undefined;
        if (limit !== undefined && (!Number.isFinite(limit) || limit <= 0)) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }

        const timeoutMs = opts.timeout
          ? Number.parseInt(opts.timeout, 10)
          : undefined;
        if (
          timeoutMs !== undefined &&
          (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
        ) {
          throw new CliError({
            code: "E_USAGE",
            message: "--timeout must be a positive integer (milliseconds)",
          });
        }

        const types = opts.type
          ? opts.type
              .split(",")
              .map((t) => t.trim())
              .filter((t) => t.length > 0)
          : undefined;

        const wsClient = new WsClient({
          apiUrl: ctx.profile.apiUrl,
          token: ctx.profile.token,
        });

        await wsClient.connect();

        const controller = new AbortController();
        process.once("SIGINT", () => controller.abort());

        await writeAsyncStream(
          tailEvents(
            wsClient,
            {
              ...(opts.channelId ? { channelId: opts.channelId } : {}),
              ...(types ? { types } : {}),
              ...(limit !== undefined ? { limit } : {}),
              ...(timeoutMs !== undefined ? { timeoutMs } : {}),
            },
            controller.signal,
          ),
        );
      }),
    );

  withMeta(tailCmd, {
    summary:
      "Stream real-time events as NDJSON (SIGINT to stop, --limit/--timeout for bounded runs)",
    examples: [
      "commune-cli events tail --channel-id ch_abc --limit 10",
      "commune-cli events tail --type message:new --timeout 5000",
      "commune-cli events tail --channel-id ch_abc --type message:new,typing:update",
    ],
    exitCodes: [0, 2, 4, 8],
  });

  withMeta(events, {
    summary: "Stream real-time gateway events",
    examples: ["commune-cli events tail --channel-id ch_abc --limit 5"],
    exitCodes: [0, 1],
  });
}
