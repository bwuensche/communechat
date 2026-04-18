// Server, channel, and member factories for creating test data

import { testDb } from "../db";
import {
  servers,
  channels,
  categories,
  members,
  roles,
  memberRoles,
  memberServerPermissions,
  type ServerRecord,
  type ChannelRecord,
  type CategoryRecord,
  type MemberRecord,
  type RoleRecord,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions, DEFAULT_PERMISSIONS } from "@commune/types";

// Counter for unique names
let serverCounter = 0;
let channelCounter = 0;
let categoryCounter = 0;

export interface CreateTestServerOptions {
  name?: string;
  ownerId: string;
  description?: string | null;
  iconUrl?: string | null;
  createDefaultChannel?: boolean;
  createDefaultRole?: boolean;
}

export interface CreateTestServerResult {
  server: ServerRecord;
  defaultChannel?: ChannelRecord;
  defaultRole?: RoleRecord;
  ownerMember: MemberRecord;
}

/**
 * Create a test server with owner membership
 */
export async function createTestServer(
  options: CreateTestServerOptions,
): Promise<CreateTestServerResult> {
  serverCounter++;

  const name = options.name ?? `Test Server ${serverCounter}`;

  // Create the server
  const [server] = await testDb
    .insert(servers)
    .values({
      name,
      ownerId: options.ownerId,
      description: options.description ?? null,
      iconUrl: options.iconUrl ?? null,
    })
    .returning();

  if (!server) {
    throw new Error("Failed to create test server");
  }

  // Create owner's membership
  const [ownerMember] = await testDb
    .insert(members)
    .values({
      userId: options.ownerId,
      serverId: server.id,
    })
    .returning();

  if (!ownerMember) {
    throw new Error("Failed to create owner membership");
  }

  let defaultRole: RoleRecord | undefined;
  let defaultChannel: ChannelRecord | undefined;

  // Create default @everyone role if requested
  if (options.createDefaultRole !== false) {
    [defaultRole] = await testDb
      .insert(roles)
      .values({
        serverId: server.id,
        name: "@everyone",
        isDefault: true,
        position: 0,
        permissions: DEFAULT_PERMISSIONS,
      })
      .returning();

    // Assign default role to owner
    if (defaultRole) {
      await testDb.insert(memberRoles).values({
        userId: options.ownerId,
        serverId: server.id,
        roleId: defaultRole.id,
      });
    }

    // Create admin role for owner with all permissions
    const [adminRole] = await testDb
      .insert(roles)
      .values({
        serverId: server.id,
        name: "Admin",
        isDefault: false,
        position: 1,
        // Admin has all permissions
        permissions: Permissions.ADMINISTRATOR,
      })
      .returning();

    // Assign admin role to owner
    if (adminRole) {
      await testDb.insert(memberRoles).values({
        userId: options.ownerId,
        serverId: server.id,
        roleId: adminRole.id,
      });
    }
  }

  // Create default #general channel if requested
  if (options.createDefaultChannel !== false) {
    defaultChannel = await createTestChannel({
      serverId: server.id,
      name: "general",
      type: "text",
    });
  }

  // Populate permission projection for the owner
  await computeServerPermissions(options.ownerId, server.id);

  return {
    server,
    defaultChannel,
    defaultRole,
    ownerMember,
  };
}

export interface CreateTestChannelOptions {
  serverId: string;
  name?: string;
  type?: "text" | "voice";
  topic?: string | null;
  categoryId?: string | null;
  position?: number;
}

/**
 * Create a test channel in a server
 */
export async function createTestChannel(
  options: CreateTestChannelOptions,
): Promise<ChannelRecord> {
  channelCounter++;

  const name = options.name ?? `test-channel-${channelCounter}`;

  const [channel] = await testDb
    .insert(channels)
    .values({
      serverId: options.serverId,
      name,
      type: options.type ?? "text",
      topic: options.topic ?? null,
      categoryId: options.categoryId ?? null,
      position: options.position ?? 0,
    })
    .returning();

  if (!channel) {
    throw new Error("Failed to create test channel");
  }

  return channel;
}

export interface CreateTestMemberOptions {
  userId: string;
  serverId: string;
  nickname?: string | null;
  assignDefaultRole?: boolean;
}

/**
 * Add a user as a member of a server
 */
export async function createTestMember(
  options: CreateTestMemberOptions,
): Promise<MemberRecord> {
  const [member] = await testDb
    .insert(members)
    .values({
      userId: options.userId,
      serverId: options.serverId,
      nickname: options.nickname ?? null,
    })
    .returning();

  if (!member) {
    throw new Error("Failed to create test member");
  }

  // Assign default role if requested
  if (options.assignDefaultRole !== false) {
    const defaultRole = await testDb.query.roles.findFirst({
      where: eq(roles.serverId, options.serverId),
    });

    if (defaultRole) {
      await testDb.insert(memberRoles).values({
        userId: options.userId,
        serverId: options.serverId,
        roleId: defaultRole.id,
      });
    }
  }

  // Populate permission projection for the new member
  await computeServerPermissions(options.userId, options.serverId);

  return member;
}

/**
 * Compute and store the member_server_permissions projection for a user.
 * Called automatically by createTestServer and createTestMember when roles
 * are assigned. Can also be called manually after modifying roles.
 */
export async function computeServerPermissions(
  userId: string,
  serverId: string,
): Promise<void> {
  const userRoles = await testDb
    .select({ permissions: roles.permissions })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId)),
    );

  let combined = 0n;
  for (const r of userRoles) {
    combined |= r.permissions;
  }

  await testDb
    .insert(memberServerPermissions)
    .values({ userId, serverId, permissions: combined })
    .onConflictDoUpdate({
      target: [
        memberServerPermissions.userId,
        memberServerPermissions.serverId,
      ],
      set: { permissions: combined, computedAt: new Date() },
    });
}

export interface CreateTestCategoryOptions {
  serverId: string;
  name?: string;
  position?: number;
}

/**
 * Create a test category in a server.
 */
export async function createTestCategory(
  options: CreateTestCategoryOptions,
): Promise<CategoryRecord> {
  categoryCounter++;
  const name = options.name ?? `test-category-${categoryCounter}`;

  const [row] = await testDb
    .insert(categories)
    .values({
      serverId: options.serverId,
      name,
      position: options.position ?? 0,
    })
    .returning();

  if (!row) {
    throw new Error("Failed to create test category");
  }

  return row;
}

/**
 * Reset counters (call between test suites if needed)
 */
export function resetServerCounters(): void {
  serverCounter = 0;
  channelCounter = 0;
  categoryCounter = 0;
}
