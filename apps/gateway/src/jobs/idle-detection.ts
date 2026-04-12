// Idle detection background job (F008)
// Periodically checks for users who should transition from online to idle

import {
  checkIdleUsers,
  transitionToIdle,
  getUserServerIds,
  getAllowedPresenceViewerIds,
} from "../modules/presence/service";
import { publishPresenceEvent } from "../platform/pubsub";
import { jobLog } from "../platform/logger";
import type { MetricsCounter, MetricsHistogram } from "@commune/gateway-shared";

const IDLE_CHECK_INTERVAL_MS = 60 * 1000; // Check every 60 seconds

let idleCheckInterval: ReturnType<typeof setInterval> | null = null;

let jobsCompleted: MetricsCounter | null = null;
let jobsFailed: MetricsCounter | null = null;
let jobsDuration: MetricsHistogram | null = null;
export function setJobMetrics(
  completed: MetricsCounter,
  failed: MetricsCounter,
  duration: MetricsHistogram,
) {
  jobsCompleted = completed;
  jobsFailed = failed;
  jobsDuration = duration;
}

/**
 * Check for idle users and transition them
 */
async function checkAndTransitionIdleUsers(): Promise<void> {
  const start = performance.now();
  try {
    const idleUsers = await checkIdleUsers();

    for (const userId of idleUsers) {
      // Transition to idle
      await transitionToIdle(userId);

      // Broadcast to user's servers
      const serverIds = await getUserServerIds(userId);
      if (serverIds.length > 0) {
        const allowedUserIds = await getAllowedPresenceViewerIds(userId);
        await publishPresenceEvent(serverIds, {
          type: "presence:update",
          userId,
          status: "idle",
          allowedUserIds,
        });
      }
    }

    if (idleUsers.length > 0) {
      jobLog.info("Transitioned users to idle", { count: idleUsers.length });
    }
    jobsCompleted?.inc({ type: "idle_detection" });
  } catch (error) {
    jobLog.error("Error checking idle users", { error });
    jobsFailed?.inc({ type: "idle_detection" });
  } finally {
    const duration = (performance.now() - start) / 1000;
    jobsDuration?.observe({ type: "idle_detection" }, duration);
  }
}

/**
 * Start the idle detection background job
 */
export function startIdleDetection(): void {
  if (idleCheckInterval) {
    jobLog.warn("Idle detection already running");
    return;
  }

  jobLog.info("Starting idle detection job");
  idleCheckInterval = setInterval(
    checkAndTransitionIdleUsers,
    IDLE_CHECK_INTERVAL_MS,
  );

  // Run once immediately
  checkAndTransitionIdleUsers();
}

/**
 * Stop the idle detection background job
 */
export function stopIdleDetection(): void {
  if (idleCheckInterval) {
    clearInterval(idleCheckInterval);
    idleCheckInterval = null;
    jobLog.info("Stopped idle detection job");
  }
}
