// F060: Reusable hook for checking the current user's permissions in a server.
// Extracts the pattern from ServerSettings.tsx canManageServer into a shared hook.

import { useMemo } from "react";
import { useServerStore } from "../stores/servers";
import { useAuthStore } from "../stores/auth";
import { PERMISSIONS, parsePermissions } from "../stores/roles";

/**
 * Check if a permission bigint includes the given required bits.
 * ADMINISTRATOR bypasses all checks.
 */
export function has(permissions: bigint, required: bigint): boolean {
  if ((permissions & PERMISSIONS.ADMINISTRATOR) !== 0n) return true;
  return (permissions & required) === required;
}

/**
 * Returns the current user's computed permissions and ownership status for a server.
 * Aggregates all role permissions via bitwise OR, matching the pattern in ServerSettings.tsx.
 */
export function useServerPermissions(serverId: string | undefined) {
  const currentServerDetails = useServerStore((s) => s.currentServerDetails);
  const currentServer = useServerStore((s) => s.currentServer);
  const userId = useAuthStore((s) => s.user?.id);

  return useMemo(() => {
    if (
      !currentServerDetails ||
      !currentServer ||
      currentServer.id !== serverId
    ) {
      return { permissions: 0n, isOwner: false };
    }

    const roles = currentServerDetails.roles.filter(
      (role) =>
        currentServerDetails.member.roleIds.includes(role.id) || role.isDefault,
    );
    let permissions = 0n;
    for (const role of roles) {
      permissions |= parsePermissions(role.permissions);
    }

    return {
      permissions,
      isOwner: currentServer.ownerId === userId,
    };
  }, [currentServerDetails, currentServer, serverId, userId]);
}
