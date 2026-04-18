/**
 * Agent Store Tests
 * Tests for agent profile management, server settings, and WS handler
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useAgentStore } from "./agents";
import { usePresenceStore } from "./presence";
import type { AgentProfile, AgentServerSettings } from "@commune/types";

// Mock RPC client
const mockServerAgentsGet = vi.fn();
const mockServerAgentsPost = vi.fn();
const mockServerAgentByUserIdPatch = vi.fn();
const mockServerAgentByUserIdDelete = vi.fn();
const mockServerAgentAvatarDelete = vi.fn();
const mockServerSettingsAgentsGet = vi.fn();
const mockServerSettingsAgentsPatch = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        servers: {
          [":serverId"]: {
            agents: {
              $get: (args: unknown) => mockServerAgentsGet(args),
              $post: (args: unknown) => mockServerAgentsPost(args),
              [":userId"]: {
                $patch: (args: unknown) => mockServerAgentByUserIdPatch(args),
                $delete: (args: unknown) => mockServerAgentByUserIdDelete(args),
                avatar: {
                  $delete: (args: unknown) => mockServerAgentAvatarDelete(args),
                },
              },
            },
            settings: {
              agents: {
                $get: (args: unknown) => mockServerSettingsAgentsGet(args),
                $patch: (args: unknown) => mockServerSettingsAgentsPatch(args),
              },
            },
          },
        },
      },
    },
  },
}));

vi.mock("../lib/api", () => ({
  getCsrfToken: () => "test-csrf",
  CSRF_HEADER_NAME: "X-CSRF-Token",
}));

// Mock websocket store (not exercised in unit tests)
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    }),
  },
}));

// ---------- Helpers ----------

function makeAgent(overrides: Partial<AgentProfile> = {}): AgentProfile {
  return {
    id: "agent-1",
    username: "test-agent",
    displayName: "Test Agent",
    actorType: "agent",
    ownerId: "owner-1",
    ownerUsername: "owner-user",
    ownerDisplayName: "Owner User",
    agentMeta: { description: "A test agent", capabilities: ["chat"] },
    avatarUrl: null,
    createdAt: "2025-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeSettings(
  overrides: Partial<AgentServerSettings> = {},
): AgentServerSettings {
  return {
    agentsEnabled: true,
    maxAgentsPerUser: 3,
    ...overrides,
  };
}

function mockOkResponse(body: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(body),
  };
}

function mockErrorResponse(message: string) {
  return {
    ok: false,
    json: () => Promise.resolve({ message }),
  };
}

// ---------- Suite ----------

describe("agent store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    useAgentStore.setState({
      agentsByServer: new Map(),
      settingsByServer: new Map(),
      selectedAgentId: null,
      loading: false,
      error: null,
    });

    // Reset presence store
    usePresenceStore.setState({
      userPresence: new Map(),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ---- fetchAgents ----

  describe("fetchAgents", () => {
    it("should fetch agents for a server and store them", async () => {
      const agents = [makeAgent({ id: "a1" }), makeAgent({ id: "a2" })];
      mockServerAgentsGet.mockResolvedValueOnce(mockOkResponse(agents));

      await useAgentStore.getState().fetchAgents("server-1");

      expect(mockServerAgentsGet).toHaveBeenCalledWith(
        expect.objectContaining({ param: { serverId: "server-1" } }),
      );

      const state = useAgentStore.getState();
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
      expect(state.agentsByServer.get("server-1")).toEqual(agents);
    });

    it("should set loading true during request", async () => {
      let capturedLoading = false;
      mockServerAgentsGet.mockImplementation(() => {
        capturedLoading = useAgentStore.getState().loading;
        return Promise.resolve(mockOkResponse([]));
      });

      await useAgentStore.getState().fetchAgents("server-1");
      expect(capturedLoading).toBe(true);
    });

    it("should set error on non-ok response", async () => {
      mockServerAgentsGet.mockResolvedValueOnce(mockErrorResponse("Forbidden"));

      await useAgentStore.getState().fetchAgents("server-1");

      const state = useAgentStore.getState();
      expect(state.error).toBe("Forbidden");
      expect(state.loading).toBe(false);
    });

    it("should not overwrite agents from other servers", async () => {
      const existing = [makeAgent({ id: "existing" })];
      const map = new Map<string, AgentProfile[]>();
      map.set("server-other", existing);
      useAgentStore.setState({ agentsByServer: map });

      const newAgents = [makeAgent({ id: "new-1" })];
      mockServerAgentsGet.mockResolvedValueOnce(mockOkResponse(newAgents));

      await useAgentStore.getState().fetchAgents("server-1");

      const state = useAgentStore.getState();
      expect(state.agentsByServer.get("server-other")).toEqual(existing);
      expect(state.agentsByServer.get("server-1")).toEqual(newAgents);
    });
  });

  // ---- createAgent ----

  describe("createAgent", () => {
    it("should create an agent and append it to server list", async () => {
      const existing = [makeAgent({ id: "existing" })];
      const map = new Map<string, AgentProfile[]>();
      map.set("server-1", existing);
      useAgentStore.setState({ agentsByServer: map });

      const created = makeAgent({ id: "new-agent", username: "new-agent" });
      const tokenResponse = {
        token: "tok_abc123",
        id: "token-1",
        name: "new-agent-token",
        prefix: "tok_abc",
        scopes: ["messages:send"],
        createdAt: "2025-01-01T00:00:00Z",
        expiresAt: null,
      };
      mockServerAgentsPost.mockResolvedValueOnce(
        mockOkResponse({ agent: created, token: tokenResponse }),
      );

      const result = await useAgentStore
        .getState()
        .createAgent("server-1", { username: "new-agent", ownerId: "owner-1" });

      expect(result.agent).toEqual(created);
      expect(result.token).toEqual(tokenResponse);
      expect(mockServerAgentsPost).toHaveBeenCalledWith(
        expect.objectContaining({
          param: { serverId: "server-1" },
          json: expect.objectContaining({
            username: "new-agent",
            ownerId: "owner-1",
          }),
        }),
      );

      const agents = useAgentStore.getState().agentsByServer.get("server-1");
      expect(agents).toHaveLength(2);
      expect(agents![1]!.id).toBe("new-agent");
    });

    it("should create agent when no existing list for server", async () => {
      const created = makeAgent({ id: "first-agent" });
      const tokenResponse = {
        token: "tok_xyz789",
        id: "token-2",
        name: "first-agent-token",
        prefix: "tok_xyz",
        scopes: ["messages:send"],
        createdAt: "2025-01-01T00:00:00Z",
        expiresAt: null,
      };
      mockServerAgentsPost.mockResolvedValueOnce(
        mockOkResponse({ agent: created, token: tokenResponse }),
      );

      await useAgentStore
        .getState()
        .createAgent("server-1", { username: "agent", ownerId: "owner-1" });

      const agents = useAgentStore.getState().agentsByServer.get("server-1");
      expect(agents).toEqual([created]);
    });

    it("should set error and throw on failure", async () => {
      mockServerAgentsPost.mockResolvedValueOnce(
        mockErrorResponse("Username taken"),
      );

      await expect(
        useAgentStore
          .getState()
          .createAgent("server-1", { username: "taken", ownerId: "owner-1" }),
      ).rejects.toThrow("Username taken");

      const state = useAgentStore.getState();
      expect(state.error).toBe("Username taken");
      expect(state.loading).toBe(false);
    });
  });

  // ---- updateAgent ----

  describe("updateAgent", () => {
    it("should update agent across all server maps", async () => {
      const agent = makeAgent({ id: "a1", displayName: "Old Name" });
      const map = new Map<string, AgentProfile[]>();
      map.set("server-1", [agent]);
      map.set("server-2", [{ ...agent }, makeAgent({ id: "a2" })]);
      useAgentStore.setState({ agentsByServer: map });

      const updated = makeAgent({ id: "a1", displayName: "New Name" });
      mockServerAgentByUserIdPatch.mockResolvedValueOnce(
        mockOkResponse(updated),
      );

      await useAgentStore
        .getState()
        .updateAgent("server-1", "a1", { displayName: "New Name" });

      expect(mockServerAgentByUserIdPatch).toHaveBeenCalledWith(
        expect.objectContaining({
          param: { serverId: "server-1", userId: "a1" },
          json: expect.objectContaining({ displayName: "New Name" }),
        }),
      );

      const state = useAgentStore.getState();
      expect(state.agentsByServer.get("server-1")![0]!.displayName).toBe(
        "New Name",
      );
      expect(state.agentsByServer.get("server-2")![0]!.displayName).toBe(
        "New Name",
      );
      // Other agent in server-2 should be untouched
      expect(state.agentsByServer.get("server-2")![1]!.id).toBe("a2");
    });

    it("should set error and throw on failure", async () => {
      mockServerAgentByUserIdPatch.mockResolvedValueOnce(
        mockErrorResponse("Not found"),
      );

      await expect(
        useAgentStore
          .getState()
          .updateAgent("server-1", "a1", { displayName: "X" }),
      ).rejects.toThrow("Not found");

      expect(useAgentStore.getState().error).toBe("Not found");
    });
  });

  // ---- deleteAgent ----

  describe("deleteAgent", () => {
    it("should remove agent from all server maps", async () => {
      const agent = makeAgent({ id: "a1" });
      const map = new Map<string, AgentProfile[]>();
      map.set("server-1", [agent, makeAgent({ id: "a2" })]);
      map.set("server-2", [{ ...agent }]);
      useAgentStore.setState({ agentsByServer: map });

      mockServerAgentByUserIdDelete.mockResolvedValueOnce(mockOkResponse({}));

      await useAgentStore.getState().deleteAgent("server-1", "a1");

      expect(mockServerAgentByUserIdDelete).toHaveBeenCalledWith(
        expect.objectContaining({
          param: { serverId: "server-1", userId: "a1" },
        }),
      );

      const state = useAgentStore.getState();
      expect(state.agentsByServer.get("server-1")).toHaveLength(1);
      expect(state.agentsByServer.get("server-1")![0]!.id).toBe("a2");
      expect(state.agentsByServer.get("server-2")).toHaveLength(0);
    });

    it("should clear selectedAgentId if it matches deleted agent", async () => {
      useAgentStore.setState({ selectedAgentId: "a1" });
      mockServerAgentByUserIdDelete.mockResolvedValueOnce(mockOkResponse({}));

      await useAgentStore.getState().deleteAgent("server-1", "a1");

      expect(useAgentStore.getState().selectedAgentId).toBeNull();
    });

    it("should preserve selectedAgentId if it does not match", async () => {
      useAgentStore.setState({ selectedAgentId: "a2" });
      mockServerAgentByUserIdDelete.mockResolvedValueOnce(mockOkResponse({}));

      await useAgentStore.getState().deleteAgent("server-1", "a1");

      expect(useAgentStore.getState().selectedAgentId).toBe("a2");
    });

    it("should set error and throw on failure", async () => {
      mockServerAgentByUserIdDelete.mockResolvedValueOnce(
        mockErrorResponse("Cannot delete"),
      );

      await expect(
        useAgentStore.getState().deleteAgent("server-1", "a1"),
      ).rejects.toThrow("Cannot delete");

      expect(useAgentStore.getState().error).toBe("Cannot delete");
      expect(useAgentStore.getState().loading).toBe(false);
    });
  });

  // ---- fetchAgentSettings ----

  describe("fetchAgentSettings", () => {
    it("should fetch settings and store by server", async () => {
      const settings = makeSettings();
      mockServerSettingsAgentsGet.mockResolvedValueOnce(
        mockOkResponse(settings),
      );

      await useAgentStore.getState().fetchAgentSettings("server-1");

      expect(mockServerSettingsAgentsGet).toHaveBeenCalledWith(
        expect.objectContaining({ param: { serverId: "server-1" } }),
      );

      expect(useAgentStore.getState().settingsByServer.get("server-1")).toEqual(
        settings,
      );
    });

    it("should silently fail on non-ok response", async () => {
      mockServerSettingsAgentsGet.mockResolvedValueOnce({ ok: false });

      await useAgentStore.getState().fetchAgentSettings("server-1");

      expect(
        useAgentStore.getState().settingsByServer.get("server-1"),
      ).toBeUndefined();
      expect(useAgentStore.getState().error).toBeNull();
    });

    it("should silently fail on network error", async () => {
      mockServerSettingsAgentsGet.mockRejectedValueOnce(
        new Error("Network error"),
      );

      await useAgentStore.getState().fetchAgentSettings("server-1");

      expect(useAgentStore.getState().error).toBeNull();
    });
  });

  // ---- updateAgentSettings ----

  describe("updateAgentSettings", () => {
    it("should update settings for a server", async () => {
      const updated = makeSettings({ maxAgentsPerUser: 5 });
      mockServerSettingsAgentsPatch.mockResolvedValueOnce(
        mockOkResponse(updated),
      );

      await useAgentStore
        .getState()
        .updateAgentSettings("server-1", { maxAgentsPerUser: 5 });

      expect(mockServerSettingsAgentsPatch).toHaveBeenCalledWith(
        expect.objectContaining({
          param: { serverId: "server-1" },
          json: expect.objectContaining({ maxAgentsPerUser: 5 }),
        }),
      );

      expect(useAgentStore.getState().settingsByServer.get("server-1")).toEqual(
        updated,
      );
      expect(useAgentStore.getState().loading).toBe(false);
    });

    it("should set error and throw on failure", async () => {
      mockServerSettingsAgentsPatch.mockResolvedValueOnce(
        mockErrorResponse("Permission denied"),
      );

      await expect(
        useAgentStore
          .getState()
          .updateAgentSettings("server-1", { maxAgentsPerUser: 10 }),
      ).rejects.toThrow("Permission denied");

      expect(useAgentStore.getState().error).toBe("Permission denied");
      expect(useAgentStore.getState().loading).toBe(false);
    });
  });

  // ---- selectAgent ----

  describe("selectAgent", () => {
    it("should set selectedAgentId", () => {
      useAgentStore.getState().selectAgent("agent-42");
      expect(useAgentStore.getState().selectedAgentId).toBe("agent-42");
    });

    it("should clear selectedAgentId with null", () => {
      useAgentStore.setState({ selectedAgentId: "agent-42" });
      useAgentStore.getState().selectAgent(null);
      expect(useAgentStore.getState().selectedAgentId).toBeNull();
    });
  });

  // ---- getAgents ----

  describe("getAgents", () => {
    it("should return agents for a server", () => {
      const agents = [makeAgent({ id: "a1" })];
      const map = new Map<string, AgentProfile[]>();
      map.set("server-1", agents);
      useAgentStore.setState({ agentsByServer: map });

      expect(useAgentStore.getState().getAgents("server-1")).toEqual(agents);
    });

    it("should return empty array for unknown server", () => {
      expect(useAgentStore.getState().getAgents("unknown")).toEqual([]);
    });
  });

  // ---- getSettings ----

  describe("getSettings", () => {
    it("should return settings for a server", () => {
      const settings = makeSettings();
      const map = new Map<string, AgentServerSettings>();
      map.set("server-1", settings);
      useAgentStore.setState({ settingsByServer: map });

      expect(useAgentStore.getState().getSettings("server-1")).toEqual(
        settings,
      );
    });

    it("should return null for unknown server", () => {
      expect(useAgentStore.getState().getSettings("unknown")).toBeNull();
    });
  });

  // ---- handleAgentStatus ----

  describe("handleAgentStatus", () => {
    it("should update presence store with agent fields", () => {
      useAgentStore.getState().handleAgentStatus({
        type: "agent:status",
        userId: "agent-1",
        status: "online",
        activity: "processing",
        activityDetail: "Generating response",
        channelId: "ch-1",
      });

      const presence = usePresenceStore.getState().userPresence.get("agent-1");
      expect(presence).toBeDefined();
      expect(presence!.status).toBe("online");
      expect(presence!.agentActivity).toBe("processing");
      expect(presence!.agentActivityDetail).toBe("Generating response");
      expect(presence!.agentChannelId).toBe("ch-1");
      expect(presence!.lastSeen).toBeGreaterThan(0);
    });

    it("should preserve existing customStatus", () => {
      const existingPresence = new Map();
      existingPresence.set("agent-1", {
        status: "online" as const,
        lastSeen: 1000,
        customStatus: "Working hard",
      });
      usePresenceStore.setState({ userPresence: existingPresence });

      useAgentStore.getState().handleAgentStatus({
        type: "agent:status",
        userId: "agent-1",
        status: "online",
        activity: "idle",
      });

      const presence = usePresenceStore.getState().userPresence.get("agent-1");
      expect(presence!.customStatus).toBe("Working hard");
    });
  });

  // ---- clearError ----

  describe("clearError", () => {
    it("should clear the error state", () => {
      useAgentStore.setState({ error: "Something went wrong" });
      useAgentStore.getState().clearError();
      expect(useAgentStore.getState().error).toBeNull();
    });
  });

  // ---- uploadAgentAvatar ----

  describe("uploadAgentAvatar", () => {
    it("updates the agent in the store when upload succeeds", async () => {
      const existing = makeAgent({ id: "a1", avatarUrl: null });
      const map = new Map<string, AgentProfile[]>();
      map.set("server-1", [existing]);
      useAgentStore.setState({ agentsByServer: map });

      const updated: AgentProfile = {
        ...existing,
        avatarUrl: "/api/v1/avatars/a1",
      };

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ data: { agent: updated } }),
      });
      vi.stubGlobal("fetch", fetchMock);

      const file = new File(["x"], "logo.png", { type: "image/png" });
      await useAgentStore.getState().uploadAgentAvatar("server-1", "a1", file);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("/api/v1/servers/server-1/agents/a1/avatar");
      expect((init.headers as Record<string, string>)["X-CSRF-Token"]).toBe(
        "test-csrf",
      );
      expect(init.method).toBe("POST");
      expect(init.body).toBeInstanceOf(FormData);

      const stored = useAgentStore
        .getState()
        .agentsByServer.get("server-1")
        ?.find((a) => a.id === "a1");
      expect(stored?.avatarUrl).toBe("/api/v1/avatars/a1");

      vi.unstubAllGlobals();
    });

    it("maps FILE_TOO_LARGE to a friendly message", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        json: () => Promise.resolve({ code: "FILE_TOO_LARGE", message: "" }),
      });
      vi.stubGlobal("fetch", fetchMock);

      const file = new File(["x"], "big.png", { type: "image/png" });
      await expect(
        useAgentStore.getState().uploadAgentAvatar("server-1", "a1", file),
      ).rejects.toThrow("Avatar must be under 15MB");

      vi.unstubAllGlobals();
    });
  });

  // ---- removeAgentAvatar ----

  describe("removeAgentAvatar", () => {
    it("updates the store with the cleared agent on success", async () => {
      const existing = makeAgent({ id: "a1", avatarUrl: "/api/v1/avatars/a1" });
      const map = new Map<string, AgentProfile[]>();
      map.set("server-1", [existing]);
      useAgentStore.setState({ agentsByServer: map });

      const cleared: AgentProfile = { ...existing, avatarUrl: null };
      mockServerAgentAvatarDelete.mockResolvedValueOnce(
        mockOkResponse({ data: { agent: cleared } }),
      );

      await useAgentStore.getState().removeAgentAvatar("server-1", "a1");

      expect(mockServerAgentAvatarDelete).toHaveBeenCalledWith(
        expect.objectContaining({
          param: { serverId: "server-1", userId: "a1" },
        }),
      );

      const stored = useAgentStore
        .getState()
        .agentsByServer.get("server-1")
        ?.find((a) => a.id === "a1");
      expect(stored?.avatarUrl).toBeNull();
    });
  });
});
