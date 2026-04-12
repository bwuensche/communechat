// F060: Agent Binding Service
// CRUD operations for agent-to-conversation bindings (OpenClaw governance)

import {
  db,
  agentBindings,
  agents,
  members,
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
import { getUserServerPermissions } from "../../platform/permissions";
import { hasPermission } from "@commune/permissions";
import { createAuditLog } from "../admin/audit-service";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "agent-bindings"]);

// ============================================================================
// Helpers
// ============================================================================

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

// ============================================================================
// Service Functions
// ============================================================================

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
    // 1. Check ASSIGN_AGENTS permission
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (!permResult.ok) {
      return err(permResult.error.code, permResult.error.message);
    }
    if (
      !hasPermission(permResult.value.permissions, Permissions.ASSIGN_AGENTS)
    ) {
      return err(
        "PERMISSION_DENIED",
        "You do not have permission to assign agents",
      );
    }

    // 2. Verify agent exists and is a member of the server
    const agentRecord = await db.query.agents.findFirst({
      where: eq(agents.actorId, data.agentId),
    });
    if (!agentRecord) {
      return err("NOT_FOUND", "Agent not found");
    }

    const agentMembership = await db.query.members.findFirst({
      where: and(
        eq(members.userId, data.agentId),
        eq(members.serverId, serverId),
      ),
    });
    if (!agentMembership) {
      return err("NOT_MEMBER", "Agent is not a member of this server");
    }

    // 3. Validate target exists
    const targetValidation = await validateTarget(
      serverId,
      data.targetType,
      data.targetId,
    );
    if (!targetValidation.ok) return targetValidation;

    // 4. Insert binding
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
      // Handle unique constraint violation (duplicate binding)
      if (
        insertError &&
        typeof insertError === "object" &&
        "code" in insertError &&
        (insertError as { code: string }).code === "23505"
      ) {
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

    // 5. Audit log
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
 * Requires server membership (no special permission needed).
 * Supports optional filters by agentId, targetType, and targetId.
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
    // Check server membership
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (!permResult.ok) {
      return err(permResult.error.code, permResult.error.message);
    }

    // Build filter conditions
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
    // 1. Check ASSIGN_AGENTS permission
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (!permResult.ok) {
      return err(permResult.error.code, permResult.error.message);
    }
    if (
      !hasPermission(permResult.value.permissions, Permissions.ASSIGN_AGENTS)
    ) {
      return err(
        "PERMISSION_DENIED",
        "You do not have permission to manage agent bindings",
      );
    }

    // 2. Look up binding and verify it belongs to this server
    const existing = await db.query.agentBindings.findFirst({
      where: and(
        eq(agentBindings.id, bindingId),
        eq(agentBindings.serverId, serverId),
      ),
    });

    if (!existing) {
      return err("NOT_FOUND", "Agent binding not found");
    }

    // 3. Build update set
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

    // 4. Update
    const [updated] = await db
      .update(agentBindings)
      .set(updateSet)
      .where(eq(agentBindings.id, bindingId))
      .returning();

    if (!updated) {
      return err("UPDATE_FAILED", "Failed to update agent binding");
    }

    log.info("Agent binding updated", { bindingId, serverId, requesterId });

    // 5. Audit log with before/after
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
    // 1. Check ASSIGN_AGENTS permission
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (!permResult.ok) {
      return err(permResult.error.code, permResult.error.message);
    }
    if (
      !hasPermission(permResult.value.permissions, Permissions.ASSIGN_AGENTS)
    ) {
      return err(
        "PERMISSION_DENIED",
        "You do not have permission to manage agent bindings",
      );
    }

    // 2. Look up binding and verify it belongs to this server
    const existing = await db.query.agentBindings.findFirst({
      where: and(
        eq(agentBindings.id, bindingId),
        eq(agentBindings.serverId, serverId),
      ),
    });

    if (!existing) {
      return err("NOT_FOUND", "Agent binding not found");
    }

    // 3. Delete the row
    await db.delete(agentBindings).where(eq(agentBindings.id, bindingId));

    log.info("Agent binding deleted", {
      bindingId,
      serverId,
      agentId: existing.agentId,
      requesterId,
    });

    // 4. Audit log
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

// ============================================================================
// Internal Helpers
// ============================================================================

/**
 * Validate that the target entity exists and belongs to the correct server.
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
      // Threads are messages — verify the message exists in a channel that belongs to this server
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
      // DMs are cross-server, just verify the conversation exists
      const conversation = await db.query.dmConversations.findFirst({
        where: eq(dmConversations.id, targetId),
      });
      if (!conversation) {
        return err("NOT_FOUND", "Target DM conversation not found");
      }
      return ok(true);
    }

    default:
      return err("INVALID_INPUT", `Invalid target type: ${targetType}`);
  }
}
