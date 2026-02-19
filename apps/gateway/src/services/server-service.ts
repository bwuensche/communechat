// Server business logic and operations

import {
  db,
  servers,
  members,
  roles,
  memberRoles,
  invites,
  categories,
  channels,
} from "@commune/db";
import type {
  ServerRecord,
  MemberRecord,
  RoleRecord,
  InviteRecord,
  ChannelRecord,
} from "@commune/db";
import { eq, and, isNull, sql } from "drizzle-orm";
import type { Server, Member, Role, Invite, Channel } from "@commune/types";
import { Permissions, DEFAULT_PERMISSIONS } from "@commune/types";
import { generateUniqueInviteCode } from "../lib/invite-codes";
import { recomputePermissionProjectionsForMember } from "../lib/permissions-projection";

// Error types
export type ServerErrorCode =
  | "SERVER_NOT_FOUND"
  | "NOT_MEMBER"
  | "NOT_OWNER"
  | "PERMISSION_DENIED"
  | "INVALID_NAME"
  | "INVITE_NOT_FOUND"
  | "INVITE_EXPIRED"
  | "INVITE_EXHAUSTED"
  | "ALREADY_MEMBER"
  | "CANNOT_LEAVE_AS_OWNER";

export interface ServerError {
  code: ServerErrorCode;
  message: string;
}

export type ServerResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ServerError };

async function refreshMemberPermissionProjections(
  serverId: string,
  userId: string,
): Promise<void> {
  try {
    await recomputePermissionProjectionsForMember(serverId, userId);
  } catch (error) {
    console.error(
      "Failed to refresh permission projections for server member:",
      { serverId, userId },
      error,
    );
  }
}

// Transform database records to public types
function serverToPublic(record: ServerRecord): Server {
  return {
    id: record.id,
    name: record.name,
    iconUrl: record.iconUrl,
    description: record.description,
    ownerId: record.ownerId,
    deletedAt: record.deletedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function roleToPublic(record: RoleRecord): Role {
  return {
    id: record.id,
    serverId: record.serverId,
    name: record.name,
    color: record.color,
    permissions: record.permissions,
    position: record.position,
    isDefault: record.isDefault,
    createdAt: record.createdAt,
  };
}

function channelToPublic(record: ChannelRecord): Channel {
  return {
    id: record.id,
    serverId: record.serverId,
    categoryId: record.categoryId,
    name: record.name,
    type: record.type as "text" | "voice",
    topic: record.topic,
    position: record.position,
    createdAt: record.createdAt,
  };
}

/**
 * Create a new server with default structures
 * - Creates server
 * - Adds creator as member and owner
 * - Creates @everyone role with default permissions
 * - Creates "General" category and "general" channel
 */
export async function createServer(
  userId: string,
  name: string,
  description: string | null,
  iconUrl: string | null,
): Promise<
  ServerResult<{ server: Server; defaultChannel: Channel; defaultRole: Role }>
> {
  // Validate name
  if (!name || name.trim().length === 0) {
    return {
      ok: false,
      error: { code: "INVALID_NAME", message: "Server name is required" },
    };
  }

  try {
    // Use transaction for atomicity
    const result = await db.transaction(async (tx) => {
      // 1. Create server
      const [newServer] = await tx
        .insert(servers)
        .values({
          name: name.trim(),
          description,
          iconUrl,
          ownerId: userId,
        })
        .returning();

      if (!newServer) throw new Error("Failed to create server");

      // 2. Add creator as member
      await tx.insert(members).values({
        userId,
        serverId: newServer.id,
      });

      // 3. Create @everyone role with default permissions
      const [everyoneRole] = await tx
        .insert(roles)
        .values({
          serverId: newServer.id,
          name: "@everyone",
          color: null,
          permissions: DEFAULT_PERMISSIONS,
          position: 0,
          isDefault: true,
        })
        .returning();

      // 4. Create owner role with admin permissions
      const [ownerRole] = await tx
        .insert(roles)
        .values({
          serverId: newServer.id,
          name: "Owner",
          color: "#1cadb3",
          permissions: Permissions.ADMINISTRATOR,
          position: 1,
          isDefault: false,
        })
        .returning();

      if (!ownerRole) throw new Error("Failed to create owner role");

      // 5. Assign owner role to creator
      await tx.insert(memberRoles).values({
        userId,
        serverId: newServer.id,
        roleId: ownerRole.id,
      });

      // 6. Create "General" category
      const [generalCategory] = await tx
        .insert(categories)
        .values({
          serverId: newServer.id,
          name: "General",
          position: 0,
        })
        .returning();

      if (!generalCategory)
        throw new Error("Failed to create general category");

      // 7. Create "general" text channel
      const [generalChannel] = await tx
        .insert(channels)
        .values({
          serverId: newServer.id,
          categoryId: generalCategory.id,
          name: "general",
          type: "text",
          topic: "Welcome to the server!",
          position: 0,
        })
        .returning();

      if (!generalChannel) throw new Error("Failed to create general channel");

      return {
        server: serverToPublic(newServer),
        defaultChannel: channelToPublic(generalChannel),
        defaultRole: roleToPublic(everyoneRole!),
      };
    });

    // Seed projections for the owner member.
    await refreshMemberPermissionProjections(result.server.id, userId);

    return { ok: true, value: result };
  } catch (error) {
    console.error("Failed to create server:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to create server",
      },
    };
  }
}

/**
 * Get all servers for a user
 */
export async function getUserServers(
  userId: string,
): Promise<ServerResult<Server[]>> {
  try {
    const userServers = await db
      .select({
        server: servers,
      })
      .from(members)
      .innerJoin(servers, eq(members.serverId, servers.id))
      .where(and(eq(members.userId, userId), isNull(servers.deletedAt)));

    return {
      ok: true,
      value: userServers.map((row) => serverToPublic(row.server)),
    };
  } catch (error) {
    console.error("Failed to get user servers:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to fetch servers",
      },
    };
  }
}

/**
 * Check if user is a member of a server
 */
export async function checkServerMembership(
  userId: string,
  serverId: string,
): Promise<ServerResult<void>> {
  try {
    const membership = await db.query.members.findFirst({
      where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
    });

    if (!membership) {
      return {
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      };
    }

    return { ok: true, value: undefined };
  } catch (error) {
    console.error("Failed to check server membership:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to verify membership",
      },
    };
  }
}

/**
 * Get detailed server info (requires membership)
 */
export async function getServerDetails(
  serverId: string,
  userId: string,
): Promise<
  ServerResult<{
    server: Server;
    member: Member;
    channels: Channel[];
    roles: Role[];
  }>
> {
  try {
    // Check membership
    const membership = await db.query.members.findFirst({
      where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
    });

    if (!membership) {
      return {
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      };
    }

    // Get server (check not deleted)
    const server = await db.query.servers.findFirst({
      where: and(eq(servers.id, serverId), isNull(servers.deletedAt)),
    });

    if (!server) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    // Get channels and roles in parallel
    const [serverChannels, serverRoles] = await Promise.all([
      db.query.channels.findMany({
        where: eq(channels.serverId, serverId),
        orderBy: (channels, { asc }) => [asc(channels.position)],
      }),
      db.query.roles.findMany({
        where: eq(roles.serverId, serverId),
        orderBy: (roles, { desc }) => [desc(roles.position)],
      }),
    ]);

    // Get user's role IDs
    const userRoleIds = await db
      .select({ roleId: memberRoles.roleId })
      .from(memberRoles)
      .where(
        and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId)),
      );

    const member: Member = {
      userId: membership.userId,
      serverId: membership.serverId,
      nickname: membership.nickname,
      roleIds: userRoleIds.map((r) => r.roleId),
      joinedAt: membership.joinedAt,
    };

    return {
      ok: true,
      value: {
        server: serverToPublic(server),
        member,
        channels: serverChannels.map(channelToPublic),
        roles: serverRoles.map(roleToPublic),
      },
    };
  } catch (error) {
    console.error("Failed to get server details:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to fetch server details",
      },
    };
  }
}

/**
 * Update server (owner only)
 */
export async function updateServer(
  serverId: string,
  userId: string,
  updates: {
    name?: string;
    description?: string | null;
    iconUrl?: string | null;
  },
): Promise<ServerResult<Server>> {
  try {
    // Check ownership
    const server = await db.query.servers.findFirst({
      where: and(eq(servers.id, serverId), isNull(servers.deletedAt)),
    });

    if (!server) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    if (server.ownerId !== userId) {
      return {
        ok: false,
        error: {
          code: "NOT_OWNER",
          message: "Only the owner can update the server",
        },
      };
    }

    // Perform update
    const [updated] = await db
      .update(servers)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(servers.id, serverId))
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    return { ok: true, value: serverToPublic(updated) };
  } catch (error) {
    console.error("Failed to update server:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to update server",
      },
    };
  }
}

/**
 * Soft delete server (owner only)
 */
export async function deleteServer(
  serverId: string,
  userId: string,
): Promise<ServerResult<void>> {
  try {
    const server = await db.query.servers.findFirst({
      where: eq(servers.id, serverId),
    });

    if (!server) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    if (server.ownerId !== userId) {
      return {
        ok: false,
        error: {
          code: "NOT_OWNER",
          message: "Only the owner can delete the server",
        },
      };
    }

    // Soft delete
    await db
      .update(servers)
      .set({ deletedAt: new Date() })
      .where(eq(servers.id, serverId));

    return { ok: true, value: undefined };
  } catch (error) {
    console.error("Failed to delete server:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to delete server",
      },
    };
  }
}

/**
 * Create invite link (requires membership)
 */
export async function createInvite(
  serverId: string,
  userId: string,
  maxUses: number | null,
  expiresIn: number | null, // seconds
): Promise<
  ServerResult<{
    code: string;
    url: string;
    expiresAt: Date | null;
    maxUses: number | null;
  }>
> {
  try {
    // Check membership
    const membership = await db.query.members.findFirst({
      where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
    });

    if (!membership) {
      return {
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      };
    }

    // Generate unique code
    const code = await generateUniqueInviteCode();

    // Calculate expiration
    const expiresAt = expiresIn
      ? new Date(Date.now() + expiresIn * 1000)
      : null;

    // Insert invite
    await db.insert(invites).values({
      serverId,
      code,
      createdBy: userId,
      maxUses,
      uses: 0,
      expiresAt,
    });

    const BASE_URL = process.env.BASE_URL || "http://localhost:5173";
    const url = `${BASE_URL}/invite/${code}`;

    return {
      ok: true,
      value: { code, url, expiresAt, maxUses },
    };
  } catch (error) {
    console.error("Failed to create invite:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to create invite",
      },
    };
  }
}

/**
 * Join server via invite code
 */
export async function joinServerViaInvite(
  code: string,
  userId: string,
): Promise<ServerResult<{ server: Server; member: Member }>> {
  try {
    // Find invite
    const invite = await db.query.invites.findFirst({
      where: eq(invites.code, code),
    });

    if (!invite) {
      return {
        ok: false,
        error: { code: "INVITE_NOT_FOUND", message: "Invalid invite code" },
      };
    }

    // Check expiration
    if (invite.expiresAt && invite.expiresAt < new Date()) {
      return {
        ok: false,
        error: { code: "INVITE_EXPIRED", message: "This invite has expired" },
      };
    }

    // Check max uses
    if (invite.maxUses && invite.uses >= invite.maxUses) {
      return {
        ok: false,
        error: {
          code: "INVITE_EXHAUSTED",
          message: "This invite has been used up",
        },
      };
    }

    // Check if already member
    const existingMember = await db.query.members.findFirst({
      where: and(
        eq(members.serverId, invite.serverId),
        eq(members.userId, userId),
      ),
    });

    if (existingMember) {
      return {
        ok: false,
        error: { code: "ALREADY_MEMBER", message: "You are already a member" },
      };
    }

    // Join server and increment uses
    await db.transaction(async (tx) => {
      // Add member
      await tx.insert(members).values({
        userId,
        serverId: invite.serverId,
      });

      // Increment uses
      await tx
        .update(invites)
        .set({ uses: sql`${invites.uses} + 1` })
        .where(eq(invites.id, invite.id));
    });

    // Seed projections for the newly joined member.
    await refreshMemberPermissionProjections(invite.serverId, userId);

    // Fetch server details
    const server = await db.query.servers.findFirst({
      where: eq(servers.id, invite.serverId),
    });

    if (!server) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    const member: Member = {
      userId,
      serverId: invite.serverId,
      nickname: null,
      roleIds: [],
      joinedAt: new Date(),
    };

    return {
      ok: true,
      value: {
        server: serverToPublic(server),
        member,
      },
    };
  } catch (error) {
    console.error("Failed to join server:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to join server",
      },
    };
  }
}

/**
 * Get invite details for preview (no auth required)
 */
export async function getInviteDetails(code: string): Promise<
  ServerResult<{
    server: {
      id: string;
      name: string;
      iconUrl: string | null;
      description: string | null;
      memberCount: number;
    };
    invite: { code: string; expiresAt: Date | null };
  }>
> {
  try {
    // Find invite with server
    const invite = await db.query.invites.findFirst({
      where: eq(invites.code, code),
    });

    if (!invite) {
      return {
        ok: false,
        error: { code: "INVITE_NOT_FOUND", message: "Invalid invite code" },
      };
    }

    // Check expiration
    if (invite.expiresAt && invite.expiresAt < new Date()) {
      return {
        ok: false,
        error: { code: "INVITE_EXPIRED", message: "This invite has expired" },
      };
    }

    // Check max uses
    if (invite.maxUses && invite.uses >= invite.maxUses) {
      return {
        ok: false,
        error: {
          code: "INVITE_EXHAUSTED",
          message: "This invite has been used up",
        },
      };
    }

    // Get server (check not deleted)
    const server = await db.query.servers.findFirst({
      where: and(eq(servers.id, invite.serverId), isNull(servers.deletedAt)),
    });

    if (!server) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    // Get member count
    const memberCountResult = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(members)
      .where(eq(members.serverId, server.id));
    const memberCount = memberCountResult[0]?.count ?? 0;

    return {
      ok: true,
      value: {
        server: {
          id: server.id,
          name: server.name,
          iconUrl: server.iconUrl,
          description: server.description,
          memberCount,
        },
        invite: {
          code: invite.code,
          expiresAt: invite.expiresAt,
        },
      },
    };
  } catch (error) {
    console.error("Failed to get invite details:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to get invite details",
      },
    };
  }
}

/**
 * Leave server (non-owners only)
 */
export async function leaveServer(
  serverId: string,
  userId: string,
): Promise<ServerResult<void>> {
  try {
    // Check if owner
    const server = await db.query.servers.findFirst({
      where: eq(servers.id, serverId),
    });

    if (!server) {
      return {
        ok: false,
        error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
      };
    }

    if (server.ownerId === userId) {
      return {
        ok: false,
        error: {
          code: "CANNOT_LEAVE_AS_OWNER",
          message:
            "Owners cannot leave. Transfer ownership or delete the server.",
        },
      };
    }

    // Delete membership (CASCADE will delete member_roles)
    await db
      .delete(members)
      .where(and(eq(members.serverId, serverId), eq(members.userId, userId)));

    return { ok: true, value: undefined };
  } catch (error) {
    console.error("Failed to leave server:", error);
    return {
      ok: false,
      error: {
        code: "SERVER_NOT_FOUND",
        message: "Failed to leave server",
      },
    };
  }
}
