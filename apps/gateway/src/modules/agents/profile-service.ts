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
import { checkPermission } from "../../platform/permissions";
import { createAuditLog } from "../admin/audit-service";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "agents"]);

/**
 * Allow the agent's own owner through; otherwise require MANAGE_AGENTS
 * on the server. Pure permission check — callers handle any audit
 * logging in the non-owner branch themselves.
 */
async function requireAgentOwnerOrManageAgents(
  agentOwnerId: string,
  serverId: string,
  requesterId: string,
  denialMessage: string,
): Promise<Result<void>> {
  if (agentOwnerId === requesterId) return ok(undefined);
  const permCheck = await checkPermission(
    requesterId,
    serverId,
    Permissions.MANAGE_AGENTS,
    denialMessage,
  );
  if (!permCheck.ok) return permCheck;
  return ok(undefined);
}

function toAgentProfile(row: {
  id: string;
  username: string;
  displayName: string | null;
  actorType: string;
  ownerId: string;
  agentMeta: AgentMeta | null;
  avatarUrl: string | null;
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
    avatarUrl: row.avatarUrl ?? null,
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

  const requesterMember = await db.query.members.findFirst({
    where: and(eq(members.userId, requesterId), eq(members.serverId, serverId)),
  });

  if (!requesterMember) {
    return err(
      "NOT_MEMBER",
      "You must be a member of this server to create agents",
    );
  }

  // Creating an agent for someone else requires ADMINISTRATOR.
  if (requesterId !== ownerId) {
    const permCheck = await checkPermission(
      requesterId,
      serverId,
      Permissions.ADMINISTRATOR,
      "You can only create agents for yourself unless you are an administrator",
    );
    if (!permCheck.ok) return permCheck;
  }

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

  const agentMeta: AgentMeta = {};
  if (data.description) agentMeta.description = data.description;
  if (data.capabilities) agentMeta.capabilities = data.capabilities;

  let agentUser;
  try {
    agentUser = await db.transaction(async (tx) => {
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

      await tx.insert(agents).values({
        actorId: newActor.id,
        ownerId,
        agentMeta: Object.keys(agentMeta).length > 0 ? agentMeta : null,
      });

      await tx.insert(members).values({
        userId: newActor.id,
        serverId,
      });

      return newActor;
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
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
      avatarUrl: null,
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
      avatarUrl: actors.avatarUrl,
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
      avatarUrl: actors.avatarUrl,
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
  const agentRecord = await db.query.agents.findFirst({
    where: eq(agents.actorId, userId),
  });

  if (!agentRecord) {
    return err("NOT_FOUND", "Agent not found");
  }

  const permCheck = await requireAgentOwnerOrManageAgents(
    agentRecord.ownerId,
    serverId,
    requesterId,
    "Only the agent owner or users with MANAGE_AGENTS can update this agent",
  );
  if (!permCheck.ok) return permCheck;

  if (agentRecord.ownerId !== requesterId) {
    const existingActor = await db.query.users.findFirst({
      where: eq(actors.id, userId),
      columns: { displayName: true },
    });

    log.info("Non-owner agent update via MANAGE_AGENTS", {
      requesterId,
      agentId: userId,
      serverId,
    });

    createAuditLog(serverId, requesterId, "AGENT_UPDATE", {
      targetType: "agent",
      targetId: userId,
      changes: {
        before: {
          displayName: existingActor?.displayName ?? null,
          ...((agentRecord.agentMeta as AgentMeta) ?? {}),
        },
        after: data,
      },
    }).catch((error) =>
      log.error("Failed to create audit log for agent update", { error }),
    );
  }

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

  if (data.displayName !== undefined) {
    await db
      .update(actors)
      .set({
        displayName: data.displayName || null,
        updatedAt: now,
      })
      .where(eq(actors.id, userId));
  }

  if (metaChanged) {
    await db
      .update(agents)
      .set({
        agentMeta: Object.keys(existingMeta).length > 0 ? existingMeta : null,
        updatedAt: now,
      })
      .where(eq(agents.actorId, userId));
  }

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
  const agentRecord = await db.query.agents.findFirst({
    where: eq(agents.actorId, userId),
    columns: { actorId: true, ownerId: true },
  });

  if (!agentRecord) {
    return err("NOT_FOUND", "Agent not found");
  }

  const permCheck = await requireAgentOwnerOrManageAgents(
    agentRecord.ownerId,
    serverId,
    requesterId,
    "Only the agent owner or users with MANAGE_AGENTS can delete this agent",
  );
  if (!permCheck.ok) return permCheck;

  if (agentRecord.ownerId !== requesterId) {
    log.info("Non-owner agent delete via MANAGE_AGENTS", {
      requesterId,
      agentId: userId,
      serverId,
    });

    createAuditLog(serverId, requesterId, "AGENT_DELETE", {
      targetType: "agent",
      targetId: userId,
    }).catch((error) =>
      log.error("Failed to create audit log for agent delete", { error }),
    );
  }

  // Cascade deletes the agents row and member row.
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
    const permCheck = await checkPermission(
      requesterId,
      serverId,
      Permissions.MANAGE_AGENTS,
      "Only the server owner or users with MANAGE_AGENTS can update agent settings",
    );
    if (!permCheck.ok) return permCheck;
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
  const [agentRecord, agentMember] = await Promise.all([
    db.query.agents.findFirst({ where: eq(agents.actorId, agentId) }),
    db.query.members.findFirst({
      where: and(eq(members.userId, agentId), eq(members.serverId, serverId)),
    }),
  ]);
  if (!agentRecord) return err("NOT_FOUND", "Agent not found");
  if (!agentMember) return err("NOT_FOUND", "Agent is not in this server");

  const permCheck = await checkPermission(
    requesterId,
    serverId,
    Permissions.TRANSFER_AGENT_OWNERSHIP,
    "You need TRANSFER_AGENT_OWNERSHIP permission",
  );
  if (!permCheck.ok) return permCheck;

  const [newOwner, newOwnerMember] = await Promise.all([
    db.query.users.findFirst({
      where: eq(actors.id, newOwnerId),
      columns: { id: true, actorType: true },
    }),
    db.query.members.findFirst({
      where: and(
        eq(members.userId, newOwnerId),
        eq(members.serverId, serverId),
      ),
    }),
  ]);
  if (!newOwner || newOwner.actorType !== "human") {
    return err("INVALID_OWNER", "New owner must be a human user");
  }
  if (!newOwnerMember) {
    return err("INVALID_OWNER", "New owner must be a member of this server");
  }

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

/**
 * Permission check for any mutation to an agent's avatar. Resolves
 * before the S3 upload so a forbidden caller can't burn storage/bandwidth.
 */
export async function verifyAgentAvatarPermission(
  agentId: string,
  serverId: string,
  requesterId: string,
): Promise<Result<void>> {
  const agentRecord = await db.query.agents.findFirst({
    where: eq(agents.actorId, agentId),
    columns: { actorId: true, ownerId: true },
  });
  if (!agentRecord) {
    return err("NOT_FOUND", "Agent not found");
  }

  const agentMember = await db.query.members.findFirst({
    where: and(eq(members.userId, agentId), eq(members.serverId, serverId)),
    columns: { serverId: true },
  });
  if (!agentMember) {
    return err("NOT_FOUND", "Agent is not in this server");
  }

  return requireAgentOwnerOrManageAgents(
    agentRecord.ownerId,
    serverId,
    requesterId,
    "Only the agent owner or users with MANAGE_AGENTS can change this avatar",
  );
}

/**
 * Set (or clear) an agent's avatar URL after an S3 upload/delete.
 * Re-runs the permission check as defense-in-depth; callers that already
 * verified with `verifyAgentAvatarPermission` pay a small extra query.
 */
export async function setAgentAvatarUrl(
  agentId: string,
  serverId: string,
  requesterId: string,
  avatarUrl: string | null,
): Promise<Result<AgentProfile>> {
  const authCheck = await verifyAgentAvatarPermission(
    agentId,
    serverId,
    requesterId,
  );
  if (!authCheck.ok) return authCheck;

  await db
    .update(actors)
    .set({ avatarUrl, updatedAt: new Date() })
    .where(eq(actors.id, agentId));

  return getAgent(agentId);
}
