/**
 * Structured logging for the gateway using Pino.
 *
 * Replaces all console.* calls with structured JSON logging that includes
 * context, timestamps, and log levels. Uses the shared Pino instance from
 * @commune/utils/logger.
 *
 * Usage:
 * ```ts
 * import { log } from "../platform/logger";
 * log.info("Server started", { port: 3000 });
 * log.error({ err }, "Request failed");
 * ```
 *
 * For module-specific loggers:
 * ```ts
 * const moduleLog = log.child({ module: "auth" });
 * moduleLog.info("User logged in", { userId });
 * ```
 */

import { createLogger } from "@commune/utils/logger";
import type { Logger } from "pino";

/** Root gateway logger */
export const log: Logger = createLogger("gateway");

/** Pre-built child loggers for common modules */
export const wsLog: Logger = log.child({ module: "ws" });
export const authLog: Logger = log.child({ module: "auth" });
export const pubsubLog: Logger = log.child({ module: "pubsub" });
export const jobLog: Logger = log.child({ module: "jobs" });
export const s3Log: Logger = log.child({ module: "s3" });
export const backgroundLog: Logger = log.child({ module: "background" });
