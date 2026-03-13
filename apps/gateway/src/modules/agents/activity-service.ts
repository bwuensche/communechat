// Activity service for agent activity event feed (F045c)

import { db, activityEvents } from "@commune/db";
import { eq, and, lt, desc, sql } from "drizzle-orm";
import type { ActivityEvent } from "@commune/types";
import { type Result, ok, err } from "../../platform/result";

/**
 * Record an activity event for an agent in a server.
 */
export async function recordActivity(
  userId: string,
  serverId: string,
  eventType: string,
  description?: string,
  metadata?: Record<string, unknown>,
): Promise<Result<ActivityEvent>> {
  const [row] = await db
    .insert(activityEvents)
    .values({
      userId,
      serverId,
      eventType,
      description: description ?? null,
      metadata: metadata ?? null,
    })
    .returning();

  if (!row) {
    return err("INSERT_FAILED", "Failed to insert activity event");
  }

  return ok({
    id: row.id,
    userId: row.userId,
    serverId: row.serverId,
    eventType: row.eventType,
    description: row.description,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  });
}

/**
 * Get activity feed with optional filters.
 */
export async function getActivityFeed(options: {
  serverId?: string;
  userId?: string;
  limit?: number;
  before?: string;
}): Promise<{ events: ActivityEvent[]; hasMore: boolean }> {
  const limit = Math.min(options.limit ?? 50, 100);

  const conditions = [];
  if (options.serverId) {
    conditions.push(eq(activityEvents.serverId, options.serverId));
  }
  if (options.userId) {
    conditions.push(eq(activityEvents.userId, options.userId));
  }
  if (options.before) {
    conditions.push(lt(activityEvents.createdAt, new Date(options.before)));
  }

  const rows = await db
    .select()
    .from(activityEvents)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(activityEvents.createdAt))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const events: ActivityEvent[] = rows.slice(0, limit).map((row) => ({
    id: row.id,
    userId: row.userId,
    serverId: row.serverId,
    eventType: row.eventType,
    description: row.description,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  }));

  return { events, hasMore };
}

/**
 * Delete activity events older than the specified number of days.
 * Returns the count of deleted rows.
 */
export async function cleanupOldEvents(days: number): Promise<number> {
  const result = await db
    .delete(activityEvents)
    .where(
      lt(
        activityEvents.createdAt,
        sql`NOW() - INTERVAL '${sql.raw(String(days))} days'`,
      ),
    )
    .returning({ id: activityEvents.id });

  return result.length;
}
