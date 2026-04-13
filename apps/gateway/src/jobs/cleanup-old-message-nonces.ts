// F062: Automated cleanup of old message_nonces rows.
//
// The message_nonces table grows monotonically with every client-sent nonce.
// Realistic retry windows are minutes — a 7-day retention is extremely
// generous and keeps the table bounded. The cleanup job also drops orphaned
// nonce rows whose referenced message has been hard-deleted; soft-deletes
// preserve the row so retries still dedupe correctly.
//
// Follows the cleanupOldAuditLogs / cleanupDeletedServers pattern: exported
// function is called once on startup and on a daily setInterval from
// `apps/gateway/src/index.ts`.

import { db, messageNonces } from "@commune/db";
import { lt, sql } from "drizzle-orm";
import { jobLog } from "../platform/logger";
import type { JobMetricsHandles } from "@commune/gateway-shared";

export const DEFAULT_NONCE_RETENTION_DAYS = 7;

let jm: JobMetricsHandles | null = null;
export function setJobMetrics(m: JobMetricsHandles): void {
  jm = m;
}

/**
 * Delete `message_nonces` rows older than `retentionDays` days. Returns the
 * number of rows deleted. Rejects `retentionDays < 1` to avoid accidentally
 * wiping the whole table from a misconfigured call site.
 *
 * This is the primary TTL sweep. Orphan cleanup (rows whose `message_id` no
 * longer exists in `messages`/`dm_messages` because the message was hard-
 * deleted) runs as a secondary pass — see `cleanupOrphanedMessageNonces`.
 */
export async function cleanupOldMessageNonces(
  retentionDays: number = DEFAULT_NONCE_RETENTION_DAYS,
): Promise<number> {
  if (retentionDays < 1) {
    jobLog.error(
      "cleanupOldMessageNonces: retentionDays must be >= 1, refusing to run",
      { retentionDays },
    );
    return 0;
  }

  const threshold = new Date();
  threshold.setDate(threshold.getDate() - retentionDays);

  const start = performance.now();
  try {
    const result = await db
      .delete(messageNonces)
      .where(lt(messageNonces.createdAt, threshold))
      .returning({ id: messageNonces.id });

    const deleted = result.length;
    if (deleted > 0) {
      jobLog.info("Message nonces TTL cleanup completed", {
        deleted,
        retentionDays,
      });
    }
    jm?.completed.inc({ type: "cleanup_old_message_nonces" });
    return deleted;
  } catch (error) {
    jobLog.error("Failed to run message nonces TTL cleanup", { error });
    jm?.failed.inc({ type: "cleanup_old_message_nonces" });
    return 0;
  } finally {
    const duration = (performance.now() - start) / 1000;
    jm?.duration.observe({ type: "cleanup_old_message_nonces" }, duration);
  }
}

/**
 * Delete `message_nonces` rows whose `message_id` no longer exists in either
 * `messages` or `dm_messages`. Because `message_id` is polymorphic it can't
 * be a foreign key — this orphan sweep is the substitute cleanup mechanism.
 *
 * Soft-deleted messages are NOT considered orphans: the row is still there,
 * and a retry of the original POST should still dedupe to the soft-deleted
 * message (we don't want the retry to create a new row just because the
 * original was deleted). Only HARD deletes orphan a nonce row.
 *
 * This runs in the same job pass as `cleanupOldMessageNonces` — see the
 * call site in `apps/gateway/src/index.ts`.
 */
export async function cleanupOrphanedMessageNonces(): Promise<number> {
  const start = performance.now();
  try {
    // Per scope_type, find nonce rows whose message_id is not present in the
    // corresponding messages table. The three sweeps are independent and run
    // in parallel — each one hits a different scope_type partition via the
    // unique index and then a NOT EXISTS subquery into the appropriate
    // messages table. Raw SQL because drizzle's query builder doesn't
    // compose NOT EXISTS as cleanly for the polymorphic target.
    const [channelOrphans, threadOrphans, dmOrphans] = await Promise.all([
      db.execute(sql`
        DELETE FROM message_nonces
        WHERE scope_type = 'channel'
          AND NOT EXISTS (
            SELECT 1 FROM messages WHERE messages.id = message_nonces.message_id
          )
        RETURNING id
      `),
      db.execute(sql`
        DELETE FROM message_nonces
        WHERE scope_type = 'thread'
          AND NOT EXISTS (
            SELECT 1 FROM messages WHERE messages.id = message_nonces.message_id
          )
        RETURNING id
      `),
      db.execute(sql`
        DELETE FROM message_nonces
        WHERE scope_type = 'dm'
          AND NOT EXISTS (
            SELECT 1 FROM dm_messages WHERE dm_messages.id = message_nonces.message_id
          )
        RETURNING id
      `),
    ]);

    const deleted =
      (channelOrphans as unknown as { length?: number }).length ?? 0;
    const threadDeleted =
      (threadOrphans as unknown as { length?: number }).length ?? 0;
    const dmDeleted = (dmOrphans as unknown as { length?: number }).length ?? 0;
    const total = deleted + threadDeleted + dmDeleted;

    if (total > 0) {
      jobLog.info("Message nonces orphan sweep completed", {
        channelOrphans: deleted,
        threadOrphans: threadDeleted,
        dmOrphans: dmDeleted,
      });
    }
    jm?.completed.inc({ type: "cleanup_orphaned_message_nonces" });
    return total;
  } catch (error) {
    jobLog.error("Failed to run message nonces orphan sweep", { error });
    jm?.failed.inc({ type: "cleanup_orphaned_message_nonces" });
    return 0;
  } finally {
    const duration = (performance.now() - start) / 1000;
    jm?.duration.observe({ type: "cleanup_orphaned_message_nonces" }, duration);
  }
}
