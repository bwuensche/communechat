import { useMemo } from "react";
import { useServerStore } from "../stores/servers";
import { useAuthStore } from "../stores/auth";
import { parsePermissions, hasPermission } from "../stores/roles";

export { hasPermission as has };

/**
 * Returns the current user's computed permissions and ownership status for a server.
 * Aggregates all role permissions via bitwise OR.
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
