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

/** Root gateway logger */
export const log = createLogger("gateway");

/** Pre-built child loggers for common modules */
export const wsLog = log.child({ module: "ws" });
export const authLog = log.child({ module: "auth" });
export const pubsubLog = log.child({ module: "pubsub" });
export const jobLog = log.child({ module: "jobs" });
export const s3Log = log.child({ module: "s3" });
export const backgroundLog = log.child({ module: "background" });
