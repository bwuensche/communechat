// Periodic cleanup of file attachments on soft-deleted messages

import { db, files, messages, isNotNull, eq, inArray } from "@commune/db";
import { deleteFile as deleteFromS3 } from "../platform/s3";
import { jobLog } from "../platform/logger";
import type { JobMetricsHandles } from "@commune/gateway-shared";

const BATCH_SIZE = 100;

let jm: JobMetricsHandles | null = null;
export function setJobMetrics(m: JobMetricsHandles) {
  jm = m;
}

/**
 * Find and delete files attached to soft-deleted messages.
 * Catches any files missed by the fire-and-forget cleanup
 * (e.g. due to crashes or race conditions).
 */
export async function cleanupOrphanedFiles(): Promise<void> {
  const start = performance.now();
  try {
    // Find files whose parent message has been soft-deleted
    const orphanedFiles = await db
      .select({
        id: files.id,
        s3Key: files.s3Key,
        thumbnailKey: files.thumbnailKey,
      })
      .from(files)
      .innerJoin(messages, eq(files.messageId, messages.id))
      .where(isNotNull(messages.deletedAt))
      .limit(BATCH_SIZE);

    if (orphanedFiles.length === 0) {
      jm?.completed.inc({ type: "cleanup_orphaned_files" });
      return;
    }

    // Delete S3 objects
    for (const file of orphanedFiles) {
      await deleteFromS3(file.s3Key);
      if (file.thumbnailKey) {
        await deleteFromS3(file.thumbnailKey);
      }
    }

    // Hard-delete DB records
    const fileIds = orphanedFiles.map((f) => f.id);
    await db.delete(files).where(inArray(files.id, fileIds));

    jobLog.info("Backfill: deleted orphaned files", {
      count: orphanedFiles.length,
    });
    jm?.completed.inc({ type: "cleanup_orphaned_files" });
  } catch (error) {
    jobLog.error("Backfill failed", { error });
    jm?.failed.inc({ type: "cleanup_orphaned_files" });
  } finally {
    const duration = (performance.now() - start) / 1000;
    jm?.duration.observe({ type: "cleanup_orphaned_files" }, duration);
  }
}
