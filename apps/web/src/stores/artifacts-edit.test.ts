// F063: Frontend store test scaffold for artifact editor actions.
//
// The new actions live in the same `useArtifactStore` as the existing F051/F058
// behaviors. This file tests ONLY the F063 additions (save with version, lock
// acquire/release, version list/content, restore, WS lock handlers).
//
// TDD scaffold — fails until the frontend agent extends the store. The agent
// MAY add tests but MUST NOT delete or skip any pre-written test.

import { describe, it, expect, beforeEach, vi } from "vitest";

// ---------- RPC mocks ----------
//
// The shape below mirrors the hono RPC route tree that the backend agent will
// expose for F063. If the agent's implementation uses different method names,
// the agent should flag the mismatch rather than silently renaming tests.

const mockVersionsGet = vi.fn();
const mockVersionGet = vi.fn();
const mockRestorePost = vi.fn();
const mockLockPost = vi.fn();
const mockLockDelete = vi.fn();
const mockArtifactPut = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        artifacts: {
          ":id": {
            $put: (args: unknown) => mockArtifactPut(args),
            versions: {
              $get: (args: unknown) => mockVersionsGet(args),
              ":versionId": {
                $get: (args: unknown) => mockVersionGet(args),
                restore: {
                  $post: (args: unknown) => mockRestorePost(args),
                },
              },
            },
            lock: {
              $post: (args: unknown) => mockLockPost(args),
              $delete: (args: unknown) => mockLockDelete(args),
            },
          },
        },
      },
    },
  },
}));

vi.mock("../lib/api-helpers", () => ({
  apiCall: async <T>(p: Promise<Response>): Promise<T> => {
    const res = await p;
    const data = (await res.json()) as T;
    return data;
  },
  withLoading: async <T>(
    _setter: unknown,
    fn: () => Promise<T>,
    _opts?: unknown,
  ): Promise<T> => fn(),
}));

vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    }),
  },
}));

import { useArtifactStore } from "./artifacts";
import type {
  Artifact,
  ArtifactEditLock,
  ArtifactVersion,
  ArtifactVersionWithContent,
} from "@commune/types";

// ---------- Fixtures ----------

const ARTIFACT_ID = "00000000-0000-0000-0000-000000000aaa";
const SERVER_ID = "00000000-0000-0000-0000-000000000bbb";
const EDITOR_ID = "00000000-0000-0000-0000-000000000ccc";

const baseArtifact: Artifact = {
  id: ARTIFACT_ID,
  authorId: EDITOR_ID,
  serverId: SERVER_ID,
  channelId: null,
  type: "markdown",
  title: "Test Doc",
  summary: null,
  content: "# v1",
  metadata: null,
  pinned: false,
  createdAt: "2026-04-14T00:00:00.000Z",
  updatedAt: "2026-04-14T00:00:00.000Z",
  versionCount: 1,
  currentEditLock: null,
  collaborationMode: "solo",
};

function okJsonResponse(body: unknown): Response {
  return {
    ok: true,
    json: async () => body,
  } as unknown as Response;
}

function makeVersion(versionNumber: number): ArtifactVersion {
  return {
    id: `v-${versionNumber}`,
    artifactId: ARTIFACT_ID,
    versionNumber,
    editorId: EDITOR_ID,
    title: "Test Doc",
    summary: null,
    createdAt: `2026-04-14T00:0${versionNumber}:00.000Z`,
  };
}

// ---------- F063 store-surface contract helper ----------
//
// The frontend agent adds these methods + state fields to the `ArtifactState`
// interface in `apps/web/src/stores/artifacts.ts`. While the agent is
// implementing, the tests reference them via this typed handle so the file
// still compiles. Each test still fails at runtime until the corresponding
// store method exists — that is the TDD gate.

type F063StoreExtensions = {
  editLocks: Record<string, ArtifactEditLock>;
  versions: Record<string, ArtifactVersion[]>;
  acquireEditLock: (artifactId: string) => Promise<ArtifactEditLock>;
  releaseEditLock: (artifactId: string) => Promise<void>;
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
  loadArtifactVersions: (artifactId: string) => Promise<ArtifactVersion[]>;
  getArtifactVersionContent: (
    artifactId: string,
    versionId: string,
  ) => Promise<ArtifactVersionWithContent>;
  restoreArtifactVersion: (
    artifactId: string,
    versionId: string,
  ) => Promise<Artifact>;
  handleArtifactLockAcquired: (data: unknown) => void;
  handleArtifactLockReleased: (data: unknown) => void;
};

function f063State(): F063StoreExtensions {
  return useArtifactStore.getState() as unknown as F063StoreExtensions;
}

function setF063State(
  patch: Partial<F063StoreExtensions> &
    Partial<ReturnType<typeof useArtifactStore.getState>>,
): void {
  useArtifactStore.setState(
    patch as Parameters<typeof useArtifactStore.setState>[0],
  );
}

describe("F063 — useArtifactStore editor actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset the zustand store to its initial state before each test.
    // Seeds the artifact into the local cache so actions can target it.
    useArtifactStore.setState({
      artifacts: [{ ...baseArtifact }],
      hasMore: false,
      selectedArtifact: { ...baseArtifact },
      loading: false,
      error: null,
      currentServerId: SERVER_ID,
      currentChannelId: null,
      filterType: null,
      filterAuthorId: null,
      searchQuery: null,
      // F063 additions — the test asserts their presence via the actions
      editLocks: {},
      versions: {},
    } as Parameters<typeof useArtifactStore.setState>[0]);
  });

  // -------------------------------------------------------------------------
  // acquireEditLock / releaseEditLock
  // -------------------------------------------------------------------------

  describe("acquireEditLock", () => {
    it("calls POST /artifacts/:id/lock and stores the returned lock in editLocks", async () => {
      const lock: ArtifactEditLock = {
        artifactId: ARTIFACT_ID,
        editorId: EDITOR_ID,
        acquiredAt: "2026-04-14T00:10:00.000Z",
        expiresAt: "2026-04-14T00:11:00.000Z",
      };
      mockLockPost.mockResolvedValueOnce(
        okJsonResponse({ ok: true, value: lock }),
      );

      const result = await f063State().acquireEditLock(ARTIFACT_ID);

      expect(mockLockPost).toHaveBeenCalledTimes(1);
      expect(result.editorId).toBe(EDITOR_ID);
      expect(f063State().editLocks[ARTIFACT_ID]).toEqual(lock);
    });

    it("throws and does NOT store a lock when the server returns 409", async () => {
      mockLockPost.mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          code: "LOCK_HELD",
          message: "Another user is editing",
          holder: {
            editorId: "someone-else",
            expiresAt: "2026-04-14T00:12:00.000Z",
          },
        }),
      } as unknown as Response);

      await expect(
        f063State().acquireEditLock(ARTIFACT_ID),
      ).rejects.toBeDefined();

      expect(f063State().editLocks[ARTIFACT_ID]).toBeUndefined();
    });
  });

  describe("releaseEditLock", () => {
    it("calls DELETE /artifacts/:id/lock and removes the lock from editLocks", async () => {
      // Pre-seed an existing lock
      useArtifactStore.setState({
        editLocks: {
          [ARTIFACT_ID]: {
            artifactId: ARTIFACT_ID,
            editorId: EDITOR_ID,
            acquiredAt: "2026-04-14T00:10:00.000Z",
            expiresAt: "2026-04-14T00:11:00.000Z",
          },
        },
      } as Parameters<typeof useArtifactStore.setState>[0]);

      mockLockDelete.mockResolvedValueOnce(okJsonResponse({ ok: true }));

      await f063State().releaseEditLock(ARTIFACT_ID);

      expect(mockLockDelete).toHaveBeenCalledTimes(1);
      expect(f063State().editLocks[ARTIFACT_ID]).toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // saveArtifactEdit — PUT with saveNonce, updates local state
  // -------------------------------------------------------------------------

  describe("saveArtifactEdit", () => {
    it("PUTs with a generated saveNonce and returns the updated artifact", async () => {
      const updatedArtifact: Artifact = {
        ...baseArtifact,
        content: "# v2",
        versionCount: 2,
        updatedAt: "2026-04-14T00:15:00.000Z",
      };
      mockArtifactPut.mockResolvedValueOnce(
        okJsonResponse({ ok: true, value: updatedArtifact }),
      );

      const result = await f063State().saveArtifactEdit(ARTIFACT_ID, {
        content: "# v2",
      });

      expect(mockArtifactPut).toHaveBeenCalledTimes(1);
      const call = mockArtifactPut.mock.calls[0]![0] as {
        json: { content: string; saveNonce?: string };
      };
      // saveNonce must be present and be a UUID
      expect(call.json.content).toBe("# v2");
      expect(call.json.saveNonce).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(result.versionCount).toBe(2);
    });

    it("uses a caller-supplied saveNonce if provided (for retry-safe flows)", async () => {
      const explicitNonce = "11111111-2222-3333-4444-555555555555";
      mockArtifactPut.mockResolvedValueOnce(
        okJsonResponse({ ok: true, value: baseArtifact }),
      );

      await f063State().saveArtifactEdit(
        ARTIFACT_ID,
        { content: "body" },
        explicitNonce,
      );

      const call = mockArtifactPut.mock.calls[0]![0] as {
        json: { saveNonce?: string };
      };
      expect(call.json.saveNonce).toBe(explicitNonce);
    });
  });

  // -------------------------------------------------------------------------
  // loadArtifactVersions + getArtifactVersionContent + restoreArtifactVersion
  // -------------------------------------------------------------------------

  describe("loadArtifactVersions", () => {
    it("fetches versions and stores them in the versions map", async () => {
      const versions = [makeVersion(3), makeVersion(2), makeVersion(1)];
      mockVersionsGet.mockResolvedValueOnce(
        okJsonResponse({ ok: true, value: versions }),
      );

      const returned = await f063State().loadArtifactVersions(ARTIFACT_ID);

      expect(returned).toHaveLength(3);
      expect(f063State().versions[ARTIFACT_ID]).toEqual(versions);
      // Assert newest first
      expect(returned[0]!.versionNumber).toBe(3);
    });
  });

  describe("getArtifactVersionContent", () => {
    it("fetches the full content of a specific version", async () => {
      const withContent: ArtifactVersionWithContent = {
        ...makeVersion(2),
        content: "# v2 content",
      };
      mockVersionGet.mockResolvedValueOnce(
        okJsonResponse({ ok: true, value: withContent }),
      );

      const result = await f063State().getArtifactVersionContent(
        ARTIFACT_ID,
        withContent.id,
      );

      expect(result.content).toBe("# v2 content");
    });
  });

  describe("restoreArtifactVersion", () => {
    it("POSTs restore and refreshes the artifact + versions", async () => {
      const updatedArtifact: Artifact = {
        ...baseArtifact,
        content: "# v2 content (restored)",
        versionCount: 4,
      };
      mockRestorePost.mockResolvedValueOnce(
        okJsonResponse({ ok: true, value: updatedArtifact }),
      );

      const result = await f063State().restoreArtifactVersion(
        ARTIFACT_ID,
        "v-2",
      );

      expect(mockRestorePost).toHaveBeenCalledTimes(1);
      expect(result.versionCount).toBe(4);
      expect(result.content).toBe("# v2 content (restored)");
    });
  });

  // -------------------------------------------------------------------------
  // WS event handlers — lock acquired / released / updated (enriched)
  // -------------------------------------------------------------------------

  describe("WS event handlers", () => {
    it("handleArtifactLockAcquired stores the lock in editLocks", () => {
      f063State().handleArtifactLockAcquired({
        type: "artifact:lock_acquired",
        artifactId: ARTIFACT_ID,
        editorId: "someone-else",
        expiresAt: "2026-04-14T00:20:00.000Z",
      });

      const lock = f063State().editLocks[ARTIFACT_ID];
      expect(lock).toBeDefined();
      expect(lock!.editorId).toBe("someone-else");
      expect(lock!.expiresAt).toBe("2026-04-14T00:20:00.000Z");
    });

    it("handleArtifactLockReleased clears the lock from editLocks", () => {
      useArtifactStore.setState({
        editLocks: {
          [ARTIFACT_ID]: {
            artifactId: ARTIFACT_ID,
            editorId: "someone-else",
            acquiredAt: "2026-04-14T00:20:00.000Z",
            expiresAt: "2026-04-14T00:21:00.000Z",
          },
        },
      } as Parameters<typeof useArtifactStore.setState>[0]);

      f063State().handleArtifactLockReleased({
        type: "artifact:lock_released",
        artifactId: ARTIFACT_ID,
        editorId: "someone-else",
      });

      expect(f063State().editLocks[ARTIFACT_ID]).toBeUndefined();
    });

    it("handleArtifactUpdated (enriched) updates the artifact in place and bumps versionCount", () => {
      const newer: Artifact = {
        ...baseArtifact,
        content: "# v2",
        versionCount: 2,
        updatedAt: "2026-04-14T00:15:00.000Z",
      };

      useArtifactStore.getState().handleArtifactUpdated({
        type: "artifact:updated",
        artifact: newer,
        editorId: "someone-else",
        versionNumber: 2,
      });

      const updatedInList = useArtifactStore
        .getState()
        .artifacts.find((a) => a.id === ARTIFACT_ID);
      expect(updatedInList?.content).toBe("# v2");
      expect(updatedInList?.versionCount).toBe(2);
    });
  });
});
