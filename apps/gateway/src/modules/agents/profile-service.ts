// F045a: Agent Profile Service
// CRUD operations for agent user profiles and server agent settings

import { db, users, members, servers, eq, and, sql } from "@commune/db";
import { alias } from "drizzle-orm/pg-core";
import type {
  AgentProfile,
  AgentMeta,
  AgentServerSettings,
  AgentCreateResponse,
} from "@commune/types";
import { generateToken } from "../tokens/service";

// Result type (matches codebase pattern)
type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

/**
 * Map a user row to an AgentProfile
 */
function toAgentProfile(user: {
  id: string;
  username: string;
  displayName: string | null;
  userType: string;
  ownerId: string | null;
  agentMeta: AgentMeta | null;
  createdAt: Date;
  ownerUsername?: string | null;
  ownerDisplayName?: string | null;
}): AgentProfile {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    userType: user.userType as "agent",
    ownerId: user.ownerId!,
    ownerUsername: user.ownerUsername ?? null,
    ownerDisplayName: user.ownerDisplayName ?? null,
    agentMeta: user.agentMeta,
    createdAt: user.createdAt.toISOString(),
  };
}

/**
 * Create an agent user in a server.
 * - Checks requester is a server member
 * - Validates ownerId refers to a human member of the server
 * - Checks server exists and agentsEnabled is true
 * - Checks owner's agent count < maxAgentsPerUser
 * - Creates user row with userType='agent'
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
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "Server not found" },
    };
  }

  if (!server.agentsEnabled) {
    return {
      ok: false,
      error: {
        code: "AGENTS_DISABLED",
        message: "Agents are not enabled on this server",
      },
    };
  }

  // 2. Verify requester is a member of the server
  const requesterMember = await db.query.members.findFirst({
    where: and(eq(members.userId, requesterId), eq(members.serverId, serverId)),
  });

  if (!requesterMember) {
    return {
      ok: false,
      error: {
        code: "NOT_MEMBER",
        message: "You must be a member of this server to create agents",
      },
    };
  }

  // 3. Validate ownerId is a human user and a member of the server
  const ownerUser = await db.query.users.findFirst({
    where: eq(users.id, ownerId),
    columns: { id: true, userType: true, username: true, displayName: true },
  });

  if (!ownerUser || ownerUser.userType !== "human") {
    return {
      ok: false,
      error: {
        code: "INVALID_OWNER",
        message: "Owner must be a human user",
      },
    };
  }

  const ownerMember = await db.query.members.findFirst({
    where: and(eq(members.userId, ownerId), eq(members.serverId, serverId)),
  });

  if (!ownerMember) {
    return {
      ok: false,
      error: {
        code: "INVALID_OWNER",
        message: "Owner must be a member of this server",
      },
    };
  }

  // 4. Count owner's existing agents in this server
  const [agentCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .innerJoin(members, eq(users.id, members.userId))
    .where(
      and(
        eq(users.userType, "agent"),
        eq(users.ownerId, ownerId),
        eq(members.serverId, serverId),
      ),
    );

  if ((agentCount?.count ?? 0) >= server.maxAgentsPerUser) {
    return {
      ok: false,
      error: {
        code: "AGENT_LIMIT_REACHED",
        message: `You can have at most ${server.maxAgentsPerUser} agents in this server`,
      },
    };
  }

  // 5. Create the agent user + member in a transaction for atomicity
  const agentMeta: AgentMeta = {};
  if (data.description) agentMeta.description = data.description;
  if (data.capabilities) agentMeta.capabilities = data.capabilities;

  let agentUser;
  try {
    agentUser = await db.transaction(async (tx) => {
      const [newAgent] = await tx
        .insert(users)
        .values({
          username: data.username,
          displayName: data.displayName ?? null,
          email: `${data.username}@agents.commune.local`,
          passwordHash: "AGENT_NO_LOGIN",
          userType: "agent",
          ownerId,
          agentMeta: Object.keys(agentMeta).length > 0 ? agentMeta : null,
        })
        .returning();

      if (!newAgent) {
        throw new Error("CREATE_FAILED");
      }

      // 6. Add to members
      await tx.insert(members).values({
        userId: newAgent.id,
        serverId,
      });

      return newAgent;
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    // Handle unique constraint violation on username or email
    if (message.includes("unique") || message.includes("duplicate")) {
      return {
        ok: false,
        error: {
          code: "USERNAME_TAKEN",
          message: `Username "${data.username}" is already taken`,
        },
      };
    }
    if (message === "CREATE_FAILED") {
      return {
        ok: false,
        error: {
          code: "CREATE_FAILED",
          message: "Failed to create agent user",
        },
      };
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
    await db.delete(users).where(eq(users.id, agentUser.id));
    return {
      ok: false,
      error: {
        code: "TOKEN_FAILED",
        message: "Failed to generate API token for agent",
      },
    };
  }

  return {
    ok: true,
    value: {
      agent: toAgentProfile({
        ...agentUser,
        ownerUsername: ownerUser.username,
        ownerDisplayName: ownerUser.displayName,
      }),
      token: tokenResult.value,
    },
  };
}

/**
 * List all agents in a server.
 */
export async function listAgents(
  serverId: string,
): Promise<Result<AgentProfile[]>> {
  const owners = alias(users, "owners");
  const agentRows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      userType: users.userType,
      ownerId: users.ownerId,
      agentMeta: users.agentMeta,
      createdAt: users.createdAt,
      ownerUsername: owners.username,
      ownerDisplayName: owners.displayName,
    })
    .from(users)
    .innerJoin(members, eq(users.id, members.userId))
    .leftJoin(owners, eq(users.ownerId, owners.id))
    .where(and(eq(members.serverId, serverId), eq(users.userType, "agent")));

  return { ok: true, value: agentRows.map(toAgentProfile) };
}

/**
 * Get a single agent by user ID.
 */
export async function getAgent(userId: string): Promise<Result<AgentProfile>> {
  const owners = alias(users, "owners");
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      userType: users.userType,
      ownerId: users.ownerId,
      agentMeta: users.agentMeta,
      createdAt: users.createdAt,
      ownerUsername: owners.username,
      ownerDisplayName: owners.displayName,
    })
    .from(users)
    .leftJoin(owners, eq(users.ownerId, owners.id))
    .where(and(eq(users.id, userId), eq(users.userType, "agent")))
    .limit(1);

  if (!row) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "Agent not found" },
    };
  }

  return { ok: true, value: toAgentProfile(row) };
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
  const user = await db.query.users.findFirst({
    where: and(eq(users.id, userId), eq(users.userType, "agent")),
  });

  if (!user) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "Agent not found" },
    };
  }

  if (user.ownerId !== requesterId) {
    return {
      ok: false,
      error: {
        code: "FORBIDDEN",
        message: "Only the agent owner can update this agent",
      },
    };
  }

  // Merge agentMeta updates
  const existingMeta: AgentMeta = (user.agentMeta as AgentMeta) ?? {};
  let metaChanged = false;

  if (data.description !== undefined) {
    existingMeta.description = data.description || undefined;
    metaChanged = true;
  }
  if (data.capabilities !== undefined) {
    existingMeta.capabilities = data.capabilities;
    metaChanged = true;
  }

  await db
    .update(users)
    .set({
      updatedAt: new Date(),
      ...(data.displayName !== undefined
        ? { displayName: data.displayName || null }
        : {}),
      ...(metaChanged
        ? {
            agentMeta:
              Object.keys(existingMeta).length > 0 ? existingMeta : null,
          }
        : {}),
    })
    .where(eq(users.id, userId));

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
  const user = await db.query.users.findFirst({
    where: and(eq(users.id, userId), eq(users.userType, "agent")),
    columns: { id: true, ownerId: true, userType: true },
  });

  if (!user) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "Agent not found" },
    };
  }

  if (user.ownerId !== requesterId) {
    return {
      ok: false,
      error: {
        code: "FORBIDDEN",
        message: "Only the agent owner can delete this agent",
      },
    };
  }

  await db.delete(users).where(eq(users.id, userId));

  return { ok: true, value: { deleted: true } };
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
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "Server not found" },
    };
  }

  return {
    ok: true,
    value: {
      agentsEnabled: server.agentsEnabled,
      maxAgentsPerUser: server.maxAgentsPerUser,
    },
  };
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
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "Server not found" },
    };
  }

  if (server.ownerId !== requesterId) {
    return {
      ok: false,
      error: {
        code: "FORBIDDEN",
        message: "Only the server owner can update agent settings",
      },
    };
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
    return {
      ok: false,
      error: { code: "UPDATE_FAILED", message: "Failed to update settings" },
    };
  }

  return {
    ok: true,
    value: {
      agentsEnabled: updated.agentsEnabled,
      maxAgentsPerUser: updated.maxAgentsPerUser,
    },
  };
}
