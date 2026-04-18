/**
 * Artifact Store Tests
 * Tests for artifact CRUD, filtering, and WS event handlers
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useArtifactStore } from "./artifacts";
import type { Artifact, ArtifactType } from "@commune/types";

// Mock RPC client
const mockArtifactsGet = vi.fn();
const mockArtifactsPost = vi.fn();
const mockArtifactByIdGet = vi.fn();
const mockArtifactByIdPut = vi.fn();
const mockArtifactByIdDelete = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        artifacts: {
          $get: (args: unknown) => mockArtifactsGet(args),
          $post: (args: unknown) => mockArtifactsPost(args),
          [":id"]: {
            $get: (args: unknown) => mockArtifactByIdGet(args),
            $put: (args: unknown) => mockArtifactByIdPut(args),
            $delete: (args: unknown) => mockArtifactByIdDelete(args),
          },
        },
      },
    },
  },
}));

// Mock websocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    }),
  },
}));

// ---------- Helpers ----------

function makeArtifact(overrides: Partial<Artifact> = {}): Artifact {
  return {
    id: "art-1",
    authorId: "user-1",
    serverId: "server-1",
    channelId: "channel-1",
    categoryId: null,
    type: "markdown" as ArtifactType,
    title: "Test Artifact",
    summary: "A test summary",
    content: "# Hello",
    metadata: null,
    pinned: false,
    createdAt: "2025-01-01T00:00:00Z",
    updatedAt: "2025-01-01T00:00:00Z",
    ...overrides,
  };
}

function mockOkResponse(body: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(body),
  };
}

/** Mock a successful Result-wrapped response: { ok: true, value: body } */
function mockResultResponse(body: unknown) {
  return mockOkResponse({ ok: true, value: body });
}

function mockErrorResponse(message: string) {
  return {
    ok: false,
    json: () => Promise.resolve({ message }),
  };
}

const initialState = {
  artifacts: [],
  hasMore: false,
  selectedArtifact: null,
  loading: false,
  error: null,
  currentServerId: null,
  filterType: null,
  filterAuthorId: null,
};

// ---------- Suite ----------

describe("artifact store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useArtifactStore.setState(initialState);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ---- fetchArtifacts ----

  describe("fetchArtifacts", () => {
    it("should fetch artifacts and store them", async () => {
      const artifacts = [
        makeArtifact({ id: "a1" }),
        makeArtifact({ id: "a2" }),
      ];
      mockArtifactsGet.mockResolvedValueOnce(
        mockResultResponse({ artifacts, hasMore: false }),
      );

      await useArtifactStore.getState().fetchArtifacts("server-1");

      expect(mockArtifactsGet).toHaveBeenCalledWith(
        expect.objectContaining({
          query: expect.objectContaining({ serverId: "server-1" }),
        }),
      );

      const state = useArtifactStore.getState();
      expect(state.artifacts).toEqual(artifacts);
      expect(state.hasMore).toBe(false);
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
      expect(state.currentServerId).toBe("server-1");
    });

    it("should pass query options to RPC call", async () => {
      mockArtifactsGet.mockResolvedValueOnce(
        mockResultResponse({ artifacts: [], hasMore: false }),
      );

      await useArtifactStore.getState().fetchArtifacts("server-1", {
        authorId: "user-1",
        channelId: "ch-1",
        type: "html",
        limit: 25,
        before: "2025-06-01T00:00:00Z",
      });

      expect(mockArtifactsGet).toHaveBeenCalledWith(
        expect.objectContaining({
          query: expect.objectContaining({
            serverId: "server-1",
            authorId: "user-1",
            channelId: "ch-1",
            type: "html",
            limit: "25",
            before: "2025-06-01T00:00:00Z",
          }),
        }),
      );
    });

    it("should replace artifacts when append is not set", async () => {
      useArtifactStore.setState({
        artifacts: [makeArtifact({ id: "old" })],
      });

      const newArtifacts = [makeArtifact({ id: "new" })];
      mockArtifactsGet.mockResolvedValueOnce(
        mockResultResponse({ artifacts: newArtifacts, hasMore: false }),
      );

      await useArtifactStore.getState().fetchArtifacts("server-1");

      const state = useArtifactStore.getState();
      expect(state.artifacts).toHaveLength(1);
      expect(state.artifacts[0]!.id).toBe("new");
    });

    it("should append artifacts when append option is true", async () => {
      const existing = [makeArtifact({ id: "existing" })];
      useArtifactStore.setState({ artifacts: existing });

      const moreArtifacts = [makeArtifact({ id: "appended" })];
      mockArtifactsGet.mockResolvedValueOnce(
        mockResultResponse({ artifacts: moreArtifacts, hasMore: true }),
      );

      await useArtifactStore
        .getState()
        .fetchArtifacts("server-1", { append: true });

      const state = useArtifactStore.getState();
      expect(state.artifacts).toHaveLength(2);
      expect(state.artifacts[0]!.id).toBe("existing");
      expect(state.artifacts[1]!.id).toBe("appended");
      expect(state.hasMore).toBe(true);
    });

    it("should set loading true during request", async () => {
      let capturedLoading = false;
      mockArtifactsGet.mockImplementation(() => {
        capturedLoading = useArtifactStore.getState().loading;
        return Promise.resolve(
          mockResultResponse({ artifacts: [], hasMore: false }),
        );
      });

      await useArtifactStore.getState().fetchArtifacts("server-1");
      expect(capturedLoading).toBe(true);
    });

    it("should set error on non-ok response", async () => {
      mockArtifactsGet.mockResolvedValueOnce(mockErrorResponse("Server error"));

      await useArtifactStore.getState().fetchArtifacts("server-1");

      const state = useArtifactStore.getState();
      expect(state.error).toBe("Server error");
      expect(state.loading).toBe(false);
    });
  });

  // ---- getArtifact ----

  describe("getArtifact", () => {
    it("should fetch a single artifact by id", async () => {
      const artifact = makeArtifact({ id: "art-99" });
      mockArtifactByIdGet.mockResolvedValueOnce(mockResultResponse(artifact));

      const result = await useArtifactStore.getState().getArtifact("art-99");

      expect(mockArtifactByIdGet).toHaveBeenCalledWith(
        expect.objectContaining({ param: { id: "art-99" } }),
      );
      expect(result).toEqual(artifact);
    });

    it("should throw on non-ok response", async () => {
      mockArtifactByIdGet.mockResolvedValueOnce(mockErrorResponse("Not found"));

      await expect(
        useArtifactStore.getState().getArtifact("missing"),
      ).rejects.toThrow("Not found");
    });
  });

  // ---- createArtifact ----

  describe("createArtifact", () => {
    it("should create an artifact and return it", async () => {
      const created = makeArtifact({ id: "created-1" });
      mockArtifactsPost.mockResolvedValueOnce(mockResultResponse(created));

      const result = await useArtifactStore.getState().createArtifact({
        serverId: "server-1",
        type: "markdown",
        title: "New Doc",
        content: "# Content",
      });

      expect(result).toEqual(created);
      expect(mockArtifactsPost).toHaveBeenCalledWith(
        expect.objectContaining({
          json: expect.objectContaining({
            serverId: "server-1",
            type: "markdown",
            title: "New Doc",
            content: "# Content",
          }),
        }),
      );

      expect(useArtifactStore.getState().loading).toBe(false);
    });

    it("should set error and throw on failure", async () => {
      mockArtifactsPost.mockResolvedValueOnce(
        mockErrorResponse("Validation error"),
      );

      await expect(
        useArtifactStore.getState().createArtifact({
          serverId: "server-1",
          type: "html",
          title: "",
          content: "",
        }),
      ).rejects.toThrow("Validation error");

      expect(useArtifactStore.getState().error).toBe("Validation error");
      expect(useArtifactStore.getState().loading).toBe(false);
    });
  });

  // ---- updateArtifact ----

  describe("updateArtifact", () => {
    it("should update an artifact", async () => {
      mockArtifactByIdPut.mockResolvedValueOnce(mockOkResponse({}));

      await useArtifactStore
        .getState()
        .updateArtifact("art-1", { title: "Updated Title" });

      expect(mockArtifactByIdPut).toHaveBeenCalledWith(
        expect.objectContaining({
          param: { id: "art-1" },
          json: expect.objectContaining({ title: "Updated Title" }),
        }),
      );

      expect(useArtifactStore.getState().loading).toBe(false);
    });

    it("should set error and throw on failure", async () => {
      mockArtifactByIdPut.mockResolvedValueOnce(mockErrorResponse("Forbidden"));

      await expect(
        useArtifactStore.getState().updateArtifact("art-1", { title: "X" }),
      ).rejects.toThrow("Forbidden");

      expect(useArtifactStore.getState().error).toBe("Forbidden");
      expect(useArtifactStore.getState().loading).toBe(false);
    });
  });

  // ---- deleteArtifact ----

  describe("deleteArtifact", () => {
    it("should delete an artifact", async () => {
      mockArtifactByIdDelete.mockResolvedValueOnce(mockOkResponse({}));

      await useArtifactStore.getState().deleteArtifact("art-1");

      expect(mockArtifactByIdDelete).toHaveBeenCalledWith(
        expect.objectContaining({ param: { id: "art-1" } }),
      );

      expect(useArtifactStore.getState().loading).toBe(false);
    });

    it("should set error and throw on failure", async () => {
      mockArtifactByIdDelete.mockResolvedValueOnce(
        mockErrorResponse("Not found"),
      );

      await expect(
        useArtifactStore.getState().deleteArtifact("missing"),
      ).rejects.toThrow("Not found");

      expect(useArtifactStore.getState().error).toBe("Not found");
      expect(useArtifactStore.getState().loading).toBe(false);
    });
  });

  // ---- selectArtifact ----

  describe("selectArtifact", () => {
    it("should set selectedArtifact", () => {
      const artifact = makeArtifact();
      useArtifactStore.getState().selectArtifact(artifact);
      expect(useArtifactStore.getState().selectedArtifact).toEqual(artifact);
    });

    it("should clear selectedArtifact with null", () => {
      useArtifactStore.setState({ selectedArtifact: makeArtifact() });
      useArtifactStore.getState().selectArtifact(null);
      expect(useArtifactStore.getState().selectedArtifact).toBeNull();
    });
  });

  // ---- setFilters ----

  describe("setFilters", () => {
    it("should set filterType", () => {
      useArtifactStore.getState().setFilters({ type: "html" });

      expect(useArtifactStore.getState().filterType).toBe("html");
      expect(useArtifactStore.getState().filterAuthorId).toBeNull();
    });

    it("should set filterAuthorId", () => {
      useArtifactStore.getState().setFilters({ authorId: "user-1" });

      expect(useArtifactStore.getState().filterAuthorId).toBe("user-1");
      expect(useArtifactStore.getState().filterType).toBeNull();
    });

    it("should set both filters at once", () => {
      useArtifactStore
        .getState()
        .setFilters({ type: "json", authorId: "user-2" });

      expect(useArtifactStore.getState().filterType).toBe("json");
      expect(useArtifactStore.getState().filterAuthorId).toBe("user-2");
    });

    it("should clear filters with null", () => {
      useArtifactStore.setState({
        filterType: "html",
        filterAuthorId: "user-1",
      });
      useArtifactStore.getState().setFilters({ type: null, authorId: null });

      expect(useArtifactStore.getState().filterType).toBeNull();
      expect(useArtifactStore.getState().filterAuthorId).toBeNull();
    });

    it("should preserve unspecified filters", () => {
      useArtifactStore.setState({
        filterType: "html",
        filterAuthorId: "user-1",
      });
      // Only update type, authorId should stay
      useArtifactStore.getState().setFilters({ type: "json" });

      expect(useArtifactStore.getState().filterType).toBe("json");
      expect(useArtifactStore.getState().filterAuthorId).toBe("user-1");
    });
  });

  // ---- handleArtifactCreated ----

  describe("handleArtifactCreated", () => {
    it("should prepend artifact when matching current server", () => {
      const existing = makeArtifact({ id: "old", serverId: "server-1" });
      useArtifactStore.setState({
        artifacts: [existing],
        currentServerId: "server-1",
      });

      const newArtifact = makeArtifact({ id: "new", serverId: "server-1" });
      useArtifactStore.getState().handleArtifactCreated({
        type: "artifact:created",
        artifact: newArtifact,
      });

      const state = useArtifactStore.getState();
      expect(state.artifacts).toHaveLength(2);
      expect(state.artifacts[0]!.id).toBe("new");
      expect(state.artifacts[1]!.id).toBe("old");
    });

    it("should not add artifact when server does not match", () => {
      useArtifactStore.setState({
        artifacts: [makeArtifact({ id: "existing" })],
        currentServerId: "server-1",
      });

      const otherArtifact = makeArtifact({
        id: "other",
        serverId: "server-2",
      });
      useArtifactStore.getState().handleArtifactCreated({
        type: "artifact:created",
        artifact: otherArtifact,
      });

      expect(useArtifactStore.getState().artifacts).toHaveLength(1);
      expect(useArtifactStore.getState().artifacts[0]!.id).toBe("existing");
    });

    it("should not add artifact when no current server", () => {
      useArtifactStore.setState({
        artifacts: [],
        currentServerId: null,
      });

      const artifact = makeArtifact({ serverId: "server-1" });
      useArtifactStore
        .getState()
        .handleArtifactCreated({ type: "artifact:created", artifact });

      expect(useArtifactStore.getState().artifacts).toHaveLength(0);
    });
  });

  // ---- handleArtifactUpdated ----

  describe("handleArtifactUpdated", () => {
    it("should replace matching artifact in list", () => {
      const original = makeArtifact({ id: "art-1", title: "Old Title" });
      useArtifactStore.setState({ artifacts: [original] });

      const updated = makeArtifact({ id: "art-1", title: "New Title" });
      useArtifactStore
        .getState()
        .handleArtifactUpdated({ type: "artifact:updated", artifact: updated });

      expect(useArtifactStore.getState().artifacts[0]!.title).toBe("New Title");
    });

    it("should update selectedArtifact if it matches", () => {
      const original = makeArtifact({ id: "art-1", title: "Old" });
      useArtifactStore.setState({
        artifacts: [original],
        selectedArtifact: original,
      });

      const updated = makeArtifact({ id: "art-1", title: "Updated" });
      useArtifactStore
        .getState()
        .handleArtifactUpdated({ type: "artifact:updated", artifact: updated });

      expect(useArtifactStore.getState().selectedArtifact!.title).toBe(
        "Updated",
      );
    });

    it("should not change selectedArtifact if it does not match", () => {
      const selected = makeArtifact({ id: "art-2", title: "Selected" });
      const other = makeArtifact({ id: "art-1", title: "Other" });
      useArtifactStore.setState({
        artifacts: [other, selected],
        selectedArtifact: selected,
      });

      const updated = makeArtifact({ id: "art-1", title: "Changed" });
      useArtifactStore
        .getState()
        .handleArtifactUpdated({ type: "artifact:updated", artifact: updated });

      expect(useArtifactStore.getState().selectedArtifact!.id).toBe("art-2");
      expect(useArtifactStore.getState().selectedArtifact!.title).toBe(
        "Selected",
      );
    });

    it("should not affect non-matching artifacts", () => {
      const keep = makeArtifact({ id: "art-2", title: "Keep Me" });
      const toUpdate = makeArtifact({ id: "art-1", title: "Old" });
      useArtifactStore.setState({ artifacts: [toUpdate, keep] });

      const updated = makeArtifact({ id: "art-1", title: "New" });
      useArtifactStore
        .getState()
        .handleArtifactUpdated({ type: "artifact:updated", artifact: updated });

      const state = useArtifactStore.getState();
      expect(state.artifacts[0]!.title).toBe("New");
      expect(state.artifacts[1]!.title).toBe("Keep Me");
    });
  });

  // ---- handleArtifactDeleted ----

  describe("handleArtifactDeleted", () => {
    it("should remove artifact from list", () => {
      const artifacts = [
        makeArtifact({ id: "art-1" }),
        makeArtifact({ id: "art-2" }),
      ];
      useArtifactStore.setState({ artifacts });

      useArtifactStore.getState().handleArtifactDeleted({
        type: "artifact:deleted",
        artifactId: "art-1",
        serverId: "server-1",
      });

      const state = useArtifactStore.getState();
      expect(state.artifacts).toHaveLength(1);
      expect(state.artifacts[0]!.id).toBe("art-2");
    });

    it("should clear selectedArtifact if it matches deleted id", () => {
      const artifact = makeArtifact({ id: "art-1" });
      useArtifactStore.setState({
        artifacts: [artifact],
        selectedArtifact: artifact,
      });

      useArtifactStore.getState().handleArtifactDeleted({
        type: "artifact:deleted",
        artifactId: "art-1",
        serverId: "server-1",
      });

      expect(useArtifactStore.getState().selectedArtifact).toBeNull();
    });

    it("should preserve selectedArtifact if it does not match", () => {
      const selected = makeArtifact({ id: "art-2" });
      useArtifactStore.setState({
        artifacts: [makeArtifact({ id: "art-1" }), selected],
        selectedArtifact: selected,
      });

      useArtifactStore.getState().handleArtifactDeleted({
        type: "artifact:deleted",
        artifactId: "art-1",
        serverId: "server-1",
      });

      expect(useArtifactStore.getState().selectedArtifact!.id).toBe("art-2");
    });
  });

  // ---- clearError ----

  describe("clearError", () => {
    it("should clear the error state", () => {
      useArtifactStore.setState({ error: "Something went wrong" });
      useArtifactStore.getState().clearError();
      expect(useArtifactStore.getState().error).toBeNull();
    });
  });
});
