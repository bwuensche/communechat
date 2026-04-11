import {
  configure,
  getConsoleSink,
  getJsonLinesFormatter,
  getLogger,
  withContext,
  type Logger,
} from "@logtape/logtape";
import { AsyncLocalStorage } from "node:async_hooks";

export type { Logger };
export { getLogger, withContext };

const isDev = process.env.NODE_ENV !== "production";

/** Backward-compatible factory — returns getLogger(["commune", context]) */
export function createLogger(context: string): Logger {
  return getLogger(["commune", context]);
}

/** Root logger for the Commune application */
export const logger: Logger = getLogger(["commune"]);

let configured = false;

/**
 * Initialize logging. Call once at app entry point before any log calls.
 * - Development: pretty-formatted colored output via @logtape/pretty
 * - Production: JSON Lines to stdout for Grafana Loki ingestion
 *
 * Configures AsyncLocalStorage for implicit context propagation
 * (requestId, userId) across the call stack.
 */
export async function setupLogging(): Promise<void> {
  if (configured) return;
  configured = true;

  const level = (process.env.LOG_LEVEL || (isDev ? "debug" : "info")) as
    | "trace"
    | "debug"
    | "info"
    | "warning"
    | "error"
    | "fatal";

  let consoleSink;
  if (isDev) {
    const { getPrettyFormatter } = await import("@logtape/pretty");
    consoleSink = getConsoleSink({ formatter: getPrettyFormatter() });
  } else {
    consoleSink = getConsoleSink({
      formatter: getJsonLinesFormatter({
        properties: "flatten",
      }),
    });
  }

  await configure({
    sinks: { console: consoleSink },
    loggers: [{ category: [], lowestLevel: level, sinks: ["console"] }],
    contextLocalStorage: new AsyncLocalStorage(),
  });
}
