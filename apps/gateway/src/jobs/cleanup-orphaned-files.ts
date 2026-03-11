// Periodic cleanup of file attachments on soft-deleted messages

import { db, files, messages, isNotNull, eq, inArray } from "@commune/db";
import { deleteFile as deleteFromS3 } from "../platform/s3";

const BATCH_SIZE = 100;

/**
 * Find and delete files attached to soft-deleted messages.
 * Catches any files missed by the fire-and-forget cleanup
 * (e.g. due to crashes or race conditions).
 */
export async function cleanupOrphanedFiles(): Promise<void> {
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

    if (orphanedFiles.length === 0) return;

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

    console.log(
      `[FileCleanup] Backfill: deleted ${orphanedFiles.length} orphaned files`,
    );
  } catch (error) {
    console.error("[FileCleanup] Backfill failed:", error);
  }
}
