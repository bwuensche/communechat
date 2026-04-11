import { db, auditLogs, roles, users } from "@commune/db";
import {
  type AuditActionType,
  type AuditLogChanges,
  type AuditLogMetadata,
  type AuditTargetType,
} from "@commune/types";
import { eq } from "drizzle-orm";
import { publishAuditEvent } from "../../platform/pubsub";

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
  value: SerializableRecord | null | undefined,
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
        actorId: entry.actorId,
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
    console.error("Failed to publish audit log event:", error);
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
