// F045e: Artifact state management
// CRUD operations for agent-produced artifacts

import { create } from "zustand";
import type { Artifact, ArtifactType, AgentProfile } from "@commune/types";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";
import { useWebSocketStore } from "./websocket";

const API_BASE = "/api/v1";

interface ArtifactState {
  // State
  artifacts: Artifact[];
  hasMore: boolean;
  selectedArtifact: Artifact | null;
  loading: boolean;
  error: string | null;

  // Filter state
  currentServerId: string | null;
  filterType: ArtifactType | null;
  filterAuthorId: string | null;

  // Actions
  fetchArtifacts: (
    serverId: string,
    options?: {
      authorId?: string;
      channelId?: string;
      type?: ArtifactType;
      limit?: number;
      before?: string;
      append?: boolean;
    },
  ) => Promise<void>;
  getArtifact: (id: string) => Promise<Artifact>;
  createArtifact: (data: {
    serverId: string;
    channelId?: string;
    type: ArtifactType;
    title: string;
    summary?: string;
    content: string;
    metadata?: Record<string, unknown>;
  }) => Promise<Artifact>;
  updateArtifact: (
    id: string,
    data: {
      title?: string;
      summary?: string;
      content?: string;
      metadata?: Record<string, unknown>;
      pinned?: boolean;
    },
  ) => Promise<void>;
  deleteArtifact: (id: string) => Promise<void>;
  selectArtifact: (artifact: Artifact | null) => void;
  setFilters: (filters: {
    type?: ArtifactType | null;
    authorId?: string | null;
  }) => void;

  // WS handlers
  handleArtifactCreated: (data: unknown) => void;
  handleArtifactUpdated: (data: unknown) => void;
  handleArtifactDeleted: (data: unknown) => void;

  clearError: () => void;
}

export const useArtifactStore = create<ArtifactState>((set, get) => ({
  artifacts: [],
  hasMore: false,
  selectedArtifact: null,
  loading: false,
  error: null,
  currentServerId: null,
  filterType: null,
  filterAuthorId: null,

  fetchArtifacts: async (serverId, options = {}) => {
    set({ loading: true, error: null });
    try {
      const params = new URLSearchParams({ serverId });
      if (options.authorId) params.set("authorId", options.authorId);
      if (options.channelId) params.set("channelId", options.channelId);
      if (options.type) params.set("type", options.type);
      if (options.limit) params.set("limit", String(options.limit));
      if (options.before) params.set("before", options.before);

      const response = await fetch(
        `${API_BASE}/artifacts?${params.toString()}`,
        { credentials: "include" },
      );
      if (!response.ok) {
        const err = await response.json();
        throw new Error(
          err.error?.message || err.message || "Failed to fetch artifacts",
        );
      }
      const result: {
        ok: boolean;
        value: { artifacts: Artifact[]; hasMore: boolean };
      } = await response.json();
      const data = result.value;

      if (options.append) {
        const { artifacts: existing } = get();
        set({
          artifacts: [...existing, ...data.artifacts],
          hasMore: data.hasMore,
          loading: false,
          currentServerId: serverId,
        });
      } else {
        set({
          artifacts: data.artifacts,
          hasMore: data.hasMore,
          loading: false,
          currentServerId: serverId,
        });
      }
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to fetch artifacts",
        loading: false,
      });
    }
  },

  getArtifact: async (id) => {
    const response = await fetch(`${API_BASE}/artifacts/${id}`, {
      credentials: "include",
    });
    if (!response.ok) {
      const err = await response.json();
      throw new Error(
        err.message || err.error?.message || "Failed to fetch artifact",
      );
    }
    const result: { ok: boolean; value: Artifact } = await response.json();
    return result.value;
  },

  createArtifact: async (data) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/artifacts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(
          err.error?.message || err.message || "Failed to create artifact",
        );
      }
      const result: { ok: boolean; value: Artifact } = await response.json();
      // WS broadcast will add it to the list
      set({ loading: false });
      return result.value;
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to create artifact",
        loading: false,
      });
      throw err;
    }
  },

  updateArtifact: async (id, data) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/artifacts/${id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(
          err.error?.message || err.message || "Failed to update artifact",
        );
      }
      // WS broadcast will update the list
      set({ loading: false });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to update artifact",
        loading: false,
      });
      throw err;
    }
  },

  deleteArtifact: async (id) => {
    set({ loading: true, error: null });
    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`${API_BASE}/artifacts/${id}`, {
        method: "DELETE",
        headers: {
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(
          err.error?.message || err.message || "Failed to delete artifact",
        );
      }
      // WS broadcast will remove it from the list
      set({ loading: false });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to delete artifact",
        loading: false,
      });
      throw err;
    }
  },

  selectArtifact: (artifact) => set({ selectedArtifact: artifact }),

  setFilters: (filters) => {
    set({
      filterType: filters.type !== undefined ? filters.type : get().filterType,
      filterAuthorId:
        filters.authorId !== undefined
          ? filters.authorId
          : get().filterAuthorId,
    });
  },

  handleArtifactCreated: (data: unknown) => {
    const event = data as { type: string; artifact: Artifact };
    const { artifacts, currentServerId } = get();
    if (event.artifact.serverId === currentServerId) {
      set({ artifacts: [event.artifact, ...artifacts] });
    }
  },

  handleArtifactUpdated: (data: unknown) => {
    const event = data as { type: string; artifact: Artifact };
    const { artifacts, selectedArtifact } = get();
    set({
      artifacts: artifacts.map((a) =>
        a.id === event.artifact.id ? event.artifact : a,
      ),
      selectedArtifact:
        selectedArtifact?.id === event.artifact.id
          ? event.artifact
          : selectedArtifact,
    });
  },

  handleArtifactDeleted: (data: unknown) => {
    const event = data as {
      type: string;
      artifactId: string;
      serverId: string;
    };
    const { artifacts, selectedArtifact } = get();
    set({
      artifacts: artifacts.filter((a) => a.id !== event.artifactId),
      selectedArtifact:
        selectedArtifact?.id === event.artifactId ? null : selectedArtifact,
    });
  },

  clearError: () => set({ error: null }),
}));

/**
 * Check if the current user can delete an artifact.
 * Allowed for: artifact author, agent owner, or server owner.
 */
export function canDeleteArtifact(
  artifact: Artifact,
  currentUserId: string,
  agents: AgentProfile[],
  serverOwnerId: string | undefined,
): boolean {
  if (artifact.authorId === currentUserId) return true;
  const agent = agents.find((a) => a.id === artifact.authorId);
  if (agent?.ownerId === currentUserId) return true;
  if (serverOwnerId === currentUserId) return true;
  return false;
}

/**
 * Setup WebSocket event handlers for artifact events.
 */
export function setupArtifactHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useArtifactStore.getState();

  const onCreated = (data: unknown) => store.handleArtifactCreated(data);
  const onUpdated = (data: unknown) => store.handleArtifactUpdated(data);
  const onDeleted = (data: unknown) => store.handleArtifactDeleted(data);

  addHandler("artifact:created", onCreated);
  addHandler("artifact:updated", onUpdated);
  addHandler("artifact:deleted", onDeleted);

  return () => {
    removeHandler("artifact:created", onCreated);
    removeHandler("artifact:updated", onUpdated);
    removeHandler("artifact:deleted", onDeleted);
  };
}
