/**
 * Server Store Tests
 * Tests for server store including invite preview and auto-channel selection
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";

// Mock BroadcastChannel before importing stores
vi.stubGlobal(
  "BroadcastChannel",
  vi.fn().mockImplementation(() => ({
    postMessage: vi.fn(),
    onmessage: null,
    close: vi.fn(),
  })),
);

// Mock fetch
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// Mock channels store
vi.mock("./channels", () => ({
  useChannelStore: {
    getState: vi.fn(() => ({
      selectChannel: vi.fn(),
      setCurrentChannel: vi.fn(),
    })),
  },
}));

import { useServerStore } from "./servers";
import { useChannelStore } from "./channels";

describe("server store", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store state
    useServerStore.setState({
      servers: [],
      currentServer: null,
      currentServerDetails: null,
      loading: false,
      error: null,
      inviteDetails: null,
      inviteLoading: false,
      inviteError: null,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("getInviteDetails", () => {
    it("should fetch and store invite details successfully", async () => {
      const inviteDetails = {
        server: {
          id: "server-1",
          name: "Test Server",
          iconUrl: "https://example.com/icon.png",
          description: "A test server",
          memberCount: 42,
        },
        invite: {
          code: "abc123",
          expiresAt: null,
        },
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(inviteDetails),
      });

      await useServerStore.getState().getInviteDetails("abc123");

      const state = useServerStore.getState();
      expect(state.inviteDetails).toEqual(inviteDetails);
      expect(state.inviteLoading).toBe(false);
      expect(state.inviteError).toBeNull();
    });

    it("should set loading state while fetching", async () => {
      mockFetch.mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  json: () => Promise.resolve({ server: {}, invite: {} }),
                }),
              100,
            ),
          ),
      );

      const promise = useServerStore.getState().getInviteDetails("abc123");

      // Should be loading immediately
      expect(useServerStore.getState().inviteLoading).toBe(true);

      await promise;

      // Should not be loading after completion
      expect(useServerStore.getState().inviteLoading).toBe(false);
    });

    it("should handle fetch errors gracefully", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: () => Promise.resolve({ message: "Invalid invite code" }),
      });

      await useServerStore.getState().getInviteDetails("invalid");

      const state = useServerStore.getState();
      expect(state.inviteDetails).toBeNull();
      expect(state.inviteLoading).toBe(false);
      expect(state.inviteError).toBe("Invalid invite code");
    });

    it("should handle network errors", async () => {
      mockFetch.mockRejectedValueOnce(new Error("Network error"));

      await useServerStore.getState().getInviteDetails("abc123");

      const state = useServerStore.getState();
      expect(state.inviteDetails).toBeNull();
      expect(state.inviteLoading).toBe(false);
      expect(state.inviteError).toBe("Network error");
    });

    it("should use correct API endpoint with credentials", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ server: {}, invite: {} }),
      });

      await useServerStore.getState().getInviteDetails("testcode");

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("/invites/testcode"),
        expect.objectContaining({ credentials: "include" }),
      );
    });
  });

  describe("clearInviteDetails", () => {
    it("should clear invite details and error", () => {
      // Set some invite state first
      useServerStore.setState({
        inviteDetails: {
          server: {
            id: "server-1",
            name: "Test",
            iconUrl: null,
            description: null,
            memberCount: 1,
          },
          invite: { code: "abc", expiresAt: null },
        },
        inviteError: "Some error",
        inviteLoading: true,
      });

      useServerStore.getState().clearInviteDetails();

      const state = useServerStore.getState();
      expect(state.inviteDetails).toBeNull();
      expect(state.inviteError).toBeNull();
      expect(state.inviteLoading).toBe(false);
    });
  });

  describe("selectServer", () => {
    it("should auto-select first text channel when selecting server", async () => {
      const setCurrentChannelMock = vi.fn();
      vi.mocked(useChannelStore.getState).mockReturnValue({
        setCurrentChannel: setCurrentChannelMock,
      } as any);

      const serverData = {
        server: { id: "server-1", name: "Test Server" },
        member: { userId: "user-1", roleIds: [] },
        channels: [
          { id: "voice-1", name: "Voice", type: "voice" },
          { id: "text-1", name: "general", type: "text" },
          { id: "text-2", name: "random", type: "text" },
        ],
        roles: [],
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(serverData),
      });

      await useServerStore.getState().selectServer("server-1");

      // Should set first text channel directly (with full object, not just ID)
      // This avoids race condition where selectChannel would look up ID in old server's channels
      expect(setCurrentChannelMock).toHaveBeenCalledWith({
        id: "text-1",
        name: "general",
        type: "text",
      });
    });

    it("should not select channel if no text channels exist", async () => {
      const setCurrentChannelMock = vi.fn();
      vi.mocked(useChannelStore.getState).mockReturnValue({
        setCurrentChannel: setCurrentChannelMock,
      } as any);

      const serverData = {
        server: { id: "server-1", name: "Test Server" },
        member: { userId: "user-1", roleIds: [] },
        channels: [{ id: "voice-1", name: "Voice", type: "voice" }],
        roles: [],
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(serverData),
      });

      await useServerStore.getState().selectServer("server-1");

      // Should not call setCurrentChannel if no text channels
      expect(setCurrentChannelMock).not.toHaveBeenCalled();
    });

    it("should store server details correctly", async () => {
      const setCurrentChannelMock = vi.fn();
      vi.mocked(useChannelStore.getState).mockReturnValue({
        setCurrentChannel: setCurrentChannelMock,
      } as any);

      const serverData = {
        server: {
          id: "server-1",
          name: "Test Server",
          iconUrl: "https://example.com/icon.png",
          description: "Test description",
        },
        member: { userId: "user-1", roleIds: ["role-1"], nickname: "Nick" },
        channels: [{ id: "text-1", name: "general", type: "text" }],
        roles: [{ id: "role-1", name: "Member" }],
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(serverData),
      });

      await useServerStore.getState().selectServer("server-1");

      const state = useServerStore.getState();
      expect(state.currentServer).toEqual(serverData.server);
      expect(state.currentServerDetails?.member).toEqual(serverData.member);
      expect(state.currentServerDetails?.channels).toEqual(serverData.channels);
      expect(state.currentServerDetails?.roles).toEqual(serverData.roles);
      expect(state.loading).toBe(false);
    });
  });

  describe("joinViaInvite", () => {
    it("should add server to list after joining", async () => {
      const newServer = {
        id: "server-new",
        name: "New Server",
        iconUrl: null,
        description: null,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            server: newServer,
            member: { userId: "user-1", roleIds: [] },
          }),
      });

      const result = await useServerStore.getState().joinViaInvite("invite123");

      expect(result).toEqual(newServer);
      expect(useServerStore.getState().servers).toContainEqual(newServer);
    });

    it("should throw error when join fails", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: () => Promise.resolve({ message: "Already a member" }),
      });

      await expect(
        useServerStore.getState().joinViaInvite("invite123"),
      ).rejects.toThrow("Already a member");

      expect(useServerStore.getState().error).toBe("Already a member");
    });
  });

  describe("reset", () => {
    it("should reset all state including invite details", () => {
      // Set some state first
      useServerStore.setState({
        servers: [{ id: "server-1" }] as any,
        currentServer: { id: "server-1" } as any,
        currentServerDetails: { member: {} } as any,
        loading: true,
        error: "Some error",
        inviteDetails: { server: {}, invite: {} } as any,
        inviteLoading: true,
        inviteError: "Invite error",
      });

      useServerStore.getState().reset();

      const state = useServerStore.getState();
      expect(state.servers).toEqual([]);
      expect(state.currentServer).toBeNull();
      expect(state.currentServerDetails).toBeNull();
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
      expect(state.inviteDetails).toBeNull();
      expect(state.inviteLoading).toBe(false);
      expect(state.inviteError).toBeNull();
    });
  });
});
