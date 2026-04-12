// F045a: Agent Profile Service
// CRUD operations for agent user profiles and server agent settings

import {
  db,
  actors,
  members,
  servers,
  agents,
  eq,
  and,
  sql,
} from "@commune/db";
import { alias } from "drizzle-orm/pg-core";
import type {
  AgentProfile,
  AgentMeta,
  AgentServerSettings,
  AgentCreateResponse,
} from "@commune/types";
import { Permissions } from "@commune/types";
import { generateToken } from "../tokens/service";
import { type Result, ok, err } from "../../platform/result";
import {
  getUserServerPermissions,
  hasPermission,
} from "../../platform/permissions";
import { createAuditLog } from "../admin/audit-service";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "agents"]);

/**
 * Map actor + agent rows to an AgentProfile
 */
function toAgentProfile(row: {
  id: string;
  username: string;
  displayName: string | null;
  actorType: string;
  ownerId: string;
  agentMeta: AgentMeta | null;
  createdAt: Date;
  ownerUsername?: string | null;
  ownerDisplayName?: string | null;
}): AgentProfile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    actorType: row.actorType as "agent",
    ownerId: row.ownerId,
    ownerUsername: row.ownerUsername ?? null,
    ownerDisplayName: row.ownerDisplayName ?? null,
    agentMeta: row.agentMeta,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Create an agent user in a server.
 * - Checks requester is a server member
 * - Validates ownerId refers to a human member of the server
 * - Checks server exists and agentsEnabled is true
 * - Checks owner's agent count < maxAgentsPerUser
 * - Creates actor row with actorType='agent' and agents table entry
 * - Adds to members table
 * - Auto-generates an API token for the agent
 */
export async function createAgent(
  serverId: string,
  requesterId: string,
  ownerId: string,
  data: {
    username: string;
    displayName?: string;
    description?: string;
    capabilities?: string[];
  },
): Promise<Result<AgentCreateResponse>> {
  // 1. Fetch server and verify agents are enabled
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
    columns: {
      id: true,
      agentsEnabled: true,
      maxAgentsPerUser: true,
      deletedAt: true,
    },
  });

  if (!server || server.deletedAt) {
    return err("NOT_FOUND", "Server not found");
  }

  if (!server.agentsEnabled) {
    return err("AGENTS_DISABLED", "Agents are not enabled on this server");
  }

  // 2. Verify requester is a member of the server
  const requesterMember = await db.query.members.findFirst({
    where: and(eq(members.userId, requesterId), eq(members.serverId, serverId)),
  });

  if (!requesterMember) {
    return err(
      "NOT_MEMBER",
      "You must be a member of this server to create agents",
    );
  }

  // 2b. Require requester === owner unless requester has ADMINISTRATOR
  if (requesterId !== ownerId) {
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (
      !permResult.ok ||
      !hasPermission(permResult.value.permissions, Permissions.ADMINISTRATOR)
    ) {
      return err(
        "PERMISSION_DENIED",
        "You can only create agents for yourself unless you are an administrator",
      );
    }
  }

  // 3. Validate ownerId is a human user and a member of the server
  const ownerUser = await db.query.users.findFirst({
    where: eq(actors.id, ownerId),
    columns: { id: true, actorType: true, username: true, displayName: true },
  });

  if (!ownerUser || ownerUser.actorType !== "human") {
    return err("INVALID_OWNER", "Owner must be a human user");
  }

  const ownerMember = await db.query.members.findFirst({
    where: and(eq(members.userId, ownerId), eq(members.serverId, serverId)),
  });

  if (!ownerMember) {
    return err("INVALID_OWNER", "Owner must be a member of this server");
  }

  // 4. Count owner's existing agents in this server
  const [agentCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(agents)
    .innerJoin(members, eq(agents.actorId, members.userId))
    .where(and(eq(agents.ownerId, ownerId), eq(members.serverId, serverId)));

  if ((agentCount?.count ?? 0) >= server.maxAgentsPerUser) {
    return err(
      "AGENT_LIMIT_REACHED",
      `You can have at most ${server.maxAgentsPerUser} agents in this server`,
    );
  }

  // 5. Create the agent user + member in a transaction for atomicity
  const agentMeta: AgentMeta = {};
  if (data.description) agentMeta.description = data.description;
  if (data.capabilities) agentMeta.capabilities = data.capabilities;

  let agentUser;
  try {
    agentUser = await db.transaction(async (tx) => {
      // Insert actor record (shared fields only)
      const [newActor] = await tx
        .insert(actors)
        .values({
          username: data.username,
          displayName: data.displayName ?? null,
          actorType: "agent",
        })
        .returning();

      if (!newActor) {
        throw new Error("CREATE_FAILED");
      }

      // Insert agent-specific data
      await tx.insert(agents).values({
        actorId: newActor.id,
        ownerId,
        agentMeta: Object.keys(agentMeta).length > 0 ? agentMeta : null,
      });

      // 6. Add to members
      await tx.insert(members).values({
        userId: newActor.id,
        serverId,
      });

      return newActor;
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    // Handle unique constraint violation on username
    if (message.includes("unique") || message.includes("duplicate")) {
      return err(
        "USERNAME_TAKEN",
        `Username "${data.username}" is already taken`,
      );
    }
    if (message === "CREATE_FAILED") {
      return err("CREATE_FAILED", "Failed to create agent user");
    }
    throw error;
  }

  // 7. Generate API token for the agent
  const allScopes = [
    "agent:status",
    "agent:artifacts",
    "messages:send",
    "messages:read",
    "channels:read",
    "ws:connect",
  ];

  const tokenResult = await generateToken(
    agentUser.id,
    `${data.username}-auto-token`,
    allScopes,
  );

  if (!tokenResult.ok) {
    // Clean up: delete the agent user we just created
    await db.delete(actors).where(eq(actors.id, agentUser.id));
    return err("TOKEN_FAILED", "Failed to generate API token for agent");
  }

  return ok({
    agent: toAgentProfile({
      id: agentUser.id,
      username: agentUser.username,
      displayName: agentUser.displayName,
      actorType: agentUser.actorType,
      createdAt: agentUser.createdAt,
      ownerId,
      agentMeta: Object.keys(agentMeta).length > 0 ? agentMeta : null,
      ownerUsername: ownerUser.username,
      ownerDisplayName: ownerUser.displayName,
    }),
    token: tokenResult.value,
  });
}

/**
 * List all agents in a server.
 */
export async function listAgents(
  serverId: string,
): Promise<Result<AgentProfile[]>> {
  const owners = alias(actors, "owners");
  const agentRows = await db
    .select({
      id: actors.id,
      username: actors.username,
      displayName: actors.displayName,
      actorType: actors.actorType,
      ownerId: agents.ownerId,
      agentMeta: agents.agentMeta,
      createdAt: actors.createdAt,
      ownerUsername: owners.username,
      ownerDisplayName: owners.displayName,
    })
    .from(actors)
    .innerJoin(agents, eq(actors.id, agents.actorId))
    .innerJoin(members, eq(actors.id, members.userId))
    .leftJoin(owners, eq(agents.ownerId, owners.id))
    .where(eq(members.serverId, serverId));

  return ok(agentRows.map(toAgentProfile));
}

/**
 * Get a single agent by user ID.
 */
export async function getAgent(userId: string): Promise<Result<AgentProfile>> {
  const owners = alias(actors, "owners");
  const [row] = await db
    .select({
      id: actors.id,
      username: actors.username,
      displayName: actors.displayName,
      actorType: actors.actorType,
      ownerId: agents.ownerId,
      agentMeta: agents.agentMeta,
      createdAt: actors.createdAt,
      ownerUsername: owners.username,
      ownerDisplayName: owners.displayName,
    })
    .from(actors)
    .innerJoin(agents, eq(actors.id, agents.actorId))
    .leftJoin(owners, eq(agents.ownerId, owners.id))
    .where(eq(actors.id, userId))
    .limit(1);

  if (!row) {
    return err("NOT_FOUND", "Agent not found");
  }

  return ok(toAgentProfile(row));
}

/**
 * Update an agent profile (owner or users with MANAGE_AGENTS permission).
 */
export async function updateAgent(
  userId: string,
  serverId: string,
  requesterId: string,
  data: {
    displayName?: string;
    description?: string;
    capabilities?: string[];
  },
): Promise<Result<AgentProfile>> {
  // Look up agent in agents table
  const agentRecord = await db.query.agents.findFirst({
    where: eq(agents.actorId, userId),
  });

  if (!agentRecord) {
    return err("NOT_FOUND", "Agent not found");
  }

  if (agentRecord.ownerId !== requesterId) {
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (
      !permResult.ok ||
      !hasPermission(permResult.value.permissions, Permissions.MANAGE_AGENTS)
    ) {
      return err(
        "FORBIDDEN",
        "Only the agent owner or users with MANAGE_AGENTS can update this agent",
      );
    }

    // Capture existing state for audit log before updating
    const existingActor = await db.query.users.findFirst({
      where: eq(actors.id, userId),
      columns: { displayName: true },
    });
    const existingDisplayName = existingActor?.displayName ?? null;

    // Log non-owner governance action for observability
    log.info("Non-owner agent update via MANAGE_AGENTS", {
      requesterId,
      agentId: userId,
      serverId,
    });

    // Audit log non-owner governance action
    createAuditLog(serverId, requesterId, "AGENT_UPDATE", {
      targetType: "agent",
      targetId: userId,
      changes: {
        before: {
          displayName: existingDisplayName,
          ...((agentRecord.agentMeta as AgentMeta) ?? {}),
        },
        after: data,
      },
    }).catch((error) =>
      log.error("Failed to create audit log for agent update", { error }),
    );
  }

  // Merge agentMeta updates
  const existingMeta: AgentMeta = (agentRecord.agentMeta as AgentMeta) ?? {};
  let metaChanged = false;

  if (data.description !== undefined) {
    existingMeta.description = data.description || undefined;
    metaChanged = true;
  }
  if (data.capabilities !== undefined) {
    existingMeta.capabilities = data.capabilities;
    metaChanged = true;
  }

  const now = new Date();

  // Update displayName on actors table
  if (data.displayName !== undefined) {
    await db
      .update(actors)
      .set({
        displayName: data.displayName || null,
        updatedAt: now,
      })
      .where(eq(actors.id, userId));
  }

  // Update agentMeta on agents table
  if (metaChanged) {
    await db
      .update(agents)
      .set({
        agentMeta: Object.keys(existingMeta).length > 0 ? existingMeta : null,
        updatedAt: now,
      })
      .where(eq(agents.actorId, userId));
  }

  // Re-fetch to get properly typed result
  return getAgent(userId);
}

/**
 * Delete an agent (owner or users with MANAGE_AGENTS permission).
 * Deleting from users cascades to members.
 */
export async function deleteAgent(
  userId: string,
  serverId: string,
  requesterId: string,
): Promise<Result<{ deleted: true }>> {
  // Look up agent in agents table
  const agentRecord = await db.query.agents.findFirst({
    where: eq(agents.actorId, userId),
    columns: { actorId: true, ownerId: true },
  });

  if (!agentRecord) {
    return err("NOT_FOUND", "Agent not found");
  }

  if (agentRecord.ownerId !== requesterId) {
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (
      !permResult.ok ||
      !hasPermission(permResult.value.permissions, Permissions.MANAGE_AGENTS)
    ) {
      return err(
        "FORBIDDEN",
        "Only the agent owner or users with MANAGE_AGENTS can delete this agent",
      );
    }

    log.info("Non-owner agent delete via MANAGE_AGENTS", {
      requesterId,
      agentId: userId,
      serverId,
    });

    // Audit log non-owner governance action
    createAuditLog(serverId, requesterId, "AGENT_DELETE", {
      targetType: "agent",
      targetId: userId,
    }).catch((error) =>
      log.error("Failed to create audit log for agent delete", { error }),
    );
  }

  // Delete from actors — cascade deletes the agents row too
  await db.delete(actors).where(eq(actors.id, userId));

  return ok({ deleted: true as const });
}

/**
 * Get agent settings for a server.
 */
export async function getAgentServerSettings(
  serverId: string,
): Promise<Result<AgentServerSettings>> {
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
    columns: { agentsEnabled: true, maxAgentsPerUser: true, deletedAt: true },
  });

  if (!server || server.deletedAt) {
    return err("NOT_FOUND", "Server not found");
  }

  return ok({
    agentsEnabled: server.agentsEnabled,
    maxAgentsPerUser: server.maxAgentsPerUser,
  });
}

/**
 * Update agent settings for a server (server owner or users with MANAGE_AGENTS permission).
 */
export async function updateAgentServerSettings(
  serverId: string,
  requesterId: string,
  settings: Partial<AgentServerSettings>,
): Promise<Result<AgentServerSettings>> {
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
    columns: {
      id: true,
      ownerId: true,
      agentsEnabled: true,
      maxAgentsPerUser: true,
      deletedAt: true,
    },
  });

  if (!server || server.deletedAt) {
    return err("NOT_FOUND", "Server not found");
  }

  if (server.ownerId !== requesterId) {
    const permResult = await getUserServerPermissions(requesterId, serverId);
    if (
      !permResult.ok ||
      !hasPermission(permResult.value.permissions, Permissions.MANAGE_AGENTS)
    ) {
      return err(
        "FORBIDDEN",
        "Only the server owner or users with MANAGE_AGENTS can update agent settings",
      );
    }
    log.info("Non-owner agent settings update via MANAGE_AGENTS", {
      requesterId,
      serverId,
      settings,
    });
  }

  const [updated] = await db
    .update(servers)
    .set({
      updatedAt: new Date(),
      ...(settings.agentsEnabled !== undefined
        ? { agentsEnabled: settings.agentsEnabled }
        : {}),
      ...(settings.maxAgentsPerUser !== undefined
        ? { maxAgentsPerUser: settings.maxAgentsPerUser }
        : {}),
    })
    .where(eq(servers.id, serverId))
    .returning();

  if (!updated) {
    return err("UPDATE_FAILED", "Failed to update settings");
  }

  return ok({
    agentsEnabled: updated.agentsEnabled,
    maxAgentsPerUser: updated.maxAgentsPerUser,
  });
}

/**
 * Transfer ownership of an agent to a new human owner.
 * Requires TRANSFER_AGENT_OWNERSHIP permission.
 */
export async function transferOwnership(
  agentId: string,
  serverId: string,
  requesterId: string,
  newOwnerId: string,
): Promise<Result<AgentProfile>> {
  // 1. Look up agent
  const agentRecord = await db.query.agents.findFirst({
    where: eq(agents.actorId, agentId),
  });
  if (!agentRecord) return err("NOT_FOUND", "Agent not found");

  // 2. Verify agent is in the server
  const agentMember = await db.query.members.findFirst({
    where: and(eq(members.userId, agentId), eq(members.serverId, serverId)),
  });
  if (!agentMember) return err("NOT_FOUND", "Agent is not in this server");

  // 3. Check permission: TRANSFER_AGENT_OWNERSHIP (ADMINISTRATOR implies all permissions)
  const permResult = await getUserServerPermissions(requesterId, serverId);
  if (
    !permResult.ok ||
    !hasPermission(
      permResult.value.permissions,
      Permissions.TRANSFER_AGENT_OWNERSHIP,
    )
  ) {
    return err("FORBIDDEN", "You need TRANSFER_AGENT_OWNERSHIP permission");
  }

  // 4. Verify new owner is a human member of this server
  const newOwner = await db.query.users.findFirst({
    where: eq(actors.id, newOwnerId),
    columns: { id: true, actorType: true },
  });
  if (!newOwner || newOwner.actorType !== "human") {
    return err("INVALID_OWNER", "New owner must be a human user");
  }
  const newOwnerMember = await db.query.members.findFirst({
    where: and(eq(members.userId, newOwnerId), eq(members.serverId, serverId)),
  });
  if (!newOwnerMember) {
    return err("INVALID_OWNER", "New owner must be a member of this server");
  }

  // 5. Transfer ownership
  const oldOwnerId = agentRecord.ownerId;
  await db
    .update(agents)
    .set({ ownerId: newOwnerId, updatedAt: new Date() })
    .where(eq(agents.actorId, agentId));

  log.info("Agent ownership transferred", {
    agentId,
    serverId,
    oldOwnerId,
    newOwnerId,
    requesterId,
  });

  // 6. Audit log
  createAuditLog(serverId, requesterId, "AGENT_OWNERSHIP_TRANSFER", {
    targetType: "agent",
    targetId: agentId,
    changes: {
      before: { ownerId: oldOwnerId },
      after: { ownerId: newOwnerId },
    },
  }).catch((error) =>
    log.error("Failed to create audit log for agent ownership transfer", {
      error,
    }),
  );

  return getAgent(agentId);
}
