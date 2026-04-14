// F045e/F051: Artifact state management
// CRUD operations for artifacts with channel scoping and search
// F063: Adds edit lock, version history, and enriched WS handlers.

import { create } from "zustand";
import type {
  Artifact,
  ArtifactType,
  AgentProfile,
  ArtifactEditLock,
  ArtifactVersion,
  ArtifactVersionWithContent,
  ArtifactLockAcquiredEvent,
  ArtifactLockReleasedEvent,
} from "@commune/types";
import { api } from "../lib/rpc";
import { apiCall, withLoading } from "../lib/api-helpers";
import { useWebSocketStore } from "./websocket";

// ---------------------------------------------------------------------------
// F063: Typed facade for routes that don't exist in the RPC type yet.
// When the backend agent wires the gateway routes, these will become real
// typed endpoints and these casts can be removed.
// ---------------------------------------------------------------------------

type F063ArtifactEndpoint = {
  lock: {
    $post: (args: { param: { id: string } }) => Promise<Response>;
    $delete: (args: { param: { id: string } }) => Promise<Response>;
  };
  versions: {
    $get: (args: { param: { id: string } }) => Promise<Response>;
    ":versionId": {
      $get: (args: {
        param: { id: string; versionId: string };
      }) => Promise<Response>;
      restore: {
        $post: (args: {
          param: { id: string; versionId: string };
        }) => Promise<Response>;
      };
    };
  };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const f063Api = api.api.v1.artifacts[":id"] as any as F063ArtifactEndpoint;

// F063: PUT body type extension (saveNonce is a new field added in F063)
type ArtifactPutBody = {
  title?: string;
  summary?: string;
  content?: string;
  metadata?: Record<string, unknown>;
  pinned?: boolean;
  saveNonce?: string;
};

// ---------------------------------------------------------------------------
// State interface
// ---------------------------------------------------------------------------

interface ArtifactState {
  // State
  artifacts: Artifact[];
  hasMore: boolean;
  selectedArtifact: Artifact | null;
  loading: boolean;
  error: string | null;

  // Filter state
  currentServerId: string | null;
  currentChannelId: string | null;
  filterType: ArtifactType | null;
  filterAuthorId: string | null;
  searchQuery: string | null;

  // F063: Lock + version state
  editLocks: Record<string, ArtifactEditLock>;
  versions: Record<string, ArtifactVersion[]>;
  /** Human label ("Chrome Two") of the last remote editor per artifact, populated from artifact:updated events. Used by the "Updated by X" chip. */
  lastUpdatedBy: Record<string, string>;

  // Actions
  fetchArtifacts: (
    serverId: string,
    options?: {
      authorId?: string;
      channelId?: string;
      type?: ArtifactType;
      search?: string;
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
  setChannelFilter: (channelId: string | null) => void;
  setSearchQuery: (query: string | null) => void;

  // F063: Edit lock actions
  acquireEditLock: (artifactId: string) => Promise<ArtifactEditLock>;
  releaseEditLock: (artifactId: string) => Promise<void>;
  /**
   * Optimistically extend the client's cached edit lock TTL to match a
   * successful WebSocket heartbeat. The server-side Redis TTL is extended
   * independently by the heartbeat handler; this keeps the local
   * `expiresAt` in sync so the countdown chip reflects reality.
   */
  refreshEditLockTTL: (artifactId: string, ttlSeconds?: number) => void;

  // F063: Save with saveNonce (idempotent, I-004)
  saveArtifactEdit: (
    artifactId: string,
    data: {
      content?: string;
      title?: string;
      summary?: string;
      metadata?: Record<string, unknown>;
    },
    saveNonce?: string,
  ) => Promise<Artifact>;

  // F063: Version history
  loadArtifactVersions: (artifactId: string) => Promise<ArtifactVersion[]>;
  getArtifactVersionContent: (
    artifactId: string,
    versionId: string,
  ) => Promise<ArtifactVersionWithContent>;
  restoreArtifactVersion: (
    artifactId: string,
    versionId: string,
  ) => Promise<Artifact>;

  // WS handlers
  handleArtifactCreated: (data: unknown) => void;
  handleArtifactUpdated: (data: unknown) => void;
  handleArtifactDeleted: (data: unknown) => void;

  // F063: WS lock handlers
  handleArtifactLockAcquired: (data: unknown) => void;
  handleArtifactLockReleased: (data: unknown) => void;

  clearError: () => void;
}

// ---------------------------------------------------------------------------
// Store implementation
// ---------------------------------------------------------------------------

export const useArtifactStore = create<ArtifactState>((set, get) => ({
  artifacts: [],
  hasMore: false,
  selectedArtifact: null,
  loading: false,
  error: null,
  currentServerId: null,
  currentChannelId: null,
  filterType: null,
  filterAuthorId: null,
  searchQuery: null,

  // F063 initial state
  editLocks: {},
  versions: {},
  lastUpdatedBy: {},

  // ---------------------------------------------------------------------------
  // Existing F051/F045 actions (unchanged)
  // ---------------------------------------------------------------------------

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
              ...(options.search && { search: options.search }),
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
            currentChannelId: options.channelId ?? get().currentChannelId,
          });
        } else {
          set({
            artifacts: data.artifacts,
            hasMore: data.hasMore,
            currentServerId: serverId,
            currentChannelId: options.channelId ?? null,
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

  setChannelFilter: (channelId) => {
    set({ currentChannelId: channelId });
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
  },

  // ---------------------------------------------------------------------------
  // F063: Edit lock actions
  // ---------------------------------------------------------------------------

  acquireEditLock: async (artifactId) => {
    // We must check response.ok directly because the RPC client shape means
    // apiCall's mock in tests returns the body regardless. On non-OK (including
    // 409 CONFLICT), throw so the UI can surface the appropriate error.
    const response = await f063Api.lock.$post({
      param: { id: artifactId },
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      throw new Error(body.message ?? "Failed to acquire edit lock");
    }
    const body = (await response.json()) as {
      ok: boolean;
      value: ArtifactEditLock;
    };
    const lock = body.value;
    set((state) => ({
      editLocks: { ...state.editLocks, [artifactId]: lock },
    }));
    return lock;
  },

  releaseEditLock: async (artifactId) => {
    // Fire-and-forget semantics: even if the server call fails we clear local state.
    try {
      await apiCall<{ ok: boolean }>(
        f063Api.lock.$delete({ param: { id: artifactId } }),
        "Failed to release edit lock",
      );
    } finally {
      set((state) => {
        const { [artifactId]: _removed, ...rest } = state.editLocks;
        return { editLocks: rest };
      });
    }
  },

  refreshEditLockTTL: (artifactId, ttlSeconds = 60) => {
    set((state) => {
      const current = state.editLocks[artifactId];
      if (!current) return state;
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      return {
        editLocks: {
          ...state.editLocks,
          [artifactId]: { ...current, expiresAt },
        },
      };
    });
  },

  // ---------------------------------------------------------------------------
  // F063: Save with saveNonce (I-004 idempotency)
  // ---------------------------------------------------------------------------

  saveArtifactEdit: async (artifactId, data, saveNonce) => {
    // Generate a UUID nonce for retry-safety (I-004) unless caller provides one.
    const nonce =
      saveNonce ??
      (typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`);

    const body: ArtifactPutBody = { ...data, saveNonce: nonce };
    const result = await apiCall<{ ok: boolean; value: Artifact }>(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (api.api.v1.artifacts[":id"].$put as any)({
        param: { id: artifactId },
        json: body,
      }),
      "Failed to save artifact",
    );
    const updated = result.value;

    // Update local cache — WS broadcast will also arrive but we pre-apply it.
    set((state) => ({
      artifacts: state.artifacts.map((a) =>
        a.id === updated.id ? updated : a,
      ),
      selectedArtifact:
        state.selectedArtifact?.id === updated.id
          ? updated
          : state.selectedArtifact,
    }));

    return updated;
  },

  // ---------------------------------------------------------------------------
  // F063: Version history
  // ---------------------------------------------------------------------------

  loadArtifactVersions: async (artifactId) => {
    const result = await apiCall<{ ok: boolean; value: ArtifactVersion[] }>(
      f063Api.versions.$get({ param: { id: artifactId } }),
      "Failed to load artifact versions",
    );
    const versions = result.value;
    set((state) => ({
      versions: { ...state.versions, [artifactId]: versions },
    }));
    return versions;
  },

  getArtifactVersionContent: async (artifactId, versionId) => {
    const result = await apiCall<{
      ok: boolean;
      value: ArtifactVersionWithContent;
    }>(
      f063Api.versions[":versionId"].$get({
        param: { id: artifactId, versionId },
      }),
      "Failed to load version content",
    );
    return result.value;
  },

  restoreArtifactVersion: async (artifactId, versionId) => {
    const result = await apiCall<{ ok: boolean; value: Artifact }>(
      f063Api.versions[":versionId"].restore.$post({
        param: { id: artifactId, versionId },
      }),
      "Failed to restore artifact version",
    );
    const updated = result.value;

    // Update local cache and clear the cached version list so it re-fetches.
    set((state) => {
      const { [artifactId]: _removed, ...versionsRest } = state.versions;
      return {
        artifacts: state.artifacts.map((a) =>
          a.id === updated.id ? updated : a,
        ),
        selectedArtifact:
          state.selectedArtifact?.id === updated.id
            ? updated
            : state.selectedArtifact,
        versions: versionsRest,
      };
    });

    return updated;
  },

  // ---------------------------------------------------------------------------
  // WS event handlers (F045 originals)
  // ---------------------------------------------------------------------------

  handleArtifactCreated: (data: unknown) => {
    const event = data as { type: string; artifact: Artifact };
    const { artifacts, currentServerId, currentChannelId } = get();
    if (event.artifact.serverId !== currentServerId) return;
    // F051: When channel filter is active, only prepend if artifact matches the channel
    if (currentChannelId && event.artifact.channelId !== currentChannelId)
      return;
    set({ artifacts: [event.artifact, ...artifacts] });
  },

  handleArtifactUpdated: (data: unknown) => {
    // F063: ArtifactUpdatedEvent is enriched with optional editor identity and
    // versionNumber. We apply the artifact payload and cache the editor name on
    // the store so viewers can render "Updated by <name>" without a follow-up
    // lookup (the viewer reads lastUpdatedBy[artifactId]).
    const event = data as {
      type: string;
      artifact: Artifact;
      editorId?: string;
      editorUsername?: string | null;
      editorDisplayName?: string | null;
      versionNumber?: number;
    };
    const { artifacts, selectedArtifact, lastUpdatedBy } = get();
    const editorLabel = event.editorDisplayName || event.editorUsername || null;
    set({
      artifacts: artifacts.map((a) =>
        a.id === event.artifact.id ? event.artifact : a,
      ),
      selectedArtifact:
        selectedArtifact?.id === event.artifact.id
          ? event.artifact
          : selectedArtifact,
      lastUpdatedBy: editorLabel
        ? { ...lastUpdatedBy, [event.artifact.id]: editorLabel }
        : lastUpdatedBy,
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

  // ---------------------------------------------------------------------------
  // F063: WS lock handlers
  // ---------------------------------------------------------------------------

  handleArtifactLockAcquired: (data: unknown) => {
    const event = data as ArtifactLockAcquiredEvent;
    const lock: ArtifactEditLock = {
      artifactId: event.artifactId,
      editorId: event.editorId,
      editorUsername: event.editorUsername ?? null,
      editorDisplayName: event.editorDisplayName ?? null,
      acquiredAt: new Date().toISOString(),
      expiresAt: event.expiresAt,
    };
    set((state) => ({
      editLocks: { ...state.editLocks, [event.artifactId]: lock },
      lastUpdatedBy:
        event.editorDisplayName || event.editorUsername
          ? {
              ...state.lastUpdatedBy,
              [event.artifactId]: (event.editorDisplayName ||
                event.editorUsername) as string,
            }
          : state.lastUpdatedBy,
    }));
  },

  handleArtifactLockReleased: (data: unknown) => {
    const event = data as ArtifactLockReleasedEvent;
    set((state) => {
      const { [event.artifactId]: _removed, ...rest } = state.editLocks;
      return { editLocks: rest };
    });
  },

  clearError: () => set({ error: null }),
}));

// ---------------------------------------------------------------------------
// Utility: permission gate for deletion (unchanged from F051)
// ---------------------------------------------------------------------------

/**
 * Check if the current user can delete an artifact.
 * Allowed for: artifact author, agent owner, server owner, or MANAGE_ARTIFACTS permission.
 */
export function canDeleteArtifact(
  artifact: Artifact,
  currentUserId: string,
  agents: AgentProfile[],
  serverOwnerId: string | undefined,
  hasManagePermission: boolean = false,
): boolean {
  if (hasManagePermission) return true;
  if (artifact.authorId === currentUserId) return true;
  const agent = agents.find((a) => a.id === artifact.authorId);
  if (agent?.ownerId === currentUserId) return true;
  if (serverOwnerId === currentUserId) return true;
  return false;
}

// ---------------------------------------------------------------------------
// WS setup function (called from App.tsx)
// ---------------------------------------------------------------------------

/**
 * Setup WebSocket event handlers for artifact events.
 * F063: also wires up lock_acquired / lock_released handlers.
 */
export function setupArtifactHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useArtifactStore.getState();

  const onCreated = (data: unknown) => store.handleArtifactCreated(data);
  const onUpdated = (data: unknown) => store.handleArtifactUpdated(data);
  const onDeleted = (data: unknown) => store.handleArtifactDeleted(data);
  const onLockAcquired = (data: unknown) =>
    useArtifactStore.getState().handleArtifactLockAcquired(data);
  const onLockReleased = (data: unknown) =>
    useArtifactStore.getState().handleArtifactLockReleased(data);

  addHandler("artifact:created", onCreated);
  addHandler("artifact:updated", onUpdated);
  addHandler("artifact:deleted", onDeleted);
  addHandler("artifact:lock_acquired", onLockAcquired);
  addHandler("artifact:lock_released", onLockReleased);

  return () => {
    removeHandler("artifact:created", onCreated);
    removeHandler("artifact:updated", onUpdated);
    removeHandler("artifact:deleted", onDeleted);
    removeHandler("artifact:lock_acquired", onLockAcquired);
    removeHandler("artifact:lock_released", onLockReleased);
  };
}
