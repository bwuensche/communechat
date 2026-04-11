import { db, auditLogs, roles, users, channels, categories } from "@commune/db";
import {
  type AuditActionType,
  type AuditLogChanges,
  type AuditLogEntryWithActor,
  type AuditLogMetadata,
  type AuditTargetType,
  Permissions,
} from "@commune/types";
import { eq, and, desc, lt, inArray } from "drizzle-orm";
import { publishAuditEvent } from "../../platform/pubsub";
import { getUserServerPermissions } from "../../platform/permissions";
import { hasPermission } from "@commune/permissions";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "audit"]);

type SerializableRecord = Record<string, unknown>;

interface CreateAuditLogOptions {
  targetType?: AuditTargetType | null;
  targetId?: string | null;
  changes?: AuditLogChanges | null;
  reason?: string | null;
  metadata?: AuditLogMetadata | null;
}

interface RoleAuditSnapshot {
  name: string;
  color: string | null;
  permissions: bigint;
  position: number;
}

interface MemberAuditSnapshot {
  roleIds: string[];
  nickname: string | null;
}

function toSerializable(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((entry) => toSerializable(entry));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as SerializableRecord).map(([key, entry]) => [
        key,
        toSerializable(entry),
      ]),
    );
  }

  return value;
}

function normalizeRecord(
  value: object | null | undefined,
): SerializableRecord | undefined {
  if (!value) {
    return undefined;
  }

  return toSerializable(value) as SerializableRecord;
}

function normalizeChanges(
  changes: AuditLogChanges | null | undefined,
): AuditLogChanges | undefined {
  if (!changes) {
    return undefined;
  }

  const before = normalizeRecord(changes.before);
  const after = normalizeRecord(changes.after);

  if (!before && !after) {
    return undefined;
  }

  const normalized: AuditLogChanges = {};
  if (before) {
    normalized.before = before;
  }
  if (after) {
    normalized.after = after;
  }

  return normalized;
}

function normalizeMetadata(
  metadata: AuditLogMetadata | null | undefined,
): AuditLogMetadata | undefined {
  if (!metadata) {
    return undefined;
  }

  const normalized: AuditLogMetadata = {};
  if (metadata.ip) {
    normalized.ip = metadata.ip;
  }
  if (metadata.userAgent) {
    normalized.userAgent = metadata.userAgent;
  }
  if (metadata.extra) {
    normalized.extra = normalizeRecord(metadata.extra) || {};
  }

  return normalized;
}

async function getActor(actorId: string) {
  const actor = await db.query.users.findFirst({
    where: eq(users.id, actorId),
    columns: {
      id: true,
      username: true,
      displayName: true,
      avatarUrl: true,
    },
  });

  return (
    actor || {
      id: actorId,
      username: "unknown",
      displayName: null,
      avatarUrl: null,
    }
  );
}

async function getTarget(
  targetType: AuditTargetType | null | undefined,
  targetId: string | null | undefined,
) {
  if (!targetType || !targetId) {
    return undefined;
  }

  if (targetType === "role") {
    const role = await db.query.roles.findFirst({
      where: eq(roles.id, targetId),
      columns: {
        id: true,
        name: true,
      },
    });

    return role ? { id: role.id, name: role.name } : undefined;
  }

  if (targetType === "member") {
    const user = await db.query.users.findFirst({
      where: eq(users.id, targetId),
      columns: {
        id: true,
        username: true,
      },
    });

    return user ? { id: user.id, username: user.username } : undefined;
  }

  return undefined;
}

export async function createAuditLog(
  serverId: string,
  actorId: string,
  actionType: AuditActionType,
  options: CreateAuditLogOptions = {},
): Promise<void> {
  const changes = normalizeChanges(options.changes);
  const metadata = normalizeMetadata(options.metadata);

  const [entry] = await db
    .insert(auditLogs)
    .values({
      serverId,
      actorId,
      actionType,
      targetType: options.targetType ?? null,
      targetId: options.targetId ?? null,
      changes,
      reason: options.reason ?? null,
      metadata,
      createdAt: new Date(),
    })
    .returning();

  if (!entry) {
    return;
  }

  try {
    const [actor, target] = await Promise.all([
      getActor(actorId),
      getTarget(options.targetType, options.targetId),
    ]);

    await publishAuditEvent(serverId, {
      type: "audit:log_entry",
      serverId,
      entry: {
        id: entry.id,
        serverId: entry.serverId,
        actorId, // Use the function param (guaranteed non-null), not entry.actorId (nullable in Drizzle)
        actionType: entry.actionType,
        targetType: entry.targetType,
        targetId: entry.targetId,
        changes: entry.changes,
        reason: entry.reason,
        metadata: entry.metadata,
        createdAt: entry.createdAt,
        actor,
        ...(target ? { target } : {}),
      },
    });
  } catch (error) {
    log.error("Failed to publish audit log event", { error });
  }
}

export function captureRoleChanges(
  before: RoleAuditSnapshot | null,
  after: RoleAuditSnapshot | null,
): AuditLogChanges {
  return {
    ...(before ? { before: normalizeRecord(before)! } : {}),
    ...(after ? { after: normalizeRecord(after)! } : {}),
  };
}

export function captureMemberChanges(
  before: MemberAuditSnapshot | null,
  after: MemberAuditSnapshot | null,
): AuditLogChanges {
  return {
    ...(before ? { before: normalizeRecord(before)! } : {}),
    ...(after ? { after: normalizeRecord(after)! } : {}),
  };
}

export function captureChannelChanges(
  before: { name: string; topic: string | null; position: number } | null,
  after: { name: string; topic: string | null; position: number } | null,
): AuditLogChanges {
  return {
    ...(before ? { before: normalizeRecord(before)! } : {}),
    ...(after ? { after: normalizeRecord(after)! } : {}),
  };
}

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

export function captureCategoryChanges(
  before: { name: string; position: number } | null,
  after: { name: string; position: number } | null,
): AuditLogChanges {
  return {
    ...(before ? { before: normalizeRecord(before)! } : {}),
    ...(after ? { after: normalizeRecord(after)! } : {}),
  };
}

const DEFAULT_RETENTION_DAYS = 90;

/**
 * Cleanup old audit logs (background job)
 * Deletes entries older than the retention period
 */
export async function cleanupOldAuditLogs(
  retentionDays: number = DEFAULT_RETENTION_DAYS,
): Promise<number> {
  if (retentionDays < 1) {
    log.error(
      "cleanupOldAuditLogs: retentionDays must be >= 1, refusing to run",
    );
    return 0;
  }
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

    const result = await db
      .delete(auditLogs)
      .where(lt(auditLogs.createdAt, cutoffDate))
      .returning({ id: auditLogs.id });

    return result.length;
  } catch (error) {
    log.error("Failed to cleanup old audit logs", { error });
    return 0;
  }
}

// ============================================================================
// Query Functions — server-scoped audit log access with permission checks
// ============================================================================

export type AuditErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "INVALID_INPUT"
  | "AUDIT_LOG_NOT_FOUND";

export type AuditResult<T> = Result<T, AuditErrorCode>;

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;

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
        where: inArray(users.id, targetsByType.member),
      });
      for (const user of userRecords) {
        targetMap.set(`member:${user.id}`, {
          id: user.id,
          username: user.username,
        });
      }
    }
  } catch (error) {
    log.error("Failed to batch resolve targets", { error });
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
    before?: string;
    actionType?: AuditActionType;
    actorId?: string;
    targetType?: AuditTargetType;
    targetId?: string;
  } = {},
): Promise<
  AuditResult<{ entries: AuditLogEntryWithActor[]; hasMore: boolean }>
> {
  // Check VIEW_AUDIT_LOG permission
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) {
    return err(
      permResult.error.code as AuditErrorCode,
      permResult.error.message,
    );
  }
  if (
    !hasPermission(permResult.value.permissions, Permissions.VIEW_AUDIT_LOG)
  ) {
    return err("PERMISSION_DENIED", "Missing VIEW_AUDIT_LOG permission");
  }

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
            where: inArray(users.id, actorIds),
          })
        : [];
    const actorMap = new Map(actorRecords.map((a) => [a.id, a]));

    // Batch fetch all targets
    const targetMap = await resolveTargetsBatch(resultEntries);

    const entriesWithActors: AuditLogEntryWithActor[] = resultEntries.map(
      (entry) => {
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

        return result;
      },
    );

    return ok({ entries: entriesWithActors, hasMore });
  } catch (error) {
    log.error("Failed to get audit logs", { error });
    return err("INVALID_INPUT", "Failed to fetch audit logs");
  }
}
