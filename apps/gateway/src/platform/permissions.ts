// Permission utilities for role-based access control
// Pure utility functions are imported from @commune/permissions

import {
  db,
  members,
  memberRoles,
  memberServerPermissions,
  memberChannelPermissions,
  roles,
  channelPermissionOverrides,
  categories,
  categoryPermissionOverrides,
  channels,
  globalAdmins,
} from "@commune/db";
import { eq, and, desc, inArray, isNull } from "drizzle-orm";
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
import { getCachedOrFetch } from "./request-cache";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "permissions"]);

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
export function isGlobalAdmin(userId: string): Promise<boolean> {
  return getCachedOrFetch(`admin:${userId}`, async () => {
    const admin = await db.query.globalAdmins.findFirst({
      where: and(
        eq(globalAdmins.userId, userId),
        isNull(globalAdmins.revokedAt),
      ),
    });
    return !!admin;
  });
}

/**
 * Check if user is a member of a server
 */
export function checkMembership(
  userId: string,
  serverId: string,
): Promise<PermissionResult<true>> {
  return getCachedOrFetch(`member:${userId}:${serverId}`, async () => {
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
  });
}

type MemberRoleContext = {
  roleId: string;
  position: number;
};

async function getMemberRoleContext(
  userId: string,
  serverId: string,
): Promise<{
  userRoles: MemberRoleContext[];
  everyoneRole: { id: string; position: number } | undefined;
}> {
  const userRoles = await db
    .select({
      roleId: roles.id,
      position: roles.position,
    })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId)),
    )
    .orderBy(desc(roles.position));

  const everyoneRole = await db.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
    columns: {
      id: true,
      position: true,
    },
  });

  return { userRoles, everyoneRole };
}

/**
 * Get a user's combined permissions, role IDs, and highest role position for a server
 * This is the main function to use for permission checking
 * F020: Global admins automatically have ADMINISTRATOR permission in all servers
 */
export function getUserServerPermissions(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  return getCachedOrFetch(`perms:${userId}:${serverId}`, async () => {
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

    // Projection-first read: use precomputed member_server_permissions if present.
    const projectedPerms = await db.query.memberServerPermissions.findFirst({
      where: and(
        eq(memberServerPermissions.userId, userId),
        eq(memberServerPermissions.serverId, serverId),
      ),
      columns: {
        permissions: true,
      },
    });

    if (!projectedPerms) {
      return {
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Permission projection data is unavailable",
        },
      };
    }

    const { userRoles, everyoneRole } = await getMemberRoleContext(
      userId,
      serverId,
    );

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
        permissions: projectedPerms.permissions,
        roleIds,
        highestPosition,
      },
    };
  });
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
 * Resolve effective permissions for a specific channel.
 *
 * Resolution order:
 * 1) precomputed member_channel_permissions row
 * 2) member_server_permissions row when channel has no overrides
 * 3) fail closed if channel has overrides but channel projection is missing
 */
export function getChannelPermissions(
  userId: string,
  channelId: string,
): Promise<PermissionResult<bigint>> {
  return getCachedOrFetch(`chanPerms:${userId}:${channelId}`, async () => {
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

    const { permissions: basePermissions } = permResult.value;

    // ADMINISTRATOR bypasses all channel overrides
    if ((basePermissions & Permissions.ADMINISTRATOR) !== 0n) {
      return { ok: true, value: basePermissions };
    }

    // Projection-first read for channel permissions.
    const projectedPerms = await db.query.memberChannelPermissions.findFirst({
      where: and(
        eq(memberChannelPermissions.userId, userId),
        eq(memberChannelPermissions.serverId, channel.serverId),
        eq(memberChannelPermissions.channelId, channelId),
      ),
      columns: {
        permissions: true,
      },
    });

    if (projectedPerms) {
      return { ok: true, value: projectedPerms.permissions };
    }

    // Fast path for channels without overrides.
    const hasAnyOverrides = await db.query.channelPermissionOverrides.findFirst(
      {
        where: eq(channelPermissionOverrides.channelId, channelId),
        columns: {
          roleId: true,
        },
      },
    );
    if (!hasAnyOverrides) {
      return { ok: true, value: basePermissions };
    }

    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "Channel permission projection data is unavailable",
      },
    };
  });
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
 * Check if user can view artifacts in a server (VIEW_ARTIFACTS or ADMINISTRATOR)
 * F051: Channel-scoped artifacts
 */
export async function checkViewArtifactsPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.VIEW_ARTIFACTS)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to view artifacts",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can upload artifacts in a server (UPLOAD_ARTIFACTS or ADMINISTRATOR)
 * F051: Channel-scoped artifacts
 */
export async function checkUploadArtifactsPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.UPLOAD_ARTIFACTS)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to upload artifacts",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can manage artifacts in a server (MANAGE_ARTIFACTS or ADMINISTRATOR)
 * F051: Channel-scoped artifacts
 */
export async function checkManageArtifactsPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.MANAGE_ARTIFACTS)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to manage artifacts",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can view artifacts in a specific channel (with overrides)
 * F051: Channel-scoped artifacts
 */
export async function checkChannelViewArtifacts(
  userId: string,
  channelId: string,
): Promise<PermissionResult<true>> {
  return checkChannelPermission(
    userId,
    channelId,
    Permissions.VIEW_ARTIFACTS,
    "You do not have permission to view artifacts in this channel",
  );
}

/**
 * Check if user can upload artifacts in a specific channel (with overrides)
 * F051: Channel-scoped artifacts
 */
export async function checkChannelUploadArtifacts(
  userId: string,
  channelId: string,
): Promise<PermissionResult<true>> {
  return checkChannelPermission(
    userId,
    channelId,
    Permissions.UPLOAD_ARTIFACTS,
    "You do not have permission to upload artifacts in this channel",
  );
}

/**
 * Check if user can edit artifacts in a server (EDIT_ARTIFACTS or ADMINISTRATOR)
 * F063: Artifact editor
 *
 * Note: the artifact's author always has an implicit edit fallback regardless
 * of this bit — the route handler must check author identity separately before
 * returning 403 from this helper.
 */
export async function checkEditArtifactsPermission(
  userId: string,
  serverId: string,
): Promise<PermissionResult<UserPermissions>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (
    !hasPermission(permResult.value.permissions, Permissions.EDIT_ARTIFACTS)
  ) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "You do not have permission to edit artifacts",
      },
    };
  }

  return permResult;
}

/**
 * Check if user can edit artifacts in a specific channel (with overrides)
 * F063: Artifact editor — security H-001 must-fix
 *
 * Mirrors `checkChannelUploadArtifacts`; channel-level deny overrides will
 * correctly block edits even for users with server-level EDIT_ARTIFACTS.
 * The route handler must call this helper (not `checkEditArtifactsPermission`)
 * when the artifact has a `channelId`.
 */
export async function checkChannelEditArtifacts(
  userId: string,
  channelId: string,
): Promise<PermissionResult<true>> {
  return checkChannelPermission(
    userId,
    channelId,
    Permissions.EDIT_ARTIFACTS,
    "You do not have permission to edit artifacts in this channel",
  );
}

/**
 * F065: Resolve effective permissions for a specific category.
 *
 * Unlike channels, categories have no precomputed projection table — the
 * override count per category is expected to be small and the four artifact
 * bits dominate usage. We aggregate `category_permission_overrides` at
 * request time joined against the user's assigned roles (+ @everyone), then
 * apply `(base & ~deny) | allow` to the server-scoped base permissions.
 */
export function getCategoryPermissions(
  userId: string,
  categoryId: string,
): Promise<PermissionResult<bigint>> {
  return getCachedOrFetch(`catPerms:${userId}:${categoryId}`, async () => {
    const category = await db.query.categories.findFirst({
      where: eq(categories.id, categoryId),
    });

    if (!category) {
      // Collapsed into a generic PERMISSION_DENIED to avoid ID enumeration,
      // but on-call chasing a reported "cannot view artifact" needs a
      // breadcrumb — debug-level so normal race-after-delete traffic stays
      // quiet and only surfaces when LOG_LEVEL=debug is set for investigation.
      log.debug("Category permission check: category not found", {
        userId,
        categoryId,
      });
      return {
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Category not found" },
      };
    }

    const permResult = await getUserServerPermissions(
      userId,
      category.serverId,
    );
    if (!permResult.ok) return permResult;

    const { permissions: basePermissions, roleIds } = permResult.value;

    // ADMINISTRATOR bypasses category overrides.
    if ((basePermissions & Permissions.ADMINISTRATOR) !== 0n) {
      return { ok: true, value: basePermissions };
    }

    if (roleIds.length === 0) {
      return { ok: true, value: basePermissions };
    }

    const overrides = await db
      .select({
        allow: categoryPermissionOverrides.allow,
        deny: categoryPermissionOverrides.deny,
      })
      .from(categoryPermissionOverrides)
      .where(
        and(
          eq(categoryPermissionOverrides.categoryId, categoryId),
          inArray(categoryPermissionOverrides.roleId, roleIds),
        ),
      );

    if (overrides.length === 0) {
      return { ok: true, value: basePermissions };
    }

    let allowMask = 0n;
    let denyMask = 0n;
    for (const override of overrides) {
      allowMask |= override.allow;
      denyMask |= override.deny;
    }

    const effective = (basePermissions & ~denyMask) | allowMask;
    return { ok: true, value: effective };
  });
}

/**
 * F065: Check if a user has a specific permission on a category (with overrides)
 */
export async function checkCategoryPermission(
  userId: string,
  categoryId: string,
  required: bigint,
  errorMessage: string,
): Promise<PermissionResult<true>> {
  const permResult = await getCategoryPermissions(userId, categoryId);
  if (!permResult.ok) return permResult;

  if (!hasPermission(permResult.value, required)) {
    return {
      ok: false,
      error: { code: "PERMISSION_DENIED", message: errorMessage },
    };
  }

  return { ok: true, value: true };
}

/** F065: Check if user can view artifacts in a specific category (with overrides) */
export async function checkCategoryViewArtifacts(
  userId: string,
  categoryId: string,
): Promise<PermissionResult<true>> {
  return checkCategoryPermission(
    userId,
    categoryId,
    Permissions.VIEW_ARTIFACTS,
    "You do not have permission to view artifacts in this category",
  );
}

/** F065: Check if user can upload artifacts in a specific category (with overrides) */
export async function checkCategoryUploadArtifacts(
  userId: string,
  categoryId: string,
): Promise<PermissionResult<true>> {
  return checkCategoryPermission(
    userId,
    categoryId,
    Permissions.UPLOAD_ARTIFACTS,
    "You do not have permission to upload artifacts in this category",
  );
}

/** F065: Check if user can edit artifacts in a specific category (with overrides) */
export async function checkCategoryEditArtifacts(
  userId: string,
  categoryId: string,
): Promise<PermissionResult<true>> {
  return checkCategoryPermission(
    userId,
    categoryId,
    Permissions.EDIT_ARTIFACTS,
    "You do not have permission to edit artifacts in this category",
  );
}

/** F065: Check if user can manage artifacts in a specific category (with overrides) */
export async function checkCategoryManageArtifacts(
  userId: string,
  categoryId: string,
): Promise<PermissionResult<true>> {
  return checkCategoryPermission(
    userId,
    categoryId,
    Permissions.MANAGE_ARTIFACTS,
    "You do not have permission to manage artifacts in this category",
  );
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

  const channelPermResult = await getChannelPermissions(userId, channelId);
  if (!channelPermResult.ok) {
    return channelPermResult;
  }

  if (hasPermission(channelPermResult.value, Permissions.VIEW_CHANNELS)) {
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
 * This respects channel-level permission overrides.
 * Pass channelType to filter by type (e.g. "text" for search); omit to return all types.
 */
export async function getViewableChannelIds(
  userId: string,
  serverId: string,
  channelType?: "text" | "voice",
): Promise<PermissionResult<string[]>> {
  // 1. Check membership and get base permissions
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  const { permissions: basePerms } = permResult.value;

  // 2. Get channels in server, optionally filtered by type
  const serverChannels = await db.query.channels.findMany({
    where: channelType
      ? and(eq(channels.serverId, serverId), eq(channels.type, channelType))
      : eq(channels.serverId, serverId),
  });

  // 3. ADMINISTRATOR can see all channels
  if (hasPermission(basePerms, Permissions.ADMINISTRATOR)) {
    return { ok: true, value: serverChannels.map((c) => c.id) };
  }

  // 4. Get all channel IDs and early return if server has no channels.
  const channelIds = serverChannels.map((c) => c.id);
  if (channelIds.length === 0) {
    return { ok: true, value: [] };
  }

  // 5. Fetch projected channel permissions in bulk.
  const projectedPerms = await db
    .select({
      channelId: memberChannelPermissions.channelId,
      permissions: memberChannelPermissions.permissions,
    })
    .from(memberChannelPermissions)
    .where(
      and(
        eq(memberChannelPermissions.userId, userId),
        eq(memberChannelPermissions.serverId, serverId),
        inArray(memberChannelPermissions.channelId, channelIds),
      ),
    );

  const projectedByChannel = new Map<string, bigint>();
  for (const projection of projectedPerms) {
    projectedByChannel.set(projection.channelId, projection.permissions);
  }

  // 6. Identify channels without projection rows.
  const missingChannelIds = channelIds.filter(
    (id) => !projectedByChannel.has(id),
  );

  // 7. Fail closed for channels with overrides but missing channel projection rows.
  const channelsMissingProjectionWithOverrides = new Set<string>();
  if (missingChannelIds.length > 0) {
    const channelsWithOverrides = await db
      .select({
        channelId: channelPermissionOverrides.channelId,
      })
      .from(channelPermissionOverrides)
      .where(inArray(channelPermissionOverrides.channelId, missingChannelIds))
      .groupBy(channelPermissionOverrides.channelId);

    for (const row of channelsWithOverrides) {
      channelsMissingProjectionWithOverrides.add(row.channelId);
    }
  }

  // 8. Compute effective permissions for each channel.
  const viewableIds: string[] = [];
  for (const channel of serverChannels) {
    if (channelsMissingProjectionWithOverrides.has(channel.id)) {
      continue;
    }

    const effectivePerms = projectedByChannel.get(channel.id) ?? basePerms;

    if (hasPermission(effectivePerms, Permissions.VIEW_CHANNELS)) {
      viewableIds.push(channel.id);
    }
  }

  return { ok: true, value: viewableIds };
}
