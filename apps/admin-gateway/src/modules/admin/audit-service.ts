// Audit log business logic (F017) — admin-gateway copy
// Only includes functions used by admin audit routes

import {
  db,
  auditLogs,
  actors,
  roles,
  channels,
  categories,
} from "@commune/db";
import { eq, and, desc, lt, inArray } from "drizzle-orm";
import type {
  AuditActionType,
  AuditTargetType,
  AuditLogChanges,
  AuditLogMetadata,
  AuditLogEntryWithActor,
} from "@commune/types";
import { type Result, ok, err } from "@commune/gateway-shared";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "admin-gateway", "admin"]);

// Limits
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;

// Error types
export type AuditErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "SERVER_NOT_FOUND"
  | "INVALID_INPUT"
  | "AUDIT_LOG_NOT_FOUND";

export type AuditResult<T> = Result<T, AuditErrorCode>;

/**
 * Get a single audit log entry by ID (internal use, no permission check)
 */
async function getAuditLogEntryInternal(
  entryId: string,
): Promise<AuditLogEntryWithActor | null> {
  try {
    const entry = await db.query.auditLogs.findFirst({
      where: eq(auditLogs.id, entryId),
    });

    if (!entry) return null;

    // Get actor info (actorId may be null for deleted users)
    const actor = entry.actorId
      ? await db.query.users.findFirst({
          where: eq(actors.id, entry.actorId),
        })
      : undefined;

    const result: AuditLogEntryWithActor = {
      id: entry.id,
      serverId: entry.serverId,
      actorId: entry.actorId,
      actionType: entry.actionType as AuditActionType,
      targetType: entry.targetType as AuditTargetType | null,
      targetId: entry.targetId,
      changes: entry.changes as AuditLogChanges | null,
      reason: entry.reason,
      metadata: entry.metadata as AuditLogMetadata | null,
      createdAt: entry.createdAt,
      actor: actor
        ? {
            id: actor.id,
            username: actor.username,
            displayName: actor.displayName,
            avatarUrl: actor.avatarUrl,
          }
        : {
            id: entry.actorId ?? "[deleted]",
            username: "[Deleted User]",
            displayName: "Deleted User",
            avatarUrl: null,
          },
    };

    // Get target info if applicable
    if (entry.targetType && entry.targetId) {
      const target = await resolveTarget(
        entry.targetType as AuditTargetType,
        entry.targetId,
      );
      if (target) {
        result.target = target;
      }
    }

    return result;
  } catch (error) {
    log.error("Failed to get audit log entry", { error });
    return null;
  }
}

/**
 * Resolve target details based on target type (single target)
 */
async function resolveTarget(
  targetType: AuditTargetType,
  targetId: string,
): Promise<{ id: string; name?: string; username?: string } | null> {
  try {
    switch (targetType) {
      case "role": {
        const role = await db.query.roles.findFirst({
          where: eq(roles.id, targetId),
        });
        return role ? { id: role.id, name: role.name } : null;
      }
      case "channel": {
        const channel = await db.query.channels.findFirst({
          where: eq(channels.id, targetId),
        });
        return channel ? { id: channel.id, name: channel.name } : null;
      }
      case "category": {
        const category = await db.query.categories.findFirst({
          where: eq(categories.id, targetId),
        });
        return category ? { id: category.id, name: category.name } : null;
      }
      case "member": {
        const user = await db.query.users.findFirst({
          where: eq(actors.id, targetId),
        });
        return user ? { id: user.id, username: user.username } : null;
      }
      default:
        return { id: targetId };
    }
  } catch (error) {
    log.error("Failed to resolve target", { error });
    return null;
  }
}

/**
 * Batch resolve targets for multiple entries to avoid N+1 queries
 */
async function resolveTargetsBatch(
  entries: Array<{ targetType: string | null; targetId: string | null }>,
): Promise<Map<string, { id: string; name?: string; username?: string }>> {
  const targetMap = new Map<
    string,
    { id: string; name?: string; username?: string }
  >();

  const targetsByType: Record<string, string[]> = {};
  for (const entry of entries) {
    if (entry.targetType && entry.targetId) {
      if (!targetsByType[entry.targetType]) {
        targetsByType[entry.targetType] = [];
      }
      if (!targetsByType[entry.targetType]!.includes(entry.targetId)) {
        targetsByType[entry.targetType]!.push(entry.targetId);
      }
    }
  }

  try {
    if (targetsByType.role?.length) {
      const roleRecords = await db.query.roles.findMany({
        where: inArray(roles.id, targetsByType.role),
      });
      for (const role of roleRecords) {
        targetMap.set(`role:${role.id}`, { id: role.id, name: role.name });
      }
    }

    if (targetsByType.channel?.length) {
      const channelRecords = await db.query.channels.findMany({
        where: inArray(channels.id, targetsByType.channel),
      });
      for (const channel of channelRecords) {
        targetMap.set(`channel:${channel.id}`, {
          id: channel.id,
          name: channel.name,
        });
      }
    }

    if (targetsByType.category?.length) {
      const categoryRecords = await db.query.categories.findMany({
        where: inArray(categories.id, targetsByType.category),
      });
      for (const category of categoryRecords) {
        targetMap.set(`category:${category.id}`, {
          id: category.id,
          name: category.name,
        });
      }
    }

    if (targetsByType.member?.length) {
      const userRecords = await db.query.users.findMany({
        where: inArray(actors.id, targetsByType.member),
      });
      for (const user of userRecords) {
        targetMap.set(`member:${user.id}`, {
          id: user.id,
          username: user.username,
        });
      }
    }

    for (const [type, ids] of Object.entries(targetsByType)) {
      if (!["role", "channel", "category", "member"].includes(type)) {
        for (const id of ids) {
          targetMap.set(`${type}:${id}`, { id });
        }
      }
    }
  } catch (error) {
    log.error("Failed to batch resolve targets", { error });
  }

  return targetMap;
}

/**
 * Get audit logs for a server (admin-gateway: no permission check, admin already verified)
 */
export async function getAuditLogs(
  serverId: string,
  _userId: string,
  options: {
    limit?: number;
    before?: string;
    actionType?: AuditActionType;
    actorId?: string;
    targetType?: AuditTargetType;
    targetId?: string;
  } = {},
): Promise<
  AuditResult<{ entries: AuditLogEntryWithActor[]; hasMore: boolean }>
> {
  try {
    const limit = Math.min(options.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

    const conditions = [eq(auditLogs.serverId, serverId)];

    if (options.actionType) {
      conditions.push(eq(auditLogs.actionType, options.actionType));
    }
    if (options.actorId) {
      conditions.push(eq(auditLogs.actorId, options.actorId));
    }
    if (options.targetType) {
      conditions.push(eq(auditLogs.targetType, options.targetType));
    }
    if (options.targetId) {
      conditions.push(eq(auditLogs.targetId, options.targetId));
    }

    if (options.before) {
      const cursorEntry = await db.query.auditLogs.findFirst({
        where: eq(auditLogs.id, options.before),
      });
      if (cursorEntry) {
        conditions.push(lt(auditLogs.createdAt, cursorEntry.createdAt));
      }
    }

    const entries = await db.query.auditLogs.findMany({
      where: and(...conditions),
      orderBy: [desc(auditLogs.createdAt)],
      limit: limit + 1,
    });

    const hasMore = entries.length > limit;
    const resultEntries = entries.slice(0, limit);

    // Batch fetch all actors (filter out null actorIds from deleted users)
    const actorIds = [
      ...new Set(resultEntries.map((e) => e.actorId).filter(Boolean)),
    ] as string[];
    const actorRecords =
      actorIds.length > 0
        ? await db.query.users.findMany({
            where: inArray(actors.id, actorIds),
          })
        : [];
    const actorMap = new Map(actorRecords.map((a) => [a.id, a]));

    // Batch fetch all targets
    const targetMap = await resolveTargetsBatch(resultEntries);

    const entriesWithActors: AuditLogEntryWithActor[] = [];

    for (const entry of resultEntries) {
      const actor = entry.actorId ? actorMap.get(entry.actorId) : undefined;

      const result: AuditLogEntryWithActor = {
        id: entry.id,
        serverId: entry.serverId,
        actorId: entry.actorId,
        actionType: entry.actionType as AuditActionType,
        targetType: entry.targetType as AuditTargetType | null,
        targetId: entry.targetId,
        changes: entry.changes as AuditLogChanges | null,
        reason: entry.reason,
        metadata: entry.metadata as AuditLogMetadata | null,
        createdAt: entry.createdAt,
        actor: actor
          ? {
              id: actor.id,
              username: actor.username,
              displayName: actor.displayName,
              avatarUrl: actor.avatarUrl,
            }
          : {
              id: entry.actorId ?? "[deleted]",
              username: "[Deleted User]",
              displayName: "Deleted User",
              avatarUrl: null,
            },
      };

      if (entry.targetType && entry.targetId) {
        const target = targetMap.get(`${entry.targetType}:${entry.targetId}`);
        if (target) {
          result.target = target;
        }
      }

      entriesWithActors.push(result);
    }

    return ok({ entries: entriesWithActors, hasMore });
  } catch (error) {
    log.error("Failed to get audit logs", { error });
    return err("INVALID_INPUT", "Failed to fetch audit logs");
  }
}

/**
 * Get a single audit log entry by ID (admin-gateway: no permission check)
 */
export async function getAuditLogEntry(
  entryId: string,
  _userId: string,
): Promise<AuditResult<AuditLogEntryWithActor>> {
  try {
    const fullEntry = await getAuditLogEntryInternal(entryId);
    if (!fullEntry) {
      return err("AUDIT_LOG_NOT_FOUND", "Audit log entry not found");
    }

    return ok(fullEntry);
  } catch (error) {
    log.error("Failed to get audit log entry", { error });
    return err("INVALID_INPUT", "Failed to fetch audit log entry");
  }
}
