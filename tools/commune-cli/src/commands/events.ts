import type { Command } from "commander";

import {
  resolveChannelIdOptional,
  resolvedFromDefaults,
  runHandler,
  withMeta,
} from "./_helpers";
import { CliError } from "../lib/errors";
import { WsClient } from "../lib/ws-client";
import { writeAsyncStream } from "../lib/output";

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

// Events without channelId (presence, member join/leave, server update, DM
// events) are dropped when the channelId filter is active.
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

export async function* tailEvents(
  wsClient: WsClient,
  opts: TailOptions,
  signal: AbortSignal,
): AsyncGenerator<unknown> {
  let yielded = 0;

  const queue: unknown[] = [];
  let resolve: (() => void) | null = null;

  const eventHandler = (event: unknown) => {
    queue.push(event);
    if (resolve) {
      resolve();
      resolve = null;
    }
  };
  wsClient.onEvent(eventHandler);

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

  const onAbort = () => {
    if (resolve) {
      resolve();
      resolve = null;
    }
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    while (!signal.aborted && !timedOut) {
      while (queue.length > 0) {
        const event = queue.shift()!;
        if (!matchesFilters(event as Record<string, unknown>, opts)) continue;
        yield event;
        yielded++;
        if (opts.limit && yielded >= opts.limit) return;
      }

      if (signal.aborted || timedOut) return;

      await new Promise<void>((r) => {
        resolve = r;
      });
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (timeoutHandle) clearTimeout(timeoutHandle);
    wsClient.offEvent(eventHandler);
    wsClient.close();
  }
}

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
      "Only emit events for this channel (client-side filter; default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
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
        const onSigint = () => controller.abort();
        process.once("SIGINT", onSigint);

        const channelId = resolveChannelIdOptional(opts.channelId, ctx);

        try {
          await writeAsyncStream(
            tailEvents(
              wsClient,
              {
                ...(channelId ? { channelId } : {}),
                types,
                limit,
                timeoutMs,
              },
              controller.signal,
            ),
          );
        } finally {
          process.removeListener("SIGINT", onSigint);
        }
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
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  withMeta(events, {
    summary: "Stream real-time gateway events",
    examples: ["commune-cli events tail --channel-id ch_abc --limit 5"],
    exitCodes: [0, 1],
  });
}
