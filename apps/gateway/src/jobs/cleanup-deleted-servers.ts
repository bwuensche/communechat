// Automated cleanup job for soft-deleted servers

import { db, servers } from "@commune/db";
import { and, isNotNull, lt } from "drizzle-orm";
import { jobLog } from "../platform/logger";

const DELETION_THRESHOLD_DAYS = 30;

/**
 * Hard delete servers that were soft-deleted 30+ days ago
 * Run this as a scheduled job (cron)
 */
export async function cleanupDeletedServers(): Promise<void> {
  const threshold = new Date();
  threshold.setDate(threshold.getDate() - DELETION_THRESHOLD_DAYS);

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
  } catch (error) {
    jobLog.error("Failed to cleanup deleted servers", { error });
  }
}
