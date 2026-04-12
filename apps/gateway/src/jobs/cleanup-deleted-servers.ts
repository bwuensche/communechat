// Automated cleanup job for soft-deleted servers

import { db, servers } from "@commune/db";
import { and, isNotNull, lt } from "drizzle-orm";
import { jobLog } from "../platform/logger";
import type { MetricsCounter, MetricsHistogram } from "@commune/gateway-shared";

const DELETION_THRESHOLD_DAYS = 30;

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
 * Hard delete servers that were soft-deleted 30+ days ago
 * Run this as a scheduled job (cron)
 */
export async function cleanupDeletedServers(): Promise<void> {
  const threshold = new Date();
  threshold.setDate(threshold.getDate() - DELETION_THRESHOLD_DAYS);

  const start = performance.now();
  try {
    const result = await db
      .delete(servers)
      .where(
        and(isNotNull(servers.deletedAt), lt(servers.deletedAt, threshold)),
      )
      .returning({ id: servers.id });

    jobLog.info("Removed servers deleted >30 days ago", {
      count: result.length,
    });
    jobsCompleted?.inc({ type: "cleanup_deleted_servers" });
  } catch (error) {
    jobLog.error("Failed to cleanup deleted servers", { error });
    jobsFailed?.inc({ type: "cleanup_deleted_servers" });
  } finally {
    const duration = (performance.now() - start) / 1000;
    jobsDuration?.observe({ type: "cleanup_deleted_servers" }, duration);
  }
}
