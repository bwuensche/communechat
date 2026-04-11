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

const IDLE_CHECK_INTERVAL_MS = 60 * 1000; // Check every 60 seconds

let idleCheckInterval: ReturnType<typeof setInterval> | null = null;

/**
 * Check for idle users and transition them
 */
async function checkAndTransitionIdleUsers(): Promise<void> {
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
  } catch (error) {
    jobLog.error("Error checking idle users", { error });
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
