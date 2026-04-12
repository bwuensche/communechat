// Role and member state management with Zustand (F005)

import { create } from "zustand";
import type { Role } from "@commune/types";
import { useWebSocketStore } from "./websocket";
import { api } from "../lib/rpc";
import { apiCall, withLoading } from "../lib/api-helpers";

// Role with permissions as string for JSON serialization
export interface SerializedRole extends Omit<Role, "permissions"> {
  permissions: string;
}

// Member with user info
export interface MemberWithUser {
  userId: string;
  serverId: string;
  nickname: string | null;
  roleIds: string[];
  joinedAt: Date;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

export type PermissionScope = "global" | "server" | "channel";

export interface PermissionCatalogItem {
  key: string;
  bit: string;
  bitIndex: number;
  label: string;
  description: string;
  group: string;
  groupOrder: number;
  order: number;
  scopes: PermissionScope[];
  configurableScopes: PermissionScope[];
  configurable: boolean;
  defaultEnabled: boolean;
}

interface PermissionCatalogResponse {
  permissions: PermissionCatalogItem[];
}

interface RolesState {
  // State
  roles: SerializedRole[];
  members: MemberWithUser[];
  permissionCatalog: PermissionCatalogItem[];
  permissionCatalogLoaded: boolean;
  catalogError: string | null;
  loading: boolean;
  error: string | null;
  showMembersPanel: Map<string, boolean>; // serverId -> panel visibility (F008)

  // Role actions
  fetchPermissionCatalog: (forceRefresh?: boolean) => Promise<void>;
  fetchRoles: (serverId: string) => Promise<void>;
  createRole: (
    serverId: string,
    data: { name: string; color?: string | null; permissions?: string },
  ) => Promise<SerializedRole>;
  updateRole: (
    roleId: string,
    updates: { name?: string; color?: string | null; permissions?: string },
  ) => Promise<void>;
  deleteRole: (roleId: string) => Promise<void>;
  reorderRoles: (
    serverId: string,
    positions: Array<{ id: string; position: number }>,
  ) => Promise<void>;

  // Member actions
  fetchMembers: (
    serverId: string,
    options?: { limit?: number; after?: string },
  ) => Promise<void>;
  updateMemberRoles: (
    serverId: string,
    userId: string,
    roleIds: string[],
  ) => Promise<void>;
  updateMemberNickname: (
    serverId: string,
    userId: string,
    nickname: string | null,
  ) => Promise<void>;

  // WebSocket event handlers
  handleRoleCreated: (data: { role: SerializedRole }) => void;
  handleRoleUpdated: (data: { role: SerializedRole }) => void;
  handleRoleDeleted: (data: { roleId: string }) => void;
  handleRolesReordered: (data: {
    positions: Array<{ id: string; position: number }>;
  }) => void;
  handleMemberRolesUpdated: (data: {
    member: Omit<MemberWithUser, "user">;
  }) => void;

  // Helpers
  getRoleById: (roleId: string) => SerializedRole | undefined;
  getMembersByRole: (roleId: string) => MemberWithUser[];
  clearError: () => void;
  reset: () => void;

  // Members panel UI state (F008)
  toggleMembersPanel: (serverId: string) => void;
  closeMembersPanel: (serverId: string) => void;
  isMembersPanelOpen: (serverId: string) => boolean;
}

export const useRolesStore = create<RolesState>((set, get) => ({
  roles: [],
  members: [],
  permissionCatalog: [],
  permissionCatalogLoaded: false,
  catalogError: null,
  loading: false,
  error: null,
  showMembersPanel: new Map(),

  fetchPermissionCatalog: async (forceRefresh = false) => {
    if (!forceRefresh && get().permissionCatalogLoaded) {
      return;
    }

    set({ catalogError: null });

    try {
      const data = await apiCall<PermissionCatalogResponse>(
        api.api.v1.permissions.catalog.$get(),
        "Failed to fetch permission catalog",
      );
      set({
        permissionCatalog: normalizePermissionCatalog(data.permissions),
        permissionCatalogLoaded: true,
        catalogError: null,
      });
    } catch (error) {
      // Keep role/member flows functional even if catalog is temporarily unavailable.
      set({ catalogError: (error as Error).message });
    }
  },

  fetchRoles: async (serverId) => {
    return withLoading(set, async () => {
      const catalogPromise = get().fetchPermissionCatalog();
      const data = await apiCall<{ roles: SerializedRole[] }>(
        api.api.v1.servers[":serverId"].roles.$get({ param: { serverId } }),
        "Failed to fetch roles",
      );
      await catalogPromise;
      set({ roles: data.roles });
    });
  },

  createRole: async (serverId, data) => {
    return withLoading(
      set,
      async () => {
        const result = await apiCall<{ role: SerializedRole }>(
          api.api.v1.servers[":serverId"].roles.$post({
            param: { serverId },
            json: data,
          }),
          "Failed to create role",
        );
        set((state) => ({
          roles: [...state.roles, result.role].sort(
            (a, b) => b.position - a.position,
          ),
        }));
        return result.role;
      },
      { rethrow: true },
    ) as Promise<SerializedRole>;
  },

  updateRole: async (roleId, updates) => {
    return withLoading(
      set,
      async () => {
        const result = await apiCall<{ role: SerializedRole }>(
          api.api.v1.roles[":roleId"].$patch({
            param: { roleId },
            json: updates,
          }),
          "Failed to update role",
        );
        set((state) => ({
          roles: state.roles.map((r) => (r.id === roleId ? result.role : r)),
        }));
      },
      { rethrow: true },
    );
  },

  deleteRole: async (roleId) => {
    return withLoading(
      set,
      async () => {
        await apiCall<unknown>(
          api.api.v1.roles[":roleId"].$delete({ param: { roleId } }),
          "Failed to delete role",
        );
        set((state) => ({
          roles: state.roles.filter((r) => r.id !== roleId),
          // Remove role from members
          members: state.members.map((m) => ({
            ...m,
            roleIds: m.roleIds.filter((id) => id !== roleId),
          })),
        }));
      },
      { rethrow: true },
    );
  },

  reorderRoles: async (serverId, positions) => {
    return withLoading(
      set,
      async () => {
        await apiCall<unknown>(
          api.api.v1.servers[":serverId"].roles.positions.$patch({
            param: { serverId },
            json: { roles: positions },
          }),
          "Failed to reorder roles",
        );
        // Update local positions
        set((state) => {
          const positionMap = new Map(positions.map((p) => [p.id, p.position]));
          return {
            roles: state.roles
              .map((r) => ({
                ...r,
                position: positionMap.get(r.id) ?? r.position,
              }))
              .sort((a, b) => b.position - a.position),
          };
        });
      },
      { rethrow: true },
    );
  },

  fetchMembers: async (serverId, options = {}) => {
    return withLoading(set, async () => {
      const query: Record<string, string> = {};
      if (options.limit) query.limit = options.limit.toString();
      if (options.after) query.after = options.after;

      const data = await apiCall<{
        members: MemberWithUser[];
        hasMore: boolean;
      }>(
        api.api.v1.servers[":serverId"].members.$get({
          param: { serverId },
          query,
        }),
        "Failed to fetch members",
      );

      // If loading more (after cursor), append; otherwise replace
      if (options.after) {
        set((state) => ({ members: [...state.members, ...data.members] }));
      } else {
        set({ members: data.members });
      }
    });
  },

  updateMemberRoles: async (serverId, userId, roleIds) => {
    return withLoading(
      set,
      async () => {
        const result = await apiCall<{ member: MemberWithUser }>(
          api.api.v1.servers[":serverId"].members[":targetUserId"].roles.$patch(
            {
              param: { serverId, targetUserId: userId },
              json: { roleIds },
            },
          ),
          "Failed to update member roles",
        );
        set((state) => ({
          members: state.members.map((m) =>
            m.userId === userId ? result.member : m,
          ),
        }));
      },
      { rethrow: true },
    );
  },

  updateMemberNickname: async (serverId, userId, nickname) => {
    return withLoading(
      set,
      async () => {
        const result = await apiCall<{ member: MemberWithUser }>(
          api.api.v1.servers[":serverId"].members[
            ":targetUserId"
          ].nickname.$patch({
            param: { serverId, targetUserId: userId },
            json: { nickname },
          }),
          "Failed to update nickname",
        );
        set((state) => ({
          members: state.members.map((m) =>
            m.userId === userId ? result.member : m,
          ),
        }));
      },
      { rethrow: true },
    );
  },

  getRoleById: (roleId) => {
    return get().roles.find((r) => r.id === roleId);
  },

  getMembersByRole: (roleId) => {
    return get().members.filter((m) => m.roleIds.includes(roleId));
  },

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      roles: [],
      members: [],
      permissionCatalog: [],
      permissionCatalogLoaded: false,
      catalogError: null,
      loading: false,
      error: null,
      showMembersPanel: new Map(),
    }),

  // Members panel UI state (F008)
  toggleMembersPanel: (serverId: string) => {
    set((state) => {
      const newMap = new Map(state.showMembersPanel);
      const isOpen = newMap.get(serverId) || false;
      newMap.set(serverId, !isOpen);
      return { showMembersPanel: newMap };
    });
  },

  closeMembersPanel: (serverId: string) => {
    set((state) => {
      const newMap = new Map(state.showMembersPanel);
      newMap.set(serverId, false);
      return { showMembersPanel: newMap };
    });
  },

  isMembersPanelOpen: (serverId: string) => {
    return get().showMembersPanel.get(serverId) || false;
  },

  // WebSocket event handlers
  handleRoleCreated: ({ role }) => {
    set((state) => ({
      roles: [...state.roles, role].sort((a, b) => b.position - a.position),
    }));
  },

  handleRoleUpdated: ({ role }) => {
    set((state) => ({
      roles: state.roles
        .map((r) => (r.id === role.id ? role : r))
        .sort((a, b) => b.position - a.position),
    }));
  },

  handleRoleDeleted: ({ roleId }) => {
    set((state) => ({
      roles: state.roles.filter((r) => r.id !== roleId),
      members: state.members.map((m) => ({
        ...m,
        roleIds: m.roleIds.filter((id) => id !== roleId),
      })),
    }));
  },

  handleRolesReordered: ({ positions }) => {
    set((state) => {
      const positionMap = new Map(positions.map((p) => [p.id, p.position]));
      return {
        roles: state.roles
          .map((r) => ({
            ...r,
            position: positionMap.get(r.id) ?? r.position,
          }))
          .sort((a, b) => b.position - a.position),
      };
    });
  },

  handleMemberRolesUpdated: ({ member }) => {
    set((state) => ({
      members: state.members.map((m) =>
        m.userId === member.userId
          ? { ...m, roleIds: member.roleIds, nickname: member.nickname }
          : m,
      ),
    }));
  },
}));

// Setup WebSocket event handlers for roles
export function setupRoleHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const {
    handleRoleCreated,
    handleRoleUpdated,
    handleRoleDeleted,
    handleRolesReordered,
    handleMemberRolesUpdated,
  } = useRolesStore.getState();

  // Wrap handlers to handle unknown type from WebSocket store
  const onRoleCreated = (data: unknown) =>
    handleRoleCreated(data as { role: SerializedRole });
  const onRoleUpdated = (data: unknown) =>
    handleRoleUpdated(data as { role: SerializedRole });
  const onRoleDeleted = (data: unknown) =>
    handleRoleDeleted(data as { roleId: string });
  const onRolesReordered = (data: unknown) =>
    handleRolesReordered(
      data as { positions: Array<{ id: string; position: number }> },
    );
  const onMemberRolesUpdated = (data: unknown) =>
    handleMemberRolesUpdated(data as { member: Omit<MemberWithUser, "user"> });

  addHandler("role:created", onRoleCreated);
  addHandler("role:updated", onRoleUpdated);
  addHandler("role:deleted", onRoleDeleted);
  addHandler("roles:reordered", onRolesReordered);
  addHandler("member:roles_updated", onMemberRolesUpdated);

  // Return cleanup function
  return () => {
    removeHandler("role:created", onRoleCreated);
    removeHandler("role:updated", onRoleUpdated);
    removeHandler("role:deleted", onRoleDeleted);
    removeHandler("roles:reordered", onRolesReordered);
    removeHandler("member:roles_updated", onMemberRolesUpdated);
  };
}

// Permission helpers for frontend use
export const PERMISSIONS = {
  VIEW_CHANNELS: 1n << 0n,
  MANAGE_CHANNELS: 1n << 1n,
  MANAGE_ROLES: 1n << 2n,
  MANAGE_SERVER: 1n << 3n,
  SEND_MESSAGES: 1n << 4n,
  MANAGE_MESSAGES: 1n << 5n,
  EMBED_LINKS: 1n << 6n,
  ATTACH_FILES: 1n << 7n,
  MENTION_EVERYONE: 1n << 8n,
  CONNECT: 1n << 9n,
  SPEAK: 1n << 10n,
  MUTE_MEMBERS: 1n << 11n,
  DEAFEN_MEMBERS: 1n << 12n,
  MOVE_MEMBERS: 1n << 13n,
  ADMINISTRATOR: 1n << 14n,
  BAN_MEMBERS: 1n << 15n,
  KICK_MEMBERS: 1n << 16n,
  ADD_REACTIONS: 1n << 17n,
  VIEW_AUDIT_LOG: 1n << 18n,
  USE_SOUNDBOARD: 1n << 19n,
  MANAGE_SOUNDBOARD: 1n << 20n,
  USE_VISUAL_EFFECTS: 1n << 21n,
  VIEW_ARTIFACTS: 1n << 22n,
  UPLOAD_ARTIFACTS: 1n << 23n,
  MANAGE_ARTIFACTS: 1n << 24n,
  // F060: Agent governance permissions
  MANAGE_AGENTS: 1n << 25n,
  ASSIGN_AGENTS: 1n << 26n,
  TRANSFER_AGENT_OWNERSHIP: 1n << 27n,
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

interface PermissionGroup {
  name: string;
  order: number;
  permissions: PermissionCatalogItem[];
}

const KNOWN_PERMISSION_SCOPES = new Set<PermissionScope>([
  "global",
  "server",
  "channel",
]);

function normalizePermissionScopes(
  scopes: PermissionScope[] | undefined,
): PermissionScope[] {
  if (!Array.isArray(scopes)) return [];
  return scopes.filter((scope): scope is PermissionScope =>
    KNOWN_PERMISSION_SCOPES.has(scope),
  );
}

export function normalizePermissionCatalog(
  entries: PermissionCatalogItem[] | undefined,
): PermissionCatalogItem[] {
  if (!entries || entries.length === 0) {
    return [];
  }

  const deduped = new Map<string, PermissionCatalogItem>();

  for (const entry of entries) {
    const bit = parsePermissions(entry.bit);
    if (bit <= 0n) continue;

    const scopes = normalizePermissionScopes(entry.scopes);
    const configurableScopes = normalizePermissionScopes(
      entry.configurableScopes,
    );

    deduped.set(entry.key, {
      ...entry,
      bit: bit.toString(),
      scopes,
      configurableScopes,
      configurable: entry.configurable || configurableScopes.length > 0,
      groupOrder: Number.isFinite(entry.groupOrder)
        ? entry.groupOrder
        : Number.MAX_SAFE_INTEGER,
      order: Number.isFinite(entry.order)
        ? entry.order
        : Number.MAX_SAFE_INTEGER,
      bitIndex: Number.isFinite(entry.bitIndex)
        ? entry.bitIndex
        : Number.MAX_SAFE_INTEGER,
    });
  }

  return [...deduped.values()].sort(
    (a, b) =>
      a.groupOrder - b.groupOrder ||
      a.order - b.order ||
      a.bitIndex - b.bitIndex ||
      a.key.localeCompare(b.key),
  );
}

export function getPermissionBit(
  item: Pick<PermissionCatalogItem, "bit">,
): bigint {
  return parsePermissions(item.bit);
}

export function getPermissionGroupsByScope(
  catalog: PermissionCatalogItem[],
  scope: Extract<PermissionScope, "server" | "channel">,
): PermissionGroup[] {
  const groupsByName = new Map<string, PermissionGroup>();

  for (const permission of catalog) {
    if (
      !permission.configurable ||
      !permission.configurableScopes.includes(scope)
    ) {
      continue;
    }

    const existing = groupsByName.get(permission.group);
    if (!existing) {
      groupsByName.set(permission.group, {
        name: permission.group,
        order: permission.groupOrder,
        permissions: [permission],
      });
      continue;
    }

    existing.permissions.push(permission);
  }

  return [...groupsByName.values()]
    .map((group) => ({
      ...group,
      permissions: [...group.permissions].sort(
        (a, b) =>
          a.order - b.order ||
          a.bitIndex - b.bitIndex ||
          a.key.localeCompare(b.key),
      ),
    }))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

// Helper to check if a permission is set
export function hasPermission(
  permissions: bigint,
  permission: bigint,
): boolean {
  if ((permissions & PERMISSIONS.ADMINISTRATOR) !== 0n) return true;
  return (permissions & permission) === permission;
}

// Helper to parse permissions string to bigint
export function parsePermissions(permissionsStr: string): bigint {
  try {
    return BigInt(permissionsStr);
  } catch {
    return 0n;
  }
}

// Helper to toggle a permission
export function togglePermission(
  permissions: bigint,
  permission: bigint,
): bigint {
  return permissions ^ permission;
}

// Helper to set a permission
export function setPermission(
  permissions: bigint,
  permission: bigint,
  enabled: boolean,
): bigint {
  if (enabled) {
    return permissions | permission;
  }
  return permissions & ~permission;
}
