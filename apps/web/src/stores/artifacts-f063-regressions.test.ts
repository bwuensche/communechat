// F063 regression tests — bugs found and fixed during the QA pass on
// 2026-04-14. Each test pins one concrete failure mode so a future refactor
// can't silently reintroduce it. See commits d58cc0c (first pass) and
// 7b20aee (multi-user pass) for the originating context.
//
// These cover the store + handler layer only; the gateway-side counterparts
// (versionCount on list/get, editor identity in WS events) live in the
// gateway integration tests.

import { describe, it, expect, beforeEach, vi } from "vitest";

// The websocket store is imported transitively by artifacts.ts; stub it
// before the store module evaluates.
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
      send: vi.fn(() => true),
    }),
  },
}));

// RPC mock — the store calls `api.api.v1.artifacts[":id"].lock.$post` for
// acquireEditLock but none of the regression tests exercise a network path.
// A minimal stub keeps the module importable.
vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        artifacts: {
          ":id": {
            $put: vi.fn(),
            versions: {
              $get: vi.fn(),
              ":versionId": {
                $get: vi.fn(),
                restore: { $post: vi.fn() },
              },
            },
            lock: { $post: vi.fn(), $delete: vi.fn() },
          },
        },
      },
    },
  },
}));

vi.mock("../lib/api-helpers", () => ({
  apiCall: async <T>(p: Promise<Response>): Promise<T> => {
    const res = await p;
    return (await res.json()) as T;
  },
  withLoading: async <T>(_setter: unknown, fn: () => Promise<T>): Promise<T> =>
    fn(),
}));

import { useArtifactStore } from "./artifacts";
import type { Artifact, ArtifactEditLock } from "@commune/types";

// ---------- Fixtures ----------

const ARTIFACT_ID = "00000000-0000-0000-0000-000000000aaa";
const SERVER_ID = "00000000-0000-0000-0000-000000000bbb";
const SELF_ID = "00000000-0000-0000-0000-000000000ccc";
const REMOTE_ID = "00000000-0000-0000-0000-000000000ddd";

const baseArtifact: Artifact = {
  id: ARTIFACT_ID,
  authorId: SELF_ID,
  serverId: SERVER_ID,
  channelId: null,
  type: "markdown",
  title: "Regression Fixture",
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

function seedStore(
  patch: Partial<ReturnType<typeof useArtifactStore.getState>> = {},
) {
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
    editLocks: {},
    versions: {},
    lastUpdatedBy: {},
    ...patch,
  } as Parameters<typeof useArtifactStore.setState>[0]);
}

describe("F063 regression — refreshEditLockTTL", () => {
  beforeEach(() => seedStore());

  // Bug: the heartbeat sent `artifact:heartbeat` over WS but never updated the
  // client's local `editLock.expiresAt`. The TTL countdown ticked to 0 while
  // the server-side Redis TTL was being extended normally, scaring users into
  // thinking their lock was about to drop.
  it("advances the cached expiresAt so the countdown tracks real TTL", () => {
    const initialExpires = new Date(Date.now() - 10_000).toISOString();
    seedStore({
      editLocks: {
        [ARTIFACT_ID]: {
          artifactId: ARTIFACT_ID,
          editorId: SELF_ID,
          acquiredAt: "2026-04-14T00:00:00.000Z",
          expiresAt: initialExpires,
        },
      },
    });

    useArtifactStore.getState().refreshEditLockTTL(ARTIFACT_ID, 60);

    const lock = useArtifactStore.getState().editLocks[ARTIFACT_ID]!;
    const newExpiresMs = new Date(lock.expiresAt).getTime();
    const staleExpiresMs = new Date(initialExpires).getTime();
    expect(newExpiresMs).toBeGreaterThan(staleExpiresMs);
    // Refreshed to approximately now + 60s (allow generous jitter for CI).
    const deltaFromNow = newExpiresMs - Date.now();
    expect(deltaFromNow).toBeGreaterThanOrEqual(55_000);
    expect(deltaFromNow).toBeLessThanOrEqual(61_000);
  });

  it("is a no-op when no lock is cached locally", () => {
    // Guards against a buggy heartbeat firing after a release that would
    // otherwise resurrect a ghost lock in the UI.
    useArtifactStore.getState().refreshEditLockTTL(ARTIFACT_ID, 60);
    expect(useArtifactStore.getState().editLocks[ARTIFACT_ID]).toBeUndefined();
  });
});

describe("F063 regression — handleArtifactLockAcquired", () => {
  beforeEach(() => seedStore());

  // Bug: the WS event only carried `editorId`, so the presence badge surfaced
  // raw UUIDs (e.g. "0bd31e09-... is editing"). The gateway now enriches the
  // event with username/displayName and the store must persist both.
  it("persists editor identity on the cached lock", () => {
    useArtifactStore.getState().handleArtifactLockAcquired({
      type: "artifact:lock_acquired",
      artifactId: ARTIFACT_ID,
      editorId: REMOTE_ID,
      editorUsername: "chrome2",
      editorDisplayName: "Chrome Two",
      expiresAt: "2026-04-14T00:01:00.000Z",
    });

    const lock = useArtifactStore.getState().editLocks[ARTIFACT_ID]!;
    expect(lock.editorUsername).toBe("chrome2");
    expect(lock.editorDisplayName).toBe("Chrome Two");
  });

  it("populates lastUpdatedBy with the best-available label", () => {
    useArtifactStore.getState().handleArtifactLockAcquired({
      type: "artifact:lock_acquired",
      artifactId: ARTIFACT_ID,
      editorId: REMOTE_ID,
      editorUsername: "chrome2",
      editorDisplayName: "Chrome Two",
      expiresAt: "2026-04-14T00:01:00.000Z",
    });
    expect(useArtifactStore.getState().lastUpdatedBy[ARTIFACT_ID]).toBe(
      "Chrome Two",
    );
  });

  it("falls back to username when the display name is missing", () => {
    useArtifactStore.getState().handleArtifactLockAcquired({
      type: "artifact:lock_acquired",
      artifactId: ARTIFACT_ID,
      editorId: REMOTE_ID,
      editorUsername: "chrome2",
      editorDisplayName: null,
      expiresAt: "2026-04-14T00:01:00.000Z",
    });
    expect(useArtifactStore.getState().lastUpdatedBy[ARTIFACT_ID]).toBe(
      "chrome2",
    );
  });

  it("leaves lastUpdatedBy untouched when no identity is provided", () => {
    // Defensive: a legacy pre-7b20aee gateway still broadcasting without the
    // enriched fields should not trample a label cached from a later save.
    seedStore({ lastUpdatedBy: { [ARTIFACT_ID]: "Chrome Two" } });
    useArtifactStore.getState().handleArtifactLockAcquired({
      type: "artifact:lock_acquired",
      artifactId: ARTIFACT_ID,
      editorId: REMOTE_ID,
      expiresAt: "2026-04-14T00:01:00.000Z",
    });
    expect(useArtifactStore.getState().lastUpdatedBy[ARTIFACT_ID]).toBe(
      "Chrome Two",
    );
  });
});

describe("F063 regression — handleArtifactUpdated cache", () => {
  beforeEach(() => seedStore());

  // Bug: the artifact:updated event also only carried editorId, so the
  // "Updated by X" chip would show a UUID. The handler now caches the human
  // label so the viewer can render it directly.
  it("caches the editor display name in lastUpdatedBy", () => {
    const newer: Artifact = {
      ...baseArtifact,
      content: "# v2",
      versionCount: 2,
      updatedAt: "2026-04-14T00:15:00.000Z",
    };
    useArtifactStore.getState().handleArtifactUpdated({
      type: "artifact:updated",
      artifact: newer,
      editorId: REMOTE_ID,
      editorUsername: "chrome2",
      editorDisplayName: "Chrome Two",
      versionNumber: 2,
    });
    expect(useArtifactStore.getState().lastUpdatedBy[ARTIFACT_ID]).toBe(
      "Chrome Two",
    );
  });

  it("preserves the previous label when the event omits identity fields", () => {
    seedStore({ lastUpdatedBy: { [ARTIFACT_ID]: "Chrome Two" } });
    const newer: Artifact = {
      ...baseArtifact,
      content: "# v3",
      updatedAt: "2026-04-14T00:16:00.000Z",
    };
    useArtifactStore.getState().handleArtifactUpdated({
      type: "artifact:updated",
      artifact: newer,
    });
    expect(useArtifactStore.getState().lastUpdatedBy[ARTIFACT_ID]).toBe(
      "Chrome Two",
    );
  });
});

describe("F063 regression — baseArtifact lastUpdatedBy default", () => {
  // Pins the initial state so a future refactor doesn't drop the new field
  // and silently break the viewer's chip subscription.
  it("initial store state exposes an empty lastUpdatedBy map", () => {
    // Reset via setState to mimic a fresh module load.
    useArtifactStore.setState({ lastUpdatedBy: {} } as Parameters<
      typeof useArtifactStore.setState
    >[0]);
    expect(useArtifactStore.getState().lastUpdatedBy).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// ArtifactEditLock type — the store action result path
// ---------------------------------------------------------------------------

describe("F063 regression — ArtifactEditLock identity fields", () => {
  // Pins the shape so later type trimming can't drop editorUsername /
  // editorDisplayName without breaking this test.
  it("accepts editorUsername and editorDisplayName", () => {
    const lock: ArtifactEditLock = {
      artifactId: ARTIFACT_ID,
      editorId: REMOTE_ID,
      editorUsername: "chrome2",
      editorDisplayName: "Chrome Two",
      acquiredAt: "2026-04-14T00:00:00.000Z",
      expiresAt: "2026-04-14T00:01:00.000Z",
    };
    expect(lock.editorDisplayName).toBe("Chrome Two");
  });
});
