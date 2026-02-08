// Permission utilities for role-based access control
// Pure utility functions are imported from @commune/permissions

import {
  db,
  members,
  memberRoles,
  roles,
  channelPermissionOverrides,
  channels,
  globalAdmins,
} from "@commune/db";
import { eq, and, desc, sql, inArray, isNull } from "drizzle-orm";
import { Permissions } from "@commune/types";
import {
  computePermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  getHighestRolePosition,
  canManageRole,
} from "@commune/permissions";
import type {
  PermissionError,
  PermissionResult,
  UserPermissions,
} from "@commune/permissions";

// Re-export pure utilities and types from shared package
export {
  computePermissions,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  getHighestRolePosition,
  canManageRole,
};

export type { PermissionError, PermissionResult, UserPermissions };

/**
 * F020: Check if user is a global admin
 * Global admins automatically have ADMINISTRATOR permission in all servers
 */
export async function isGlobalAdmin(userId: string): Promise<boolean> {
  const admin = await db.query.globalAdmins.findFirst({
    where: and(eq(globalAdmins.userId, userId), isNull(globalAdmins.revokedAt)),
  });
  return !!admin;
}

/**
 * Check if user is a member of a server
 */
export async function checkMembership(
  userId: string,
  serverId: string,
): Promise<PermissionResult<true>> {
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

  return { ok: true, value: true };
}

/**
 * Get a user's combined permissions, role IDs, and highest role position for a server
 * This is the main function to use for permission checking
 * F020: Global admins automatically have ADMINISTRATOR permission in all servers
 */
export async function getUserServerPermissions(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  // F020: Check if user is a global admin first (has ADMINISTRATOR in all servers)
  if (await isGlobalAdmin(userId)) {
    return {
      ok: true,
      value: {
        isMember: true,
        permissions: Permissions.ADMINISTRATOR, // All permission bits set
        roleIds: [],
        highestPosition: 999999, // Higher than any role position
      },
    };
  }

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

  // Get user's assigned roles with their permissions and positions
  const userRoles = await db
    .select({
      roleId: roles.id,
      permissions: roles.permissions,
      position: roles.position,
    })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId)),
    )
    .orderBy(desc(roles.position));

  // Get the @everyone role (always applies to all members)
  const everyoneRole = await db.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
  });

  // Compute combined permissions: @everyone + all assigned roles
  const allPermissions = [
    everyoneRole?.permissions ?? 0n,
    ...userRoles.map((r) => r.permissions),
  ];
  const combinedPermissions = computePermissions(allPermissions);

  // Get role IDs (including @everyone)
  const roleIds = userRoles.map((r) => r.roleId);
  if (everyoneRole) {
    roleIds.push(everyoneRole.id);
  }

  // Get highest position (from assigned roles, not @everyone)
  const highestPosition =
    userRoles.length > 0
      ? getHighestRolePosition(userRoles)
      : (everyoneRole?.position ?? 0);

  return {
    ok: true,
    value: {
      isMember: true,
      permissions: combinedPermissions,
      roleIds,
      highestPosition,
    },
  };
}

/**
 * Check if user has a specific permission in a server
 * Returns detailed error if not
 */
export async function checkPermission(
  userId: string,
  serverId: string,
  required: bigint,
  errorMessage: string,
): Promise<PermissionResult<true>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (!hasPermission(permResult.value.permissions, required)) {
    return {
      ok: false,
      error: { code: "PERMISSION_DENIED", message: errorMessage },
    };
  }

  return { ok: true, value: true };
}

/**
 * Check if user can manage roles in a server (MANAGE_ROLES or ADMINISTRATOR)
 */
export async function checkManageRolesPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (!hasPermission(permResult.value.permissions, Permissions.MANAGE_ROLES)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to manage roles",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can manage channels in a server (MANAGE_CHANNELS or ADMINISTRATOR)
 */
export async function checkManageChannelsPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.MANAGE_CHANNELS)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to manage channels",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can send messages in a server (SEND_MESSAGES or ADMINISTRATOR)
 */
export async function checkSendMessagesPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (!hasPermission(permResult.value.permissions, Permissions.SEND_MESSAGES)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to send messages in this channel",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can manage messages in a server (MANAGE_MESSAGES or ADMINISTRATOR)
 */
export async function checkManageMessagesPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.MANAGE_MESSAGES)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to manage messages",
      },
    };
  }

  return permResult;
}

/**
 * Compute effective permissions for a specific channel, applying channel-level overrides
 * Formula: (base_permissions & ~deny) | allow
 *
 * This function applies channel permission overrides for each of the user's roles.
 * Overrides are processed by role position (highest first), then allow and deny are combined.
 */
export async function getChannelPermissions(
  userId: string,
  channelId: string,
): Promise<PermissionResult<bigint>> {
  // Get channel info to find serverId
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "PERMISSION_DENIED", message: "Channel not found" },
    };
  }

  // Get user's base server permissions
  const permResult = await getUserServerPermissions(userId, channel.serverId);
  if (!permResult.ok) return permResult;

  const { permissions: basePermissions, roleIds } = permResult.value;

  // ADMINISTRATOR bypasses all channel overrides
  if ((basePermissions & Permissions.ADMINISTRATOR) !== 0n) {
    return { ok: true, value: basePermissions };
  }

  // Get all channel overrides for the user's roles
  const overrides = await db
    .select({
      roleId: channelPermissionOverrides.roleId,
      allow: channelPermissionOverrides.allow,
      deny: channelPermissionOverrides.deny,
      position: roles.position,
    })
    .from(channelPermissionOverrides)
    .innerJoin(roles, eq(channelPermissionOverrides.roleId, roles.id))
    .where(
      and(
        eq(channelPermissionOverrides.channelId, channelId),

        sql`${channelPermissionOverrides.roleId} IN (${sql.join(
          roleIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      ),
    )
    .orderBy(desc(roles.position)); // Higher position roles take precedence

  // Combine all overrides (allow and deny are cumulative across roles)
  let combinedAllow = 0n;
  let combinedDeny = 0n;

  for (const override of overrides) {
    combinedAllow |= override.allow;
    combinedDeny |= override.deny;
  }

  // Apply overrides to base permissions
  // deny takes precedence over allow for the same permission
  const effectivePermissions =
    (basePermissions & ~combinedDeny) | combinedAllow;

  return { ok: true, value: effectivePermissions };
}

/**
 * Check if user has a specific permission in a channel (with overrides)
 */
export async function checkChannelPermission(
  userId: string,
  channelId: string,
  required: bigint,
  errorMessage: string,
): Promise<PermissionResult<true>> {
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) return permResult;

  if (!hasPermission(permResult.value, required)) {
    return {
      ok: false,
      error: { code: "PERMISSION_DENIED", message: errorMessage },
    };
  }

  return { ok: true, value: true };
}

/**
 * Check if user can attach files in a server (ATTACH_FILES or ADMINISTRATOR)
 */
export async function checkAttachFilesPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (!hasPermission(permResult.value.permissions, Permissions.ATTACH_FILES)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to attach files",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can use soundboard in a server (USE_SOUNDBOARD or ADMINISTRATOR)
 * F027: Soundboard feature
 */
export async function checkUseSoundboardPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.USE_SOUNDBOARD)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to use the soundboard",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can manage soundboard in a server (MANAGE_SOUNDBOARD or ADMINISTRATOR)
 * F027: Soundboard feature
 */
export async function checkManageSoundboardPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.MANAGE_SOUNDBOARD)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to manage the soundboard",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can use visual effects in a server (USE_VISUAL_EFFECTS or ADMINISTRATOR)
 * F028: Visual Effects feature
 */
export async function checkUseVisualEffectsPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.USE_VISUAL_EFFECTS)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to use visual effects",
      },
    };
  }

  return permResult;
}

/**
 * Check if a user has VIEW_CHANNELS permission for a specific channel.
 * Used as a fallback when getViewableChannelIds may have missed a channel.
 * Validates the channel exists, belongs to the server, and is type 'text',
 * then computes effective permissions with channel overrides.
 */
export async function checkChannelViewPermission(
  userId: string,
  serverId: string,
  channelId: string,
): Promise<PermissionResult<true>> {
  // Verify channel exists, belongs to this server, and is text type
  const channel = await db.query.channels.findFirst({
    where: and(
      eq(channels.id, channelId),
      eq(channels.serverId, serverId),
      eq(channels.type, "text"),
    ),
  });

  if (!channel) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "Channel not found or not accessible",
      },
    };
  }

  // Get user's base server permissions
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  const { permissions: basePerms, roleIds } = permResult.value;

  // ADMINISTRATOR can see all channels
  if (hasPermission(basePerms, Permissions.ADMINISTRATOR)) {
    return { ok: true, value: true };
  }

  // Get channel overrides for user's roles
  const overrides = await db
    .select({
      allow: channelPermissionOverrides.allow,
      deny: channelPermissionOverrides.deny,
    })
    .from(channelPermissionOverrides)
    .where(
      and(
        eq(channelPermissionOverrides.channelId, channelId),
        inArray(channelPermissionOverrides.roleId, roleIds),
      ),
    );

  let combinedAllow = 0n;
  let combinedDeny = 0n;
  for (const override of overrides) {
    combinedAllow |= override.allow;
    combinedDeny |= override.deny;
  }

  const effectivePerms = (basePerms & ~combinedDeny) | combinedAllow;

  if (hasPermission(effectivePerms, Permissions.VIEW_CHANNELS)) {
    return { ok: true, value: true };
  }

  return {
    ok: false,
    error: {
      code: "PERMISSION_DENIED",
      message: "Cannot view this channel",
    },
  };
}

/**
 * Get all channel IDs in a server that the user has VIEW_CHANNELS permission for (F010)
 * This respects channel-level permission overrides
 */
export async function getViewableChannelIds(
  userId: string,
  serverId: string,
): Promise<PermissionResult<string[]>> {
  // 1. Check membership and get base permissions
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  const { permissions: basePerms, roleIds } = permResult.value;

  // 2. Get all text channels in server (voice channels don't have searchable messages)
  const serverChannels = await db.query.channels.findMany({
    where: and(eq(channels.serverId, serverId), eq(channels.type, "text")),
  });

  // 3. ADMINISTRATOR can see all channels
  if (hasPermission(basePerms, Permissions.ADMINISTRATOR)) {
    return { ok: true, value: serverChannels.map((c) => c.id) };
  }

  // 4. Get all channel overrides for the user's roles in one query
  const channelIds = serverChannels.map((c) => c.id);
  if (channelIds.length === 0) {
    return { ok: true, value: [] };
  }

  const overrides = await db
    .select({
      channelId: channelPermissionOverrides.channelId,
      allow: channelPermissionOverrides.allow,
      deny: channelPermissionOverrides.deny,
    })
    .from(channelPermissionOverrides)
    .where(
      and(
        inArray(channelPermissionOverrides.channelId, channelIds),
        inArray(channelPermissionOverrides.roleId, roleIds),
      ),
    );

  // 6. Group overrides by channel
  const overridesByChannel = new Map<string, { allow: bigint; deny: bigint }>();
  for (const override of overrides) {
    const existing = overridesByChannel.get(override.channelId) || {
      allow: 0n,
      deny: 0n,
    };
    existing.allow |= override.allow;
    existing.deny |= override.deny;
    overridesByChannel.set(override.channelId, existing);
  }

  // 7. Compute effective permissions for each channel
  const viewableIds: string[] = [];
  for (const channel of serverChannels) {
    const override = overridesByChannel.get(channel.id);
    let effectivePerms = basePerms;

    if (override) {
      // Apply overrides: (base_perms & ~deny) | allow
      effectivePerms = (basePerms & ~override.deny) | override.allow;
    }

    if (hasPermission(effectivePerms, Permissions.VIEW_CHANNELS)) {
      viewableIds.push(channel.id);
    }
  }

  return { ok: true, value: viewableIds };
}
