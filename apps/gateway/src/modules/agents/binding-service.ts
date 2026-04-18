import {
  db,
  agentBindings,
  agents,
  members,
  categories,
  channels,
  messages,
  dmConversations,
  eq,
  and,
} from "@commune/db";
import type { AgentBindingRecord } from "@commune/db";
import type { AgentBinding, BindingTargetType } from "@commune/types";
import { Permissions } from "@commune/types";
import { type Result, ok, err } from "../../platform/result";
import {
  checkPermission,
  getUserServerPermissions,
} from "../../platform/permissions";
import { createAuditLog } from "../admin/audit-service";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "agent-bindings"]);

function toAgentBinding(record: AgentBindingRecord): AgentBinding {
  return {
    id: record.id,
    serverId: record.serverId,
    agentId: record.agentId,
    targetType: record.targetType as BindingTargetType,
    targetId: record.targetId,
    priority: record.priority,
    enabled: record.enabled,
    requireMentionOverride: record.requireMentionOverride,
    createdById: record.createdById,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * Create a new agent binding for a server.
 * Checks ASSIGN_AGENTS permission, verifies the agent is a server member,
 * validates the target exists, and inserts the binding row.
 */
export async function createBinding(
  serverId: string,
  requesterId: string,
  data: {
    agentId: string;
    targetType: BindingTargetType;
    targetId: string;
    priority?: number;
    enabled?: boolean;
    requireMentionOverride?: boolean | null;
  },
): Promise<Result<AgentBinding>> {
  try {
    const permResult = await checkPermission(
      requesterId,
      serverId,
      Permissions.ASSIGN_AGENTS,
      "You do not have permission to assign agents",
    );
    if (!permResult.ok)
      return err(permResult.error.code, permResult.error.message);

    const [agentRecord, agentMembership] = await Promise.all([
      db.query.agents.findFirst({ where: eq(agents.actorId, data.agentId) }),
      db.query.members.findFirst({
        where: and(
          eq(members.userId, data.agentId),
          eq(members.serverId, serverId),
        ),
      }),
    ]);
    if (!agentRecord) {
      return err("NOT_FOUND", "Agent not found");
    }
    if (!agentMembership) {
      return err("NOT_MEMBER", "Agent is not a member of this server");
    }

    const targetValidation = await validateTarget(
      serverId,
      data.targetType,
      data.targetId,
    );
    if (!targetValidation.ok) return targetValidation;

    let record: AgentBindingRecord;
    try {
      const [inserted] = await db
        .insert(agentBindings)
        .values({
          serverId,
          agentId: data.agentId,
          targetType: data.targetType,
          targetId: data.targetId,
          priority: data.priority ?? 0,
          enabled: data.enabled ?? true,
          requireMentionOverride: data.requireMentionOverride ?? null,
          createdById: requesterId,
        })
        .returning();

      if (!inserted) {
        return err("CREATE_FAILED", "Failed to create agent binding");
      }
      record = inserted;
    } catch (insertError: unknown) {
      // Postgres unique-violation is code 23505. Drizzle + postgres.js surface
      // it on the thrown object directly, but in some error paths (wrapped
      // transactions, Bun quirks) it lands on `.cause.code` instead — so probe
      // both. Falling back to a string match on the constraint name is a last
      // line of defense so the dedicated DUPLICATE_BINDING contract never
      // quietly decays into a generic CREATE_FAILED.
      const asErr = insertError as
        | { code?: unknown; cause?: { code?: unknown }; message?: string }
        | null
        | undefined;
      const pgCode =
        (typeof asErr?.code === "string" ? asErr.code : undefined) ??
        (typeof asErr?.cause?.code === "string" ? asErr.cause.code : undefined);
      const isUniqueViolation =
        pgCode === "23505" ||
        (typeof asErr?.message === "string" &&
          asErr.message.includes("idx_agent_bindings_unique"));
      if (isUniqueViolation) {
        return err(
          "DUPLICATE_BINDING",
          "A binding for this agent and target already exists",
        );
      }
      throw insertError;
    }

    log.info("Agent binding created", {
      bindingId: record.id,
      serverId,
      agentId: data.agentId,
      targetType: data.targetType,
      targetId: data.targetId,
      requesterId,
    });

    createAuditLog(serverId, requesterId, "AGENT_BINDING_CREATE", {
      targetType: "agent_binding",
      targetId: record.id,
      changes: {
        after: {
          agentId: data.agentId,
          targetType: data.targetType,
          targetId: data.targetId,
          priority: record.priority,
          enabled: record.enabled,
          requireMentionOverride: record.requireMentionOverride,
        },
      },
    }).catch((auditErr) =>
      log.error("Failed to create audit log for binding create", {
        error: auditErr,
      }),
    );

    return ok(toAgentBinding(record));
  } catch (error) {
    log.error("Failed to create agent binding", { error, serverId });
    return err("CREATE_FAILED", "Failed to create agent binding");
  }
}

/**
 * List agent bindings for a server.
 * Requires server membership. Supports optional filters by agentId, targetType, and targetId.
 */
export async function listBindings(
  serverId: string,
  requesterId: string,
  filters?: {
    agentId?: string;
    targetType?: string;
    targetId?: string;
  },
): Promise<Result<AgentBinding[]>> {
  try {
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (!permResult.ok) {
      return err(permResult.error.code, permResult.error.message);
    }

    const conditions = [eq(agentBindings.serverId, serverId)];

    if (filters?.agentId) {
      conditions.push(eq(agentBindings.agentId, filters.agentId));
    }
    if (filters?.targetType) {
      conditions.push(eq(agentBindings.targetType, filters.targetType));
    }
    if (filters?.targetId) {
      conditions.push(eq(agentBindings.targetId, filters.targetId));
    }

    const records = await db.query.agentBindings.findMany({
      where: and(...conditions),
    });

    return ok(records.map(toAgentBinding));
  } catch (error) {
    log.error("Failed to list agent bindings", { error, serverId });
    return err("INVALID_INPUT", "Failed to list agent bindings");
  }
}

/**
 * Update an agent binding.
 * Checks ASSIGN_AGENTS permission and verifies the binding belongs to the server.
 * Allowed update fields: priority, enabled, requireMentionOverride.
 */
export async function updateBinding(
  bindingId: string,
  serverId: string,
  requesterId: string,
  data: {
    priority?: number;
    enabled?: boolean;
    requireMentionOverride?: boolean | null;
  },
): Promise<Result<AgentBinding>> {
  try {
    const permResult = await checkPermission(
      requesterId,
      serverId,
      Permissions.ASSIGN_AGENTS,
      "You do not have permission to manage agent bindings",
    );
    if (!permResult.ok)
      return err(permResult.error.code, permResult.error.message);

    const existing = await db.query.agentBindings.findFirst({
      where: and(
        eq(agentBindings.id, bindingId),
        eq(agentBindings.serverId, serverId),
      ),
    });

    if (!existing) {
      return err("NOT_FOUND", "Agent binding not found");
    }

    const updateSet: Partial<{
      priority: number;
      enabled: boolean;
      requireMentionOverride: boolean | null;
      updatedAt: Date;
    }> = {
      updatedAt: new Date(),
    };

    if (data.priority !== undefined) updateSet.priority = data.priority;
    if (data.enabled !== undefined) updateSet.enabled = data.enabled;
    if (data.requireMentionOverride !== undefined) {
      updateSet.requireMentionOverride = data.requireMentionOverride;
    }

    const [updated] = await db
      .update(agentBindings)
      .set(updateSet)
      .where(eq(agentBindings.id, bindingId))
      .returning();

    if (!updated) {
      return err("UPDATE_FAILED", "Failed to update agent binding");
    }

    log.info("Agent binding updated", {
      bindingId,
      serverId,
      agentId: existing.agentId,
      targetType: existing.targetType,
      targetId: existing.targetId,
      requesterId,
    });

    createAuditLog(serverId, requesterId, "AGENT_BINDING_UPDATE", {
      targetType: "agent_binding",
      targetId: bindingId,
      changes: {
        before: {
          priority: existing.priority,
          enabled: existing.enabled,
          requireMentionOverride: existing.requireMentionOverride,
        },
        after: {
          priority: updated.priority,
          enabled: updated.enabled,
          requireMentionOverride: updated.requireMentionOverride,
        },
      },
    }).catch((auditErr) =>
      log.error("Failed to create audit log for binding update", {
        error: auditErr,
      }),
    );

    return ok(toAgentBinding(updated));
  } catch (error) {
    log.error("Failed to update agent binding", { error, bindingId });
    return err("UPDATE_FAILED", "Failed to update agent binding");
  }
}

/**
 * Delete an agent binding.
 * Checks ASSIGN_AGENTS permission and verifies the binding belongs to the server.
 */
export async function deleteBinding(
  bindingId: string,
  serverId: string,
  requesterId: string,
): Promise<Result<{ deleted: true }>> {
  try {
    const permResult = await checkPermission(
      requesterId,
      serverId,
      Permissions.ASSIGN_AGENTS,
      "You do not have permission to manage agent bindings",
    );
    if (!permResult.ok)
      return err(permResult.error.code, permResult.error.message);

    const existing = await db.query.agentBindings.findFirst({
      where: and(
        eq(agentBindings.id, bindingId),
        eq(agentBindings.serverId, serverId),
      ),
    });

    if (!existing) {
      return err("NOT_FOUND", "Agent binding not found");
    }

    await db.delete(agentBindings).where(eq(agentBindings.id, bindingId));

    log.info("Agent binding deleted", {
      bindingId,
      serverId,
      agentId: existing.agentId,
      targetType: existing.targetType,
      targetId: existing.targetId,
      requesterId,
    });

    createAuditLog(serverId, requesterId, "AGENT_BINDING_DELETE", {
      targetType: "agent_binding",
      targetId: bindingId,
      changes: {
        before: {
          agentId: existing.agentId,
          targetType: existing.targetType,
          targetId: existing.targetId,
          priority: existing.priority,
          enabled: existing.enabled,
        },
      },
    }).catch((auditErr) =>
      log.error("Failed to create audit log for binding delete", {
        error: auditErr,
      }),
    );

    return ok({ deleted: true as const });
  } catch (error) {
    log.error("Failed to delete agent binding", { error, bindingId });
    return err("DELETE_FAILED", "Failed to delete agent binding");
  }
}

/**
 * Validate that the target entity exists and belongs to the correct server.
 * Threads are messages whose parent channel must be in the same server.
 * DMs are cross-server, so only existence is verified.
 */
async function validateTarget(
  serverId: string,
  targetType: BindingTargetType,
  targetId: string,
): Promise<Result<true>> {
  switch (targetType) {
    case "channel": {
      const channel = await db.query.channels.findFirst({
        where: eq(channels.id, targetId),
      });
      if (!channel) {
        return err("NOT_FOUND", "Target channel not found");
      }
      if (channel.serverId !== serverId) {
        return err(
          "INVALID_INPUT",
          "Target channel does not belong to this server",
        );
      }
      return ok(true);
    }

    case "thread": {
      const message = await db.query.messages.findFirst({
        where: eq(messages.id, targetId),
      });
      if (!message) {
        return err("NOT_FOUND", "Target thread not found");
      }

      const channel = await db.query.channels.findFirst({
        where: eq(channels.id, message.channelId),
      });
      if (!channel || channel.serverId !== serverId) {
        return err(
          "INVALID_INPUT",
          "Target thread does not belong to this server",
        );
      }
      return ok(true);
    }

    case "dm": {
      const conversation = await db.query.dmConversations.findFirst({
        where: eq(dmConversations.id, targetId),
      });
      if (!conversation) {
        return err("NOT_FOUND", "Target DM conversation not found");
      }
      return ok(true);
    }

    case "category": {
      const category = await db.query.categories.findFirst({
        where: eq(categories.id, targetId),
      });
      if (!category) {
        return err("NOT_FOUND", "Target category not found");
      }
      if (category.serverId !== serverId) {
        return err(
          "INVALID_INPUT",
          "Target category does not belong to this server",
        );
      }
      return ok(true);
    }

    default:
      return err("INVALID_INPUT", `Invalid target type: ${targetType}`);
  }
}
