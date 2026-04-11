/**
 * Graceful shutdown handler for the gateway.
 *
 * Listens for SIGTERM and SIGINT signals and performs orderly cleanup:
 * 1. Stops accepting new connections
 * 2. Closes all WebSocket connections with a "going away" code
 * 3. Closes Redis connections
 * 4. Closes the database connection pool
 * 5. Exits the process
 *
 * Grace period: 30 seconds before forced exit.
 */

import { log } from "./logger";
import { closeRedis } from "@commune/utils/redis";
import { closeSubscriber } from "./pubsub";

const GRACE_PERIOD_MS = 30_000;

/** Tracks whether shutdown is already in progress */
let shuttingDown = false;

/** Registry of cleanup functions added by other modules */
const cleanupFns: Array<{ name: string; fn: () => Promise<void> | void }> = [];

/**
 * Register a cleanup function to run during graceful shutdown.
 * Functions are called in registration order.
 */
export function onShutdown(name: string, fn: () => Promise<void> | void): void {
  cleanupFns.push({ name, fn });
}

/**
 * Perform graceful shutdown.
 * Called by signal handlers; can also be called directly for testing.
 */
export async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    log.warn("Shutdown already in progress, ignoring duplicate signal", {
      signal,
    });
    return;
  }
  shuttingDown = true;

  log.info("Graceful shutdown initiated", { signal });

  // Force exit after grace period
  const forceTimer = setTimeout(() => {
    log.error("Graceful shutdown timed out, forcing exit");
    process.exit(1);
  }, GRACE_PERIOD_MS);
  // Don't let the timer prevent exit
  forceTimer.unref();

  try {
    // Run registered cleanup functions
    for (const { name, fn } of cleanupFns) {
      try {
        await fn();
        log.info("Cleanup task completed", { task: name });
      } catch (err) {
        log.error("Cleanup task failed", { error: err, task: name });
      }
    }

    // Close Redis pub/sub subscriber
    try {
      await closeSubscriber();
      log.info("Redis subscriber closed");
    } catch (err) {
      log.error("Failed to close Redis subscriber", { error: err });
    }

    // Close Redis client
    try {
      await closeRedis();
      log.info("Redis client closed");
    } catch (err) {
      log.error("Failed to close Redis client", { error: err });
    }

    log.info("Graceful shutdown complete");
    process.exit(0);
  } catch (err) {
    log.error("Error during graceful shutdown", { error: err });
    process.exit(1);
  }
}

/**
 * Install signal handlers for graceful shutdown.
 * Call once at startup.
 */
export function installShutdownHandlers(): void {
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  log.info("Shutdown handlers installed (SIGTERM, SIGINT)");
}

/**
 * Returns whether the server is currently shutting down.
 * Useful for health checks and request rejection during drain.
 */
export function isShuttingDown(): boolean {
  return shuttingDown;
}
