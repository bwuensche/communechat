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
import {
  apiCall,
  ApiError,
  formDataFetch,
  withLoading,
} from "../lib/api-helpers";
import { useWebSocketStore } from "./websocket";

/**
 * F063 hardening: typed error surfaces for the save path so callers in the
 * editor / viewer can branch without string-matching on messages.
 *
 * Semantics:
 *   - `ArtifactVersionConflictError` — gateway rejected the save because
 *     another editor has already persisted a newer version. Non-destructive:
 *     the UI should preserve the dirty buffer and prompt for reload.
 *   - `ArtifactLockLostError` — the save path rejected with LOCK_EXPIRING
 *     and the one-shot auto-retry also failed. The client lost its edit lock
 *     (likely because the server-side TTL expired and another user acquired).
 */
export class ArtifactVersionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactVersionConflictError";
  }
}

export class ArtifactLockLostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactLockLostError";
  }
}

// ---------------------------------------------------------------------------
// F063 hardening (2026-04-15): the hono RPC AppType chain surfaces every
// F063 route directly, so the previous `f063Api` escape-hatch facade and
// `as any` casts have been removed. The type-level guard in
// `artifacts-rpc-types.test-d.ts` fails `tsc` if a future change collapses
// this inference again.
// ---------------------------------------------------------------------------

// F063: PUT body type extension. `saveNonce` is a new field added in F063;
// `baseVersion` is from the F063 hardening patch (optimistic concurrency).
type ArtifactPutBody = {
  title?: string;
  summary?: string;
  content?: string;
  metadata?: Record<string, unknown>;
  pinned?: boolean;
  saveNonce?: string;
  baseVersion?: string;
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
  currentCategoryId: string | null;
  filterType: ArtifactType | null;
  filterAuthorId: string | null;
  searchQuery: string | null;

  // F063: Lock + version state
  editLocks: Record<string, ArtifactEditLock>;
  versions: Record<string, ArtifactVersion[]>;
  /**
   * F063 hardening (PR-2): effective `artifactRetentionCap` per artifact,
   * populated from the versions-list response. The history panel reads this
   * to show a correct "at cap" footer regardless of the server setting
   * (default 50, tunable 5–500 via F053 server settings).
   */
  retentionCaps: Record<string, number>;
  /** Human label ("Chrome Two") of the last remote editor per artifact, populated from artifact:updated events. Used by the "Updated by X" chip. */
  lastUpdatedBy: Record<string, string>;

  // Actions
  fetchArtifacts: (
    serverId: string,
    options?: {
      authorId?: string;
      channelId?: string;
      categoryId?: string;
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
    categoryId?: string;
    type: ArtifactType;
    title: string;
    summary?: string;
    content: string;
    metadata?: Record<string, unknown>;
  }) => Promise<Artifact>;
  /**
   * F064: Create an artifact from an uploaded file. Posts multipart to
   * `POST /api/v1/artifacts/upload`; the gateway infers `ArtifactType`
   * from MIME/extension and defaults `title` to the filename when not
   * provided. FormData uploads bypass the typed RPC client (same
   * established pattern as avatar/file uploads).
   */
  uploadArtifactFile: (
    file: File,
    opts: {
      serverId: string;
      channelId?: string;
      categoryId?: string;
      title?: string;
      summary?: string;
    },
  ) => Promise<Artifact>;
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

  // F063: Save with saveNonce (idempotent, I-004) and baseVersion (F063
  // hardening: optimistic concurrency). The store reads `artifact.updatedAt`
  // from local state as the baseVersion automatically; callers can override
  // via `opts.baseVersion`. Throws `ArtifactVersionConflictError` on stale
  // baseVersion and `ArtifactLockLostError` when the one-shot LOCK_EXPIRING
  // auto-retry also fails.
  saveArtifactEdit: (
    artifactId: string,
    data: {
      content?: string;
      title?: string;
      summary?: string;
      metadata?: Record<string, unknown>;
    },
    saveNonce?: string,
    opts?: { baseVersion?: string },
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
  currentCategoryId: null,
  filterType: null,
  filterAuthorId: null,
  searchQuery: null,

  // F063 initial state
  editLocks: {},
  versions: {},
  retentionCaps: {},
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
              ...(options.categoryId && { categoryId: options.categoryId }),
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
            currentCategoryId: options.categoryId ?? get().currentCategoryId,
          });
        } else {
          set({
            artifacts: data.artifacts,
            hasMore: data.hasMore,
            currentServerId: serverId,
            currentChannelId: options.channelId ?? null,
            currentCategoryId: options.categoryId ?? null,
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

  uploadArtifactFile: async (file, opts) => {
    return withLoading(
      set as (partial: Record<string, unknown>) => void,
      async () => {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("serverId", opts.serverId);
        if (opts.channelId) fd.append("channelId", opts.channelId);
        if (opts.categoryId) fd.append("categoryId", opts.categoryId);
        if (opts.title) fd.append("title", opts.title);
        if (opts.summary) fd.append("summary", opts.summary);
        const body = await formDataFetch<{ ok: boolean; value: Artifact }>(
          "/api/v1/artifacts/upload",
          "POST",
          fd,
          "Failed to upload artifact",
        );
        // WS broadcast will add it to the list (handleArtifactCreated).
        return body.value;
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
    const response = await api.api.v1.artifacts[":id"].lock.$post({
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
        api.api.v1.artifacts[":id"].lock.$delete({ param: { id: artifactId } }),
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
  // F063: Save with saveNonce (I-004 idempotency) and baseVersion (F063
  // hardening: optimistic concurrency).
  // ---------------------------------------------------------------------------

  saveArtifactEdit: async (artifactId, data, saveNonce, opts) => {
    // Generate a UUID nonce for retry-safety (I-004) unless caller provides one.
    // The SAME nonce is reused across the optional LOCK_EXPIRING retry so the
    // server-side dedup index can tell our second attempt isn't a duplicate save.
    const nonce =
      saveNonce ??
      (typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`);

    // Resolve baseVersion: caller override > cached artifact updatedAt >
    // undefined (stateless fallback → lock-only enforcement server-side).
    const cached =
      get().artifacts.find((a) => a.id === artifactId) ??
      (get().selectedArtifact?.id === artifactId
        ? get().selectedArtifact
        : null);
    const baseVersion = opts?.baseVersion ?? cached?.updatedAt;

    const body: ArtifactPutBody = {
      ...data,
      saveNonce: nonce,
      ...(baseVersion ? { baseVersion } : {}),
    };

    // Attempt the save. On LOCK_EXPIRING, refresh the lock once and retry
    // exactly once — masks the common TTL-edge case where a user has been
    // sitting on a dirty buffer for ~30+ seconds.
    const attemptSave = async (): Promise<Artifact> => {
      const result = await apiCall<{ ok: boolean; value: Artifact }>(
        api.api.v1.artifacts[":id"].$put({
          param: { id: artifactId },
          json: body,
        }),
        "Failed to save artifact",
      );
      return result.value;
    };

    let updated: Artifact;
    try {
      updated = await attemptSave();
    } catch (error) {
      if (error instanceof ApiError && error.code === "LOCK_EXPIRING") {
        // Refresh the lock via acquire (refresh is idempotent when caller
        // already holds), then retry the save exactly once.
        try {
          await get().acquireEditLock(artifactId);
        } catch (refreshError) {
          throw new ArtifactLockLostError(
            refreshError instanceof Error
              ? refreshError.message
              : "Edit lock expired and could not be refreshed",
          );
        }
        try {
          updated = await attemptSave();
        } catch (retryError) {
          if (
            retryError instanceof ApiError &&
            (retryError.code === "LOCK_EXPIRING" ||
              retryError.code === "LOCK_HELD")
          ) {
            throw new ArtifactLockLostError(retryError.message);
          }
          if (
            retryError instanceof ApiError &&
            retryError.code === "VERSION_CONFLICT"
          ) {
            throw new ArtifactVersionConflictError(retryError.message);
          }
          throw retryError;
        }
      } else if (
        error instanceof ApiError &&
        error.code === "VERSION_CONFLICT"
      ) {
        throw new ArtifactVersionConflictError(error.message);
      } else {
        throw error;
      }
    }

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
    // F063 hardening (PR-2): response is now
    // `{ ok, value: { versions, retentionCap } }`. The retentionCap is the
    // effective server-side setting so the history panel's "at cap" footer
    // reflects reality instead of hardcoding 50.
    const result = await apiCall<{
      ok: boolean;
      value: { versions: ArtifactVersion[]; retentionCap: number };
    }>(
      api.api.v1.artifacts[":id"].versions.$get({
        param: { id: artifactId },
      }),
      "Failed to load artifact versions",
    );
    const { versions, retentionCap } = result.value;
    set((state) => ({
      versions: { ...state.versions, [artifactId]: versions },
      retentionCaps: { ...state.retentionCaps, [artifactId]: retentionCap },
    }));
    return versions;
  },

  getArtifactVersionContent: async (artifactId, versionId) => {
    const result = await apiCall<{
      ok: boolean;
      value: ArtifactVersionWithContent;
    }>(
      api.api.v1.artifacts[":id"].versions[":versionId"].$get({
        param: { id: artifactId, versionId },
      }),
      "Failed to load version content",
    );
    return result.value;
  },

  restoreArtifactVersion: async (artifactId, versionId) => {
    const result = await apiCall<{ ok: boolean; value: Artifact }>(
      api.api.v1.artifacts[":id"].versions[":versionId"].restore.$post({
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
    const { artifacts, currentServerId, currentChannelId, currentCategoryId } =
      get();
    if (event.artifact.serverId !== currentServerId) return;
    if (currentChannelId && event.artifact.channelId !== currentChannelId)
      return;
    if (currentCategoryId && event.artifact.categoryId !== currentCategoryId)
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
