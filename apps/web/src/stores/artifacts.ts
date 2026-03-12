// F045e: Artifact state management
// CRUD operations for agent-produced artifacts

import { create } from "zustand";
import type { Artifact, ArtifactType, AgentProfile } from "@commune/types";
import { api } from "../lib/rpc";
import { apiCall, withLoading } from "../lib/api-helpers";
import { useWebSocketStore } from "./websocket";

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
    await withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        const result = await apiCall<{
          ok: boolean;
          value: { artifacts: Artifact[]; hasMore: boolean };
        }>(
          api.api.v1.artifacts.$get({
            query: {
              serverId,
              ...(options.authorId && { authorId: options.authorId }),
              ...(options.channelId && { channelId: options.channelId }),
              ...(options.type && { type: options.type }),
              ...(options.limit && { limit: String(options.limit) }),
              ...(options.before && { before: options.before }),
            },
          }),
          "Failed to fetch artifacts",
        );
        const data = result.value;

        if (options.append) {
          const { artifacts: existing } = get();
          set({
            artifacts: [...existing, ...data.artifacts],
            hasMore: data.hasMore,
            currentServerId: serverId,
          });
        } else {
          set({
            artifacts: data.artifacts,
            hasMore: data.hasMore,
            currentServerId: serverId,
          });
        }
      },
    );
  },

  getArtifact: async (id) => {
    const result = await apiCall<{ ok: boolean; value: Artifact }>(
      api.api.v1.artifacts[":id"].$get({ param: { id } }),
      "Failed to fetch artifact",
    );
    return result.value;
  },

  createArtifact: async (data) => {
    return withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        const result = await apiCall<{ ok: boolean; value: Artifact }>(
          api.api.v1.artifacts.$post({ json: data }),
          "Failed to create artifact",
        );
        // WS broadcast will add it to the list
        return result.value;
      },
      { rethrow: true },
    ) as Promise<Artifact>;
  },

  updateArtifact: async (id, data) => {
    await withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        await apiCall<{ ok: boolean; value: Artifact }>(
          api.api.v1.artifacts[":id"].$put({ param: { id }, json: data }),
          "Failed to update artifact",
        );
        // WS broadcast will update the list
      },
      { rethrow: true },
    );
  },

  deleteArtifact: async (id) => {
    await withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        await apiCall<{ ok: boolean; value: unknown }>(
          api.api.v1.artifacts[":id"].$delete({ param: { id } }),
          "Failed to delete artifact",
        );
        // WS broadcast will remove it from the list
      },
      { rethrow: true },
    );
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
