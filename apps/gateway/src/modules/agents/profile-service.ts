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
 * Update an agent profile (only the owner can update).
 */
export async function updateAgent(
  userId: string,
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
    return err("FORBIDDEN", "Only the agent owner can update this agent");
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
 * Delete an agent (only the owner can delete).
 * Deleting from users cascades to members.
 */
export async function deleteAgent(
  userId: string,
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
    return err("FORBIDDEN", "Only the agent owner can delete this agent");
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
 * Update agent settings for a server (only the server owner can update).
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
    return err("FORBIDDEN", "Only the server owner can update agent settings");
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
