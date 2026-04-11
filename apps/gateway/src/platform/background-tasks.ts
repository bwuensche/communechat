/**
 * Utility for logging errors from fire-and-forget background operations.
 *
 * Many gateway operations (embedding queue, agent status, pub/sub) are
 * intentionally fire-and-forget. Previously these used `.catch(() => {})`,
 * silently swallowing all errors. This utility ensures failures are logged
 * with task context while keeping the fire-and-forget pattern.
 */

import { backgroundLog } from "./logger";

/**
 * Returns a catch handler that logs the error with the given task name.
 *
 * Usage:
 * ```ts
 * embeddingService.queueEmbedding("message", id)
 *   .catch(logBackgroundError("embedding-queue"));
 * ```
 */
export function logBackgroundError(task: string) {
  return (err: unknown) => {
    backgroundLog.error("Background task failed", { error: err, task });
  };
}
