// Role and member state management with Zustand (F005)

import { create } from "zustand";
import type { Role } from "@commune/types";
import { useWebSocketStore } from "./websocket";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";

const API_BASE = "/api/v1";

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

interface RolesState {
  // State
  roles: SerializedRole[];
  members: MemberWithUser[];
  loading: boolean;
  error: string | null;
  showMembersPanel: Map<string, boolean>; // serverId -> panel visibility (F008)

  // Role actions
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
  loading: false,
  error: null,
  showMembersPanel: new Map(),

  fetchRoles: async (serverId) => {
    set({ loading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/servers/${serverId}/roles`, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch roles");
      }

      const data = await response.json();
      set({ roles: data.roles, loading: false });
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
    }
  },

  createRole: async (serverId, data) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/servers/${serverId}/roles`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to create role");
      }

      const result = await response.json();
      set((state) => ({
        roles: [...state.roles, result.role].sort(
          (a, b) => b.position - a.position,
        ),
        loading: false,
      }));

      return result.role;
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  updateRole: async (roleId, updates) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/roles/${roleId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update role");
      }

      const result = await response.json();
      set((state) => ({
        roles: state.roles.map((r) => (r.id === roleId ? result.role : r)),
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  deleteRole: async (roleId) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/roles/${roleId}`, {
        method: "DELETE",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to delete role");
      }

      set((state) => ({
        roles: state.roles.filter((r) => r.id !== roleId),
        // Remove role from members
        members: state.members.map((m) => ({
          ...m,
          roleIds: m.roleIds.filter((id) => id !== roleId),
        })),
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  reorderRoles: async (serverId, positions) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/roles/positions`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ roles: positions }),
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to reorder roles");
      }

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
          loading: false,
        };
      });
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  fetchMembers: async (serverId, options = {}) => {
    set({ loading: true, error: null });
    try {
      const params = new URLSearchParams();
      if (options.limit) params.set("limit", options.limit.toString());
      if (options.after) params.set("after", options.after);

      const url = `${API_BASE}/servers/${serverId}/members${
        params.toString() ? `?${params.toString()}` : ""
      }`;

      const response = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch members");
      }

      const data = await response.json();

      // If loading more (after cursor), append; otherwise replace
      if (options.after) {
        set((state) => ({
          members: [...state.members, ...data.members],
          loading: false,
        }));
      } else {
        set({ members: data.members, loading: false });
      }
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
    }
  },

  updateMemberRoles: async (serverId, userId, roleIds) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/members/${userId}/roles`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ roleIds }),
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update member roles");
      }

      const result = await response.json();
      set((state) => ({
        members: state.members.map((m) =>
          m.userId === userId ? result.member : m,
        ),
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
  },

  updateMemberNickname: async (serverId, userId, nickname) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/members/${userId}/nickname`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ nickname }),
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update nickname");
      }

      const result = await response.json();
      set((state) => ({
        members: state.members.map((m) =>
          m.userId === userId ? result.member : m,
        ),
        loading: false,
      }));
    } catch (error) {
      set({ error: (error as Error).message, loading: false });
      throw error;
    }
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
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

// Permission metadata for UI display
export const PERMISSION_METADATA: Record<
  PermissionKey,
  { label: string; description: string; category: string }
> = {
  VIEW_CHANNELS: {
    label: "View Channels",
    description: "Allows members to view channels",
    category: "General",
  },
  MANAGE_CHANNELS: {
    label: "Manage Channels",
    description: "Allows members to create, edit, and delete channels",
    category: "General",
  },
  MANAGE_ROLES: {
    label: "Manage Roles",
    description: "Allows members to create, edit, and delete roles",
    category: "General",
  },
  MANAGE_SERVER: {
    label: "Manage Server",
    description: "Allows members to change server settings",
    category: "General",
  },
  SEND_MESSAGES: {
    label: "Send Messages",
    description: "Allows members to send messages in text channels",
    category: "Text",
  },
  MANAGE_MESSAGES: {
    label: "Manage Messages",
    description: "Allows members to delete messages from other users",
    category: "Text",
  },
  EMBED_LINKS: {
    label: "Embed Links",
    description: "Allows links to show previews",
    category: "Text",
  },
  ATTACH_FILES: {
    label: "Attach Files",
    description: "Allows members to upload files",
    category: "Text",
  },
  MENTION_EVERYONE: {
    label: "Mention Everyone",
    description: "Allows members to use @everyone and @here",
    category: "Text",
  },
  CONNECT: {
    label: "Connect",
    description: "Allows members to join voice channels",
    category: "Voice",
  },
  SPEAK: {
    label: "Speak",
    description: "Allows members to speak in voice channels",
    category: "Voice",
  },
  MUTE_MEMBERS: {
    label: "Mute Members",
    description: "Allows members to mute others in voice channels",
    category: "Voice",
  },
  DEAFEN_MEMBERS: {
    label: "Deafen Members",
    description: "Allows members to deafen others in voice channels",
    category: "Voice",
  },
  MOVE_MEMBERS: {
    label: "Move Members",
    description: "Allows members to move others between voice channels",
    category: "Voice",
  },
  ADMINISTRATOR: {
    label: "Administrator",
    description: "Grants all permissions and bypasses channel overrides",
    category: "Admin",
  },
  BAN_MEMBERS: {
    label: "Ban Members",
    description: "Allows members to ban users from the server",
    category: "Admin",
  },
  KICK_MEMBERS: {
    label: "Kick Members",
    description: "Allows members to kick users from the server",
    category: "Admin",
  },
  ADD_REACTIONS: {
    label: "Add Reactions",
    description: "Allows members to add reactions to messages",
    category: "Text",
  },
  VIEW_AUDIT_LOG: {
    label: "View Audit Log",
    description: "Allows members to view the server audit log",
    category: "Admin",
  },
  USE_SOUNDBOARD: {
    label: "Use Soundboard",
    description: "Allows members to play sounds from the soundboard",
    category: "Voice",
  },
  MANAGE_SOUNDBOARD: {
    label: "Manage Soundboard",
    description: "Allows members to upload and delete soundboard sounds",
    category: "Voice",
  },
  USE_VISUAL_EFFECTS: {
    label: "Use Visual Effects",
    description:
      "Allows members to send visual effects (fireworks, confetti, etc.) to the channel",
    category: "Fun",
  },
};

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
