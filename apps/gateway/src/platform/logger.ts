/**
 * Structured logging for the gateway using LogTape.
 *
 * Replaces all console.* calls with structured JSON logging that includes
 * context, timestamps, and log levels. Uses the shared LogTape instance from
 * @commune/utils/logger with hierarchical logger categories.
 *
 * Usage:
 * ```ts
 * import { log } from "../platform/logger";
 * log.info("Server started", { port: 3000 });
 * log.error("Request failed", { error: err });
 * ```
 *
 * For module-specific loggers:
 * ```ts
 * const moduleLog = log.getChild("auth");
 * moduleLog.info("User logged in", { userId });
 * ```
 */

import { getLogger, type Logger } from "@commune/utils/logger";

export type { Logger };

/** Root gateway logger */
export const log: Logger = getLogger(["commune", "gateway"]);

/** Pre-built child loggers for common modules */
export const wsLog: Logger = getLogger(["commune", "gateway", "ws"]);
export const authLog: Logger = getLogger(["commune", "gateway", "auth"]);
export const pubsubLog: Logger = getLogger(["commune", "gateway", "pubsub"]);
export const jobLog: Logger = getLogger(["commune", "gateway", "jobs"]);
export const s3Log: Logger = getLogger(["commune", "gateway", "s3"]);
export const backgroundLog: Logger = getLogger([
  "commune",
  "gateway",
  "background",
]);
