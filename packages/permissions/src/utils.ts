// Pure permission utility functions (no DB dependency)

import { Permissions } from "@commune/types";

/**
 * Compute combined permissions from multiple role permission values (bitwise OR)
 */
export function computePermissions(rolePermissions: bigint[]): bigint {
  return rolePermissions.reduce((acc, perms) => acc | perms, 0n);
}

/**
 * Check if user permissions include a specific permission
 * ADMINISTRATOR bypasses all permission checks
 */
export function hasPermission(userPerms: bigint, required: bigint): boolean {
  if ((userPerms & Permissions.ADMINISTRATOR) !== 0n) return true;
  return (userPerms & required) === required;
}

/**
 * Check if user permissions include ANY of the given permissions
 * ADMINISTRATOR bypasses all permission checks
 */
export function hasAnyPermission(
  userPerms: bigint,
  ...required: bigint[]
): boolean {
  if ((userPerms & Permissions.ADMINISTRATOR) !== 0n) return true;
  return required.some((perm) => (userPerms & perm) === perm);
}

/**
 * Check if user permissions include ALL of the given permissions
 * ADMINISTRATOR bypasses all permission checks
 */
export function hasAllPermissions(
  userPerms: bigint,
  ...required: bigint[]
): boolean {
  if ((userPerms & Permissions.ADMINISTRATOR) !== 0n) return true;
  return required.every((perm) => (userPerms & perm) === perm);
}

/**
 * Get the highest role position from a list of roles
 * Higher position = more authority
 */
export function getHighestRolePosition(
  rolesData: Array<{ position: number }>,
): number {
  if (rolesData.length === 0) return 0;
  return Math.max(...rolesData.map((r) => r.position));
}

/**
 * Check if actor can manage a target role based on hierarchy
 * Actor can only manage roles with position < their highest role position
 */
export function canManageRole(
  actorHighestPosition: number,
  targetRolePosition: number,
): boolean {
  return actorHighestPosition > targetRolePosition;
}
