// Role business logic (F005)

import { db, roles, memberRoles, members } from "@commune/db";
import type { RoleRecord } from "@commune/db";
import { eq, and, sql, desc, ne } from "drizzle-orm";
import type { Role } from "@commune/types";
import {
  checkManageRolesPermission,
  checkMembership,
  canManageRole,
  hasPermission,
} from "../../platform/permissions";
import { recomputePermissionProjectionsForServer } from "../../platform/permissions-projection";
import { publishRoleEvent } from "../../platform/pubsub";
import { createAuditLog, captureRoleChanges } from "../admin/audit-service";

// Limits
const MAX_ROLES_PER_SERVER = 50;

async function refreshServerPermissionProjections(
  serverId: string,
): Promise<void> {
  await recomputePermissionProjectionsForServer(serverId);
}

// Error types
export type RoleErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "ROLE_NOT_FOUND"
  | "ROLE_LIMIT_EXCEEDED"
  | "CANNOT_DELETE_DEFAULT"
  | "CANNOT_MODIFY_DEFAULT_NAME"
  | "CANNOT_MODIFY_HIGHER_ROLE"
  | "CANNOT_GRANT_PERMISSIONS"
  | "INVALID_INPUT"
  | "DUPLICATE_NAME";

export interface RoleError {
  code: RoleErrorCode;
  message: string;
}

export type RoleResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: RoleError };

// Transform database record to public type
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

/**
 * Get all roles for a server (requires membership)
 */
export async function getServerRoles(
  serverId: string,
  userId: string,
): Promise<RoleResult<Role[]>> {
  // Check membership
  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return {
      ok: false,
      error: {
        code: memberCheck.error.code,
        message: memberCheck.error.message,
      },
    };
  }

  try {
    const serverRoles = await db.query.roles.findMany({
      where: eq(roles.serverId, serverId),
      orderBy: [desc(roles.position)],
    });

    return { ok: true, value: serverRoles.map(roleToPublic) };
  } catch (error) {
    console.error("Failed to get server roles:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch roles" },
    };
  }
}

/**
 * Get a single role by ID
 */
export async function getRole(
  roleId: string,
  userId: string,
): Promise<RoleResult<Role>> {
  try {
    const role = await db.query.roles.findFirst({
      where: eq(roles.id, roleId),
    });

    if (!role) {
      return {
        ok: false,
        error: { code: "ROLE_NOT_FOUND", message: "Role not found" },
      };
    }

    // Check membership
    const memberCheck = await checkMembership(userId, role.serverId);
    if (!memberCheck.ok) {
      return {
        ok: false,
        error: {
          code: memberCheck.error.code,
          message: memberCheck.error.message,
        },
      };
    }

    return { ok: true, value: roleToPublic(role) };
  } catch (error) {
    console.error("Failed to get role:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch role" },
    };
  }
}

/**
 * Create a new role (requires MANAGE_ROLES)
 */
export async function createRole(
  serverId: string,
  userId: string,
  data: {
    name: string;
    color?: string | null;
    permissions?: bigint;
  },
): Promise<RoleResult<Role>> {
  // Check MANAGE_ROLES permission and get user's permissions
  const permCheck = await checkManageRolesPermission(userId, serverId);
  if (!permCheck.ok) {
    return {
      ok: false,
      error: { code: permCheck.error.code, message: permCheck.error.message },
    };
  }

  const { permissions: userPerms, highestPosition } = permCheck.value;

  try {
    // Check role limit
    const roleCount = await db
      .select({ count: sql<number>`count(*)` })
      .from(roles)
      .where(eq(roles.serverId, serverId));

    if (Number(roleCount[0]?.count ?? 0) >= MAX_ROLES_PER_SERVER) {
      return {
        ok: false,
        error: {
          code: "ROLE_LIMIT_EXCEEDED",
          message: `Maximum of ${MAX_ROLES_PER_SERVER} roles per server`,
        },
      };
    }

    // Check for duplicate name
    const existingRole = await db.query.roles.findFirst({
      where: and(
        eq(roles.serverId, serverId),
        eq(roles.name, data.name.trim()),
      ),
    });

    if (existingRole) {
      return {
        ok: false,
        error: {
          code: "DUPLICATE_NAME",
          message: "A role with this name already exists",
        },
      };
    }

    // Check if user can grant the requested permissions
    // User cannot grant permissions they don't have (unless ADMINISTRATOR)
    const requestedPerms = data.permissions ?? 0n;
    if (!hasPermission(userPerms, requestedPerms)) {
      return {
        ok: false,
        error: {
          code: "CANNOT_GRANT_PERMISSIONS",
          message: "You cannot grant permissions you do not have",
        },
      };
    }

    // New role position is one below the creator's highest role
    // This ensures the creator can always manage the new role
    const newPosition = Math.max(1, highestPosition - 1);

    // Shift existing roles down to make room (if needed)
    await db
      .update(roles)
      .set({ position: sql`${roles.position} + 1` })
      .where(
        and(
          eq(roles.serverId, serverId),
          sql`${roles.position} >= ${newPosition}`,
          ne(roles.isDefault, true), // Don't shift @everyone
        ),
      );

    // Create the role
    const [newRole] = await db
      .insert(roles)
      .values({
        serverId,
        name: data.name.trim(),
        color: data.color ?? null,
        permissions: requestedPerms,
        position: newPosition,
        isDefault: false,
      })
      .returning();

    if (!newRole) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create role" },
      };
    }

    // Role creation with non-zero permissions affects projections for consistency.
    if (requestedPerms !== 0n) {
      await refreshServerPermissionProjections(serverId);
    }

    // Publish role created event
    await publishRoleEvent(serverId, {
      type: "role:created",
      serverId,
      role: {
        id: newRole.id,
        serverId: newRole.serverId,
        name: newRole.name,
        color: newRole.color,
        permissions: newRole.permissions.toString(),
        position: newRole.position,
        isDefault: newRole.isDefault,
        createdAt: newRole.createdAt,
      },
    });

    // Create audit log entry (F017)
    await createAuditLog(serverId, userId, "ROLE_CREATE", {
      targetType: "role",
      targetId: newRole.id,
      changes: captureRoleChanges(null, {
        name: newRole.name,
        color: newRole.color,
        permissions: newRole.permissions,
        position: newRole.position,
      }),
    });

    return { ok: true, value: roleToPublic(newRole) };
  } catch (error) {
    console.error("Failed to create role:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to create role" },
    };
  }
}

/**
 * Update a role (requires MANAGE_ROLES)
 */
export async function updateRole(
  roleId: string,
  userId: string,
  updates: {
    name?: string;
    color?: string | null;
    permissions?: bigint;
  },
): Promise<RoleResult<Role>> {
  try {
    // Find the role
    const role = await db.query.roles.findFirst({
      where: eq(roles.id, roleId),
    });

    if (!role) {
      return {
        ok: false,
        error: { code: "ROLE_NOT_FOUND", message: "Role not found" },
      };
    }

    // Check MANAGE_ROLES permission
    const permCheck = await checkManageRolesPermission(userId, role.serverId);
    if (!permCheck.ok) {
      return {
        ok: false,
        error: { code: permCheck.error.code, message: permCheck.error.message },
      };
    }

    const { permissions: userPerms, highestPosition } = permCheck.value;

    // Cannot modify roles with position >= user's highest position
    if (!canManageRole(highestPosition, role.position)) {
      return {
        ok: false,
        error: {
          code: "CANNOT_MODIFY_HIGHER_ROLE",
          message:
            "You cannot modify roles with equal or higher position than your highest role",
        },
      };
    }

    // Cannot modify @everyone's name
    if (
      role.isDefault &&
      updates.name !== undefined &&
      updates.name !== role.name
    ) {
      return {
        ok: false,
        error: {
          code: "CANNOT_MODIFY_DEFAULT_NAME",
          message: "Cannot change the name of the @everyone role",
        },
      };
    }

    // Check for duplicate name
    if (updates.name && updates.name.trim() !== role.name) {
      const existingRole = await db.query.roles.findFirst({
        where: and(
          eq(roles.serverId, role.serverId),
          eq(roles.name, updates.name.trim()),
        ),
      });

      if (existingRole) {
        return {
          ok: false,
          error: {
            code: "DUPLICATE_NAME",
            message: "A role with this name already exists",
          },
        };
      }
    }

    // Check if user can grant the requested permissions
    if (updates.permissions !== undefined) {
      if (!hasPermission(userPerms, updates.permissions)) {
        return {
          ok: false,
          error: {
            code: "CANNOT_GRANT_PERMISSIONS",
            message: "You cannot grant permissions you do not have",
          },
        };
      }
    }

    // Build update object
    const updateObj: Partial<RoleRecord> = {};
    if (updates.name !== undefined) updateObj.name = updates.name.trim();
    if (updates.color !== undefined) updateObj.color = updates.color;
    if (updates.permissions !== undefined)
      updateObj.permissions = updates.permissions;

    // Update the role
    const [updated] = await db
      .update(roles)
      .set(updateObj)
      .where(eq(roles.id, roleId))
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: "ROLE_NOT_FOUND", message: "Role not found" },
      };
    }

    // Role permission changes affect all members in the server.
    await refreshServerPermissionProjections(updated.serverId);

    // Publish role updated event
    await publishRoleEvent(updated.serverId, {
      type: "role:updated",
      serverId: updated.serverId,
      role: {
        id: updated.id,
        serverId: updated.serverId,
        name: updated.name,
        color: updated.color,
        permissions: updated.permissions.toString(),
        position: updated.position,
        isDefault: updated.isDefault,
        createdAt: updated.createdAt,
      },
    });

    // Create audit log entry (F017)
    await createAuditLog(role.serverId, userId, "ROLE_UPDATE", {
      targetType: "role",
      targetId: role.id,
      changes: captureRoleChanges(
        {
          name: role.name,
          color: role.color,
          permissions: role.permissions,
          position: role.position,
        },
        {
          name: updated.name,
          color: updated.color,
          permissions: updated.permissions,
          position: updated.position,
        },
      ),
    });

    return { ok: true, value: roleToPublic(updated) };
  } catch (error) {
    console.error("Failed to update role:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to update role" },
    };
  }
}

/**
 * Delete a role (requires MANAGE_ROLES)
 */
export async function deleteRole(
  roleId: string,
  userId: string,
): Promise<RoleResult<{ serverId: string }>> {
  try {
    // Find the role
    const role = await db.query.roles.findFirst({
      where: eq(roles.id, roleId),
    });

    if (!role) {
      return {
        ok: false,
        error: { code: "ROLE_NOT_FOUND", message: "Role not found" },
      };
    }

    // Cannot delete @everyone role
    if (role.isDefault) {
      return {
        ok: false,
        error: {
          code: "CANNOT_DELETE_DEFAULT",
          message: "Cannot delete the @everyone role",
        },
      };
    }

    // Check MANAGE_ROLES permission
    const permCheck = await checkManageRolesPermission(userId, role.serverId);
    if (!permCheck.ok) {
      return {
        ok: false,
        error: { code: permCheck.error.code, message: permCheck.error.message },
      };
    }

    const { highestPosition } = permCheck.value;

    // Cannot delete roles with position >= user's highest position
    if (!canManageRole(highestPosition, role.position)) {
      return {
        ok: false,
        error: {
          code: "CANNOT_MODIFY_HIGHER_ROLE",
          message:
            "You cannot delete roles with equal or higher position than your highest role",
        },
      };
    }

    // Delete the role (member_roles entries are cascade deleted)
    await db.delete(roles).where(eq(roles.id, roleId));

    // Role deletion affects server and channel projections for all members.
    await refreshServerPermissionProjections(role.serverId);

    // Publish role deleted event
    await publishRoleEvent(role.serverId, {
      type: "role:deleted",
      serverId: role.serverId,
      roleId,
    });

    // Create audit log entry (F017)
    await createAuditLog(role.serverId, userId, "ROLE_DELETE", {
      targetType: "role",
      targetId: role.id,
      changes: captureRoleChanges(
        {
          name: role.name,
          color: role.color,
          permissions: role.permissions,
          position: role.position,
        },
        null,
      ),
    });

    return { ok: true, value: { serverId: role.serverId } };
  } catch (error) {
    console.error("Failed to delete role:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to delete role" },
    };
  }
}

/**
 * Reorder roles (requires MANAGE_ROLES)
 */
export async function reorderRoles(
  serverId: string,
  userId: string,
  positions: Array<{ id: string; position: number }>,
): Promise<RoleResult<void>> {
  // Check MANAGE_ROLES permission
  const permCheck = await checkManageRolesPermission(userId, serverId);
  if (!permCheck.ok) {
    return {
      ok: false,
      error: { code: permCheck.error.code, message: permCheck.error.message },
    };
  }

  const { highestPosition } = permCheck.value;

  try {
    // Validate all roles exist and belong to this server
    const roleIds = positions.map((p) => p.id);
    const existingRoles = await db.query.roles.findMany({
      where: eq(roles.serverId, serverId),
    });

    const roleMap = new Map(existingRoles.map((r) => [r.id, r]));

    for (const pos of positions) {
      const role = roleMap.get(pos.id);

      if (!role) {
        return {
          ok: false,
          error: {
            code: "ROLE_NOT_FOUND",
            message: `Role ${pos.id} not found`,
          },
        };
      }

      // Cannot move @everyone from position 0
      if (role.isDefault && pos.position !== 0) {
        return {
          ok: false,
          error: {
            code: "CANNOT_MODIFY_DEFAULT_NAME",
            message: "@everyone role must stay at position 0",
          },
        };
      }

      // Cannot move role to position >= user's highest position
      if (!canManageRole(highestPosition, pos.position) && !role.isDefault) {
        return {
          ok: false,
          error: {
            code: "CANNOT_MODIFY_HIGHER_ROLE",
            message:
              "You cannot move roles to a position equal or higher than your highest role",
          },
        };
      }
    }

    // Update positions in a transaction
    await db.transaction(async (tx) => {
      for (const pos of positions) {
        await tx
          .update(roles)
          .set({ position: pos.position })
          .where(and(eq(roles.id, pos.id), eq(roles.serverId, serverId)));
      }
    });

    // Publish roles reordered event
    await publishRoleEvent(serverId, {
      type: "roles:reordered",
      serverId,
      positions,
    });

    return { ok: true, value: undefined };
  } catch (error) {
    console.error("Failed to reorder roles:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to reorder roles" },
    };
  }
}
