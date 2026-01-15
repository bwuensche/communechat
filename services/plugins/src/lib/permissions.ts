// Permission utilities for plugin operations
// Follows the pattern from services/chat/src/lib/permissions.ts

import { db, members, memberRoles, roles } from '@commune/db';
import { eq, and, desc } from 'drizzle-orm';
import { Permissions } from '@commune/types';
import {
  computePermissions,
  hasPermission,
  type PermissionError,
} from '@commune/permissions';

// Plugin-specific error type
export type PluginPermissionErrorCode = 'NOT_MEMBER' | 'PERMISSION_DENIED';

export interface PluginPermissionError {
  code: PluginPermissionErrorCode;
  message: string;
}

export type PluginPermissionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: PluginPermissionError };

/**
 * Check if user is a member of a server
 */
export async function checkMembership(
  userId: string,
  serverId: string
): Promise<PluginPermissionResult<true>> {
  const membership = await db.query.members.findFirst({
    where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
  });

  if (!membership) {
    return {
      ok: false,
      error: { code: 'NOT_MEMBER', message: 'You are not a member of this server' },
    };
  }

  return { ok: true, value: true };
}

/**
 * Get a user's combined permissions for a server
 */
async function getUserServerPermissions(
  userId: string,
  serverId: string
): Promise<PluginPermissionResult<bigint>> {
  // Check membership
  const membership = await db.query.members.findFirst({
    where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
  });

  if (!membership) {
    return {
      ok: false,
      error: { code: 'NOT_MEMBER', message: 'You are not a member of this server' },
    };
  }

  // Get user's assigned roles with their permissions
  const userRoles = await db
    .select({
      roleId: roles.id,
      permissions: roles.permissions,
      position: roles.position,
    })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId))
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

  return { ok: true, value: combinedPermissions };
}

/**
 * Check if user has ADMINISTRATOR permission in a server
 * Required for installing/uninstalling/configuring plugins
 */
export async function checkAdministratorPermission(
  userId: string,
  serverId: string
): Promise<PluginPermissionResult<true>> {
  const permResult = await getUserServerPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  if (!hasPermission(permResult.value, Permissions.ADMINISTRATOR)) {
    return {
      ok: false,
      error: {
        code: 'PERMISSION_DENIED',
        message: 'You need Administrator permission to manage plugins',
      },
    };
  }

  return { ok: true, value: true };
}
