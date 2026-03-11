// Audit log business logic (F017)

import { db, auditLogs, users, roles, channels, categories } from "@commune/db";
import { eq, and, desc, lt, inArray } from "drizzle-orm";
import type {
  AuditActionType,
  AuditTargetType,
  AuditLogChanges,
  AuditLogMetadata,
  AuditLogEntryWithActor,
} from "@commune/types";
import {
  checkMembership,
  getUserServerPermissions,
  hasPermission,
} from "../../platform/permissions";
import { publishAuditEvent } from "../../platform/pubsub";

// Limits
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_RETENTION_DAYS = 90;

// Error types
export type AuditErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "SERVER_NOT_FOUND"
  | "INVALID_INPUT"
  | "AUDIT_LOG_NOT_FOUND";

export interface AuditError {
  code: AuditErrorCode;
  message: string;
}

export type AuditResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AuditError };

// Import the permission constant
import { Permissions as PermissionsConst } from "@commune/types";

/**
 * Create an audit log entry
 * Called internally by other services after actions complete
 */
export async function createAuditLog(
  serverId: string,
  actorId: string,
  actionType: AuditActionType,
  options: {
    targetType?: AuditTargetType;
    targetId?: string;
    changes?: AuditLogChanges;
    reason?: string;
    metadata?: AuditLogMetadata;
  } = {},
): Promise<AuditResult<{ id: string }>> {
  try {
    const [entry] = await db
      .insert(auditLogs)
      .values({
        serverId,
        actorId,
        actionType,
        targetType: options.targetType ?? null,
        targetId: options.targetId ?? null,
        changes: options.changes ?? null,
        reason: options.reason ?? null,
        metadata: options.metadata ?? null,
      })
      .returning({ id: auditLogs.id });

    if (!entry) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create audit log" },
      };
    }

    // Fetch full entry for WebSocket broadcast
    const fullEntry = await getAuditLogEntryInternal(entry.id);
    if (fullEntry) {
      await publishAuditEvent(serverId, {
        type: "audit:log_entry",
        serverId,
        entry: fullEntry,
      });
    }

    return { ok: true, value: { id: entry.id } };
  } catch (error) {
    console.error("Failed to create audit log:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to create audit log" },
    };
  }
}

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

    // Get actor info
    const actor = await db.query.users.findFirst({
      where: eq(users.id, entry.actorId),
    });

    // Build base entry with actor (handle deleted actors gracefully)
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
            id: entry.actorId,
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
    console.error("Failed to get audit log entry:", error);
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
        // targetId is the user ID for member targets
        const user = await db.query.users.findFirst({
          where: eq(users.id, targetId),
        });
        return user ? { id: user.id, username: user.username } : null;
      }
      default:
        return { id: targetId };
    }
  } catch (error) {
    console.error("Failed to resolve target:", error);
    return null;
  }
}

/**
 * Batch resolve targets for multiple entries to avoid N+1 queries
 * Groups targets by type and fetches all of each type in a single query
 */
async function resolveTargetsBatch(
  entries: Array<{ targetType: string | null; targetId: string | null }>,
): Promise<Map<string, { id: string; name?: string; username?: string }>> {
  const targetMap = new Map<
    string,
    { id: string; name?: string; username?: string }
  >();

  // Group targets by type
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
    // Batch fetch roles
    if (targetsByType.role?.length) {
      const roleRecords = await db.query.roles.findMany({
        where: inArray(roles.id, targetsByType.role),
      });
      for (const role of roleRecords) {
        targetMap.set(`role:${role.id}`, { id: role.id, name: role.name });
      }
    }

    // Batch fetch channels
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

    // Batch fetch categories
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

    // Batch fetch members (users)
    if (targetsByType.member?.length) {
      const userRecords = await db.query.users.findMany({
        where: inArray(users.id, targetsByType.member),
      });
      for (const user of userRecords) {
        targetMap.set(`member:${user.id}`, {
          id: user.id,
          username: user.username,
        });
      }
    }

    // For unknown types, just add the ID
    for (const [type, ids] of Object.entries(targetsByType)) {
      if (!["role", "channel", "category", "member"].includes(type)) {
        for (const id of ids) {
          targetMap.set(`${type}:${id}`, { id });
        }
      }
    }
  } catch (error) {
    console.error("Failed to batch resolve targets:", error);
  }

  return targetMap;
}

/**
 * Get audit logs for a server (requires VIEW_AUDIT_LOG permission)
 */
export async function getAuditLogs(
  serverId: string,
  userId: string,
  options: {
    limit?: number;
    before?: string; // Cursor (entry ID) for pagination
    actionType?: AuditActionType;
    actorId?: string;
    targetType?: AuditTargetType;
    targetId?: string;
  } = {},
): Promise<
  AuditResult<{ entries: AuditLogEntryWithActor[]; hasMore: boolean }>
> {
  // Check membership
  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return {
      ok: false,
      error: { code: "NOT_MEMBER", message: memberCheck.error.message },
    };
  }

  // Check VIEW_AUDIT_LOG permission
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: { code: "NOT_MEMBER", message: permResult.error.message },
    };
  }

  const { permissions } = permResult.value;

  // Check for VIEW_AUDIT_LOG or ADMINISTRATOR
  if (
    !hasPermission(permissions, PermissionsConst.VIEW_AUDIT_LOG) &&
    !hasPermission(permissions, PermissionsConst.ADMINISTRATOR)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to view audit logs",
      },
    };
  }

  try {
    const limit = Math.min(options.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

    // Build conditions
    const conditions = [eq(auditLogs.serverId, serverId)];

    // Filter by action type
    if (options.actionType) {
      conditions.push(eq(auditLogs.actionType, options.actionType));
    }

    // Filter by actor
    if (options.actorId) {
      conditions.push(eq(auditLogs.actorId, options.actorId));
    }

    // Filter by target type
    if (options.targetType) {
      conditions.push(eq(auditLogs.targetType, options.targetType));
    }

    // Filter by target ID
    if (options.targetId) {
      conditions.push(eq(auditLogs.targetId, options.targetId));
    }

    // Cursor-based pagination (get entries before cursor)
    if (options.before) {
      const cursorEntry = await db.query.auditLogs.findFirst({
        where: eq(auditLogs.id, options.before),
      });
      if (cursorEntry) {
        conditions.push(lt(auditLogs.createdAt, cursorEntry.createdAt));
      }
    }

    // Query entries
    const entries = await db.query.auditLogs.findMany({
      where: and(...conditions),
      orderBy: [desc(auditLogs.createdAt)],
      limit: limit + 1, // Fetch one extra to check if there are more
    });

    const hasMore = entries.length > limit;
    const resultEntries = entries.slice(0, limit);

    // Batch fetch all actors
    const actorIds = [...new Set(resultEntries.map((e) => e.actorId))];
    const actors =
      actorIds.length > 0
        ? await db.query.users.findMany({
            where: inArray(users.id, actorIds),
          })
        : [];
    const actorMap = new Map(actors.map((a) => [a.id, a]));

    // Batch fetch all targets (fixes N+1 query issue)
    const targetMap = await resolveTargetsBatch(resultEntries);

    // Build result with actor and target details
    const entriesWithActors: AuditLogEntryWithActor[] = [];

    for (const entry of resultEntries) {
      const actor = actorMap.get(entry.actorId);

      // Include entry even if actor was deleted (fixes deleted actor handling)
      // Database uses SET NULL on user delete, but we still have the actorId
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
              id: entry.actorId,
              username: "[Deleted User]",
              displayName: "Deleted User",
              avatarUrl: null,
            },
      };

      // Get target info from batch-loaded map
      if (entry.targetType && entry.targetId) {
        const target = targetMap.get(`${entry.targetType}:${entry.targetId}`);
        if (target) {
          result.target = target;
        }
      }

      entriesWithActors.push(result);
    }

    return { ok: true, value: { entries: entriesWithActors, hasMore } };
  } catch (error) {
    console.error("Failed to get audit logs:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch audit logs" },
    };
  }
}

/**
 * Get a single audit log entry by ID (with permission check)
 */
export async function getAuditLogEntry(
  entryId: string,
  userId: string,
): Promise<AuditResult<AuditLogEntryWithActor>> {
  try {
    // First get the entry to find the server
    const entry = await db.query.auditLogs.findFirst({
      where: eq(auditLogs.id, entryId),
    });

    if (!entry) {
      return {
        ok: false,
        error: {
          code: "AUDIT_LOG_NOT_FOUND",
          message: "Audit log entry not found",
        },
      };
    }

    // Check membership and permissions
    const memberCheck = await checkMembership(userId, entry.serverId);
    if (!memberCheck.ok) {
      return {
        ok: false,
        error: { code: "NOT_MEMBER", message: memberCheck.error.message },
      };
    }

    const permResult = await getUserServerPermissions(userId, entry.serverId);
    if (!permResult.ok) {
      return {
        ok: false,
        error: { code: "NOT_MEMBER", message: permResult.error.message },
      };
    }

    const { permissions } = permResult.value;

    if (
      !hasPermission(permissions, PermissionsConst.VIEW_AUDIT_LOG) &&
      !hasPermission(permissions, PermissionsConst.ADMINISTRATOR)
    ) {
      return {
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to view audit logs",
        },
      };
    }

    // Get full entry
    const fullEntry = await getAuditLogEntryInternal(entryId);
    if (!fullEntry) {
      return {
        ok: false,
        error: {
          code: "AUDIT_LOG_NOT_FOUND",
          message: "Audit log entry not found",
        },
      };
    }

    return { ok: true, value: fullEntry };
  } catch (error) {
    console.error("Failed to get audit log entry:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to fetch audit log entry",
      },
    };
  }
}

/**
 * Cleanup old audit logs (background job)
 * Deletes entries older than the retention period
 * Returns the count of deleted entries
 */
export async function cleanupOldAuditLogs(
  retentionDays: number = DEFAULT_RETENTION_DAYS,
): Promise<number> {
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

    const result = await db
      .delete(auditLogs)
      .where(lt(auditLogs.createdAt, cutoffDate))
      .returning({ id: auditLogs.id });

    return result.length;
  } catch (error) {
    console.error("Failed to cleanup old audit logs:", error);
    return 0;
  }
}

// =============================================================================
// Helper functions for capturing changes
// =============================================================================

/**
 * Capture role changes for audit log
 */
export function captureRoleChanges(
  before: {
    name: string;
    color: string | null;
    permissions: bigint;
    position: number;
  } | null,
  after: {
    name: string;
    color: string | null;
    permissions: bigint;
    position: number;
  } | null,
): AuditLogChanges {
  const changes: AuditLogChanges = {};

  if (before) {
    changes.before = {
      name: before.name,
      color: before.color,
      permissions: before.permissions.toString(),
      position: before.position,
    };
  }

  if (after) {
    changes.after = {
      name: after.name,
      color: after.color,
      permissions: after.permissions.toString(),
      position: after.position,
    };
  }

  return changes;
}

/**
 * Capture member changes for audit log
 */
export function captureMemberChanges(
  before: { roleIds: string[]; nickname: string | null } | null,
  after: { roleIds: string[]; nickname: string | null } | null,
): AuditLogChanges {
  const changes: AuditLogChanges = {};

  if (before) {
    changes.before = {
      roleIds: before.roleIds,
      nickname: before.nickname,
    };
  }

  if (after) {
    changes.after = {
      roleIds: after.roleIds,
      nickname: after.nickname,
    };
  }

  return changes;
}

/**
 * Capture channel changes for audit log
 */
export function captureChannelChanges(
  before: { name: string; topic: string | null; position: number } | null,
  after: { name: string; topic: string | null; position: number } | null,
): AuditLogChanges {
  const changes: AuditLogChanges = {};

  if (before) {
    changes.before = {
      name: before.name,
      topic: before.topic,
      position: before.position,
    };
  }

  if (after) {
    changes.after = {
      name: after.name,
      topic: after.topic,
      position: after.position,
    };
  }

  return changes;
}

/**
 * Capture server changes for audit log
 */
export function captureServerChanges(
  before: { name: string; description: string | null; iconUrl: string | null },
  after: {
    name?: string;
    description?: string | null;
    iconUrl?: string | null;
  },
): AuditLogChanges {
  return {
    before: {
      name: before.name,
      description: before.description,
      iconUrl: before.iconUrl,
    },
    after: {
      name: after.name ?? before.name,
      description:
        after.description !== undefined
          ? after.description
          : before.description,
      iconUrl: after.iconUrl !== undefined ? after.iconUrl : before.iconUrl,
    },
  };
}

/**
 * Capture category changes for audit log
 */
export function captureCategoryChanges(
  before: { name: string; position: number } | null,
  after: { name: string; position: number } | null,
): AuditLogChanges {
  const changes: AuditLogChanges = {};

  if (before) {
    changes.before = {
      name: before.name,
      position: before.position,
    };
  }

  if (after) {
    changes.after = {
      name: after.name,
      position: after.position,
    };
  }

  return changes;
}
