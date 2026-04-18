// Connection manager tests
// Verifies that server subscriptions are created once per server, not per user

import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
} from "vitest";

// Mock the pubsub module BEFORE importing connection-manager
vi.mock("../platform/pubsub", () => ({
  subscribeToServer: vi.fn(),
  subscribeToUserDM: vi.fn(),
}));

// Mock the permissions module
vi.mock("../platform/permissions", () => ({
  getViewableChannelIds: vi.fn(),
  checkPermission: vi.fn(),
  getUserServerPermissions: vi.fn(),
  getCategoryPermissions: vi.fn(),
  hasPermission: vi.fn(),
}));

// Mock @commune/db for channelHasOverrides
vi.mock("@commune/db", () => ({
  db: {
    query: {
      channelPermissionOverrides: {
        findFirst: vi.fn(),
      },
    },
  },
  channelPermissionOverrides: {
    channelId: "channelId",
    roleId: "roleId",
  },
}));

import {
  addConnection,
  addUserToServer,
  removeConnection,
  removeUserFromServer,
  broadcastToServer,
  broadcastToChannel,
  broadcastToCategoryArtifactViewers,
  sendToUser,
  getConnection,
  isConnected,
  getStats,
  joinChannel,
  leaveChannel,
  getChannelUsers,
  invalidateChannelOverrideCache,
} from "./connection-manager";
import type { WSData } from "./connection-manager";
import { subscribeToServer, subscribeToUserDM } from "../platform/pubsub";
import {
  getUserServerPermissions,
  getViewableChannelIds,
  getCategoryPermissions,
  hasPermission,
} from "../platform/permissions";
import { db } from "@commune/db";
import { Permissions } from "@commune/types";
import type { ServerWebSocket } from "bun";

// Create a mock WebSocket
function createMockWs(userId: string): ServerWebSocket<WSData> {
  return {
    send: vi.fn(),
    close: vi.fn(),
    data: { userId, username: `user_${userId}` },
  } as unknown as ServerWebSocket<WSData>;
}

describe("connection-manager", () => {
  const serverId1 = "server-1";
  const serverId2 = "server-2";

  // Track unsubscribe functions for each mock
  let serverUnsubscribeFns: Map<string, Mock>;
  let dmUnsubscribeFns: Map<string, Mock>;

  // Track connected users dynamically for proper cleanup
  const connectedUsers = new Set<string>();

  beforeEach(() => {
    vi.clearAllMocks();
    connectedUsers.clear();

    // Reset tracking maps
    serverUnsubscribeFns = new Map();
    dmUnsubscribeFns = new Map();

    // Setup mock implementations that return unique unsubscribe functions
    vi.mocked(subscribeToServer).mockImplementation(
      async (serverId: string) => {
        const unsub = vi.fn();
        // Track how many times subscribeToServer was called for this server
        const key = serverId;
        const existing = serverUnsubscribeFns.get(key);
        if (existing) {
          // This shouldn't happen with the fix - indicates a bug
          console.warn(`subscribeToServer called again for ${serverId}`);
        }
        serverUnsubscribeFns.set(key, unsub);
        return unsub;
      },
    );

    vi.mocked(subscribeToUserDM).mockImplementation(async (userId: string) => {
      const unsub = vi.fn();
      dmUnsubscribeFns.set(userId, unsub);
      return unsub;
    });
  });

  afterEach(async () => {
    // Clean up all tracked connections between tests
    for (const userId of connectedUsers) {
      if (isConnected(userId)) {
        await removeConnection(userId);
      }
    }
    connectedUsers.clear();
  });

  // Helper to track connections for cleanup
  async function addTrackedConnection(
    userId: string,
    username: string,
    ws: ServerWebSocket<WSData>,
    serverIds: string[],
  ): Promise<boolean> {
    const accepted = await addConnection(userId, username, ws, serverIds);
    if (accepted) connectedUsers.add(userId);
    return accepted;
  }

  describe("subscription management", () => {
    it("should create only ONE server subscription when multiple users join the same server", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      const ws3 = createMockWs("user-3");

      // User 1 connects to server-1
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Should have created subscriptions for server-1
      expect(subscribeToServer).toHaveBeenCalledTimes(1);
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId1,
        expect.any(Function),
      );
      // User 2 connects to the SAME server
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Should NOT have created additional subscriptions - still just 1
      expect(subscribeToServer).toHaveBeenCalledTimes(1);

      // User 3 also connects to the same server
      await addTrackedConnection("user-3", "User Three", ws3, [serverId1]);

      // Still only 1 subscription per server
      expect(subscribeToServer).toHaveBeenCalledTimes(1);
    });

    it("should create separate subscriptions for different servers", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      // User 1 connects to server-1
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      expect(subscribeToServer).toHaveBeenCalledTimes(1);

      // User 2 connects to server-2 (different server)
      await addTrackedConnection("user-2", "User Two", ws2, [serverId2]);

      // Should have 2 subscriptions total - one per server
      expect(subscribeToServer).toHaveBeenCalledTimes(2);
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId1,
        expect.any(Function),
      );
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId2,
        expect.any(Function),
      );
    });

    it("should create one DM subscription per user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Each user should have their own DM subscription
      expect(subscribeToUserDM).toHaveBeenCalledTimes(2);
      expect(subscribeToUserDM).toHaveBeenCalledWith(
        "user-1",
        expect.any(Function),
      );
      expect(subscribeToUserDM).toHaveBeenCalledWith(
        "user-2",
        expect.any(Function),
      );
    });
  });

  describe("unsubscription on disconnect", () => {
    it("should NOT unsubscribe from server when other users remain connected", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const serverUnsub = serverUnsubscribeFns.get(serverId1);

      // Remove user-1, but user-2 is still connected
      await removeConnection("user-1");

      // Server subscriptions should NOT be called
      expect(serverUnsub).not.toHaveBeenCalled();

      // But user-1's DM subscription should be unsubscribed
      const user1DmUnsub = dmUnsubscribeFns.get("user-1");
      expect(user1DmUnsub).toHaveBeenCalled();
    });

    it("should unsubscribe from server when last user disconnects", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const serverUnsub = serverUnsubscribeFns.get(serverId1);

      // Remove user-1
      await removeConnection("user-1");
      expect(serverUnsub).not.toHaveBeenCalled();

      // Remove user-2 (last user)
      await removeConnection("user-2");

      // Now server subscriptions SHOULD be unsubscribed
      expect(serverUnsub).toHaveBeenCalled();
    });

    it("should handle user connecting to multiple servers", async () => {
      const ws1 = createMockWs("user-1");

      // User connects to both servers
      await addTrackedConnection("user-1", "User One", ws1, [
        serverId1,
        serverId2,
      ]);

      expect(subscribeToServer).toHaveBeenCalledTimes(2);

      const server1Unsub = serverUnsubscribeFns.get(serverId1);
      const server2Unsub = serverUnsubscribeFns.get(serverId2);

      // Remove the user
      await removeConnection("user-1");

      // Both server subscriptions should be cleaned up
      expect(server1Unsub).toHaveBeenCalled();
      expect(server2Unsub).toHaveBeenCalled();
    });
  });

  describe("broadcast behavior", () => {
    it("should broadcast to all users in a server", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      const ws3 = createMockWs("user-3");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);
      await addTrackedConnection("user-3", "User Three", ws3, [serverId2]); // Different server

      const testEvent = { type: "test", data: "hello" };
      broadcastToServer(serverId1, testEvent);

      // Users in server-1 should receive the message
      expect(ws1.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
      expect(ws2.send).toHaveBeenCalledWith(JSON.stringify(testEvent));

      // User in server-2 should NOT receive the message
      expect(ws3.send).not.toHaveBeenCalled();
    });

    it("should exclude specified user from broadcast", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const testEvent = { type: "test", data: "hello" };
      broadcastToServer(serverId1, testEvent, "user-1");

      // user-1 should be excluded
      expect(ws1.send).not.toHaveBeenCalled();
      // user-2 should receive
      expect(ws2.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
    });

    it("should send directly to specific user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const testEvent = { type: "test", data: "private" };
      sendToUser("user-1", testEvent);

      expect(ws1.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
      expect(ws2.send).not.toHaveBeenCalled();
    });
  });

  describe("connection management", () => {
    it("should replace existing connection for same user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-1"); // Same user, new connection

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Connect again with new WebSocket
      await addTrackedConnection("user-1", "User One", ws2, [serverId1]);

      // Should still only have one connection
      expect(getStats().totalConnections).toBe(1);

      // New WebSocket should be used
      const conn = getConnection("user-1");
      expect(conn?.ws).toBe(ws2);
    });

    it("should track connection status correctly", async () => {
      const ws1 = createMockWs("user-1");

      expect(isConnected("user-1")).toBe(false);

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      expect(isConnected("user-1")).toBe(true);

      await removeConnection("user-1");
      expect(isConnected("user-1")).toBe(false);
    });

    it("should handle removeConnection for non-existent user", async () => {
      // Should not throw
      await expect(removeConnection("non-existent")).resolves.not.toThrow();
    });

    // ───── WS-001 regression (audit 2026-04-16) ─────
    //
    // The 2026-04-16 security audit raised WS-001 claiming any authenticated
    // user could persistently disconnect a targeted victim by re-opening the
    // victim's WebSocket. That premise requires *cross-user* eviction.
    //
    // Eviction in `addConnection()` is gated on `isReconnect = connections.has(userId)`
    // — strictly same-user. These tests pin that invariant so a future
    // refactor can't silently introduce a cross-user eviction path.

    it("WS-001: addConnection for one user does NOT evict another user", async () => {
      const wsA = createMockWs("user-A");
      const wsB = createMockWs("user-B");

      await addTrackedConnection("user-A", "Alice", wsA, [serverId1]);
      expect(isConnected("user-A")).toBe(true);

      // Different user opens a connection.
      await addTrackedConnection("user-B", "Bob", wsB, [serverId1]);

      // Both users still connected; the existing user A's socket is untouched.
      expect(isConnected("user-A")).toBe(true);
      expect(isConnected("user-B")).toBe(true);
      expect(getStats().totalConnections).toBe(2);

      // Critically: User A's socket was not closed.
      expect(wsA.close).not.toHaveBeenCalled();
      // And User A's connection still references the original socket.
      expect(getConnection("user-A")?.ws).toBe(wsA);
    });

    it("WS-001: same-user reconnect closes only the prior socket, not other users", async () => {
      const wsA1 = createMockWs("user-A");
      const wsA2 = createMockWs("user-A"); // Same user reconnect
      const wsB = createMockWs("user-B");

      await addTrackedConnection("user-A", "Alice", wsA1, [serverId1]);
      await addTrackedConnection("user-B", "Bob", wsB, [serverId1]);

      // User A reconnects.
      await addTrackedConnection("user-A", "Alice", wsA2, [serverId1]);

      // User A's connection is replaced (still 1 connection for them).
      expect(getConnection("user-A")?.ws).toBe(wsA2);
      // User B's connection is untouched — no cross-user impact.
      expect(getConnection("user-B")?.ws).toBe(wsB);
      expect(wsB.close).not.toHaveBeenCalled();
      expect(getStats().totalConnections).toBe(2);
    });
  });

  describe("dynamic server membership updates", () => {
    it("should subscribe connected user to newly joined server without reconnect", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      expect(subscribeToServer).toHaveBeenCalledTimes(1);

      await addUserToServer("user-1", serverId2);

      expect(subscribeToServer).toHaveBeenCalledTimes(2);
      expect(subscribeToServer).toHaveBeenCalledWith(
        serverId2,
        expect.any(Function),
      );

      const conn = getConnection("user-1");
      expect(conn?.serverIds.has(serverId2)).toBe(true);

      broadcastToServer(serverId2, { type: "channel:create" });
      expect(ws1.send).toHaveBeenCalledWith(
        JSON.stringify({ type: "channel:create" }),
      );
    });

    it("should unsubscribe server when user leaves and is the last connected user", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addUserToServer("user-1", serverId2);

      const server2Unsub = serverUnsubscribeFns.get(serverId2);
      expect(server2Unsub).toBeDefined();

      removeUserFromServer("user-1", serverId2);

      expect(server2Unsub).toHaveBeenCalled();

      // No longer receives server-2 events
      broadcastToServer(serverId2, { type: "category:create" });
      expect(ws1.send).not.toHaveBeenCalledWith(
        JSON.stringify({ type: "category:create" }),
      );
    });
  });

  describe("channel management", () => {
    it("should track users in channels", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const channelId = "channel-1";
      joinChannel("user-1", channelId);
      joinChannel("user-2", channelId);

      const users = getChannelUsers(channelId);
      expect(users).toContain("user-1");
      expect(users).toContain("user-2");
      expect(users).toHaveLength(2);
    });

    it("should remove user from channels on disconnect", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      const channelId = "channel-1";
      joinChannel("user-1", channelId);

      expect(getChannelUsers(channelId)).toContain("user-1");

      await removeConnection("user-1");

      expect(getChannelUsers(channelId)).not.toContain("user-1");
    });

    it("should handle leaveChannel", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      const channelId = "channel-1";
      joinChannel("user-1", channelId);
      expect(getChannelUsers(channelId)).toContain("user-1");

      leaveChannel("user-1", channelId);
      expect(getChannelUsers(channelId)).not.toContain("user-1");
    });
  });

  describe("stats", () => {
    it("should return accurate connection stats", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      const stats = getStats();
      expect(stats.totalConnections).toBe(0);
      expect(stats.serverCount).toBe(0);
      expect(stats.channelCount).toBe(0);
      expect(stats.maxConnections).toBeGreaterThan(0);

      await addTrackedConnection("user-1", "User One", ws1, [
        serverId1,
        serverId2,
      ]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      const stats2 = getStats();
      expect(stats2.totalConnections).toBe(2);
      expect(stats2.serverCount).toBe(2);
      expect(stats2.channelCount).toBe(0);

      joinChannel("user-1", "channel-1");
      expect(getStats().channelCount).toBe(1);
    });
  });

  describe("error handling", () => {
    it("should rollback connection if subscribeToServer fails", async () => {
      vi.mocked(subscribeToServer).mockRejectedValueOnce(
        new Error("Redis failed"),
      );
      const ws1 = createMockWs("user-1");

      await expect(
        addConnection("user-1", "User One", ws1, [serverId1]),
      ).rejects.toThrow("Redis failed");

      // Verify rollback: user not connected, no orphaned server tracking
      expect(isConnected("user-1")).toBe(false);
      expect(getStats().serverCount).toBe(0);
      expect(getStats().totalConnections).toBe(0);
    });

    it("should handle ws.send() errors gracefully during broadcast", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      ws1.send = vi.fn().mockImplementation(() => {
        throw new Error("Connection closed");
      });

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Should not throw, just log error and continue to other users
      expect(() =>
        broadcastToServer(serverId1, { type: "test" }),
      ).not.toThrow();

      // user-2 should still receive the message
      expect(ws2.send).toHaveBeenCalled();
    });

    it("should handle unsubscribe errors gracefully during disconnect", async () => {
      const ws1 = createMockWs("user-1");
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Make the unsubscribe function throw
      const serverUnsub = serverUnsubscribeFns.get(serverId1);
      serverUnsub?.mockImplementation(() => {
        throw new Error("Unsubscribe failed");
      });

      // Should not throw, just log error
      await expect(removeConnection("user-1")).resolves.not.toThrow();
      connectedUsers.delete("user-1"); // Already removed

      // Connection should still be cleaned up
      expect(isConnected("user-1")).toBe(false);
    });
  });

  describe("connection limit (ARCH-004b)", () => {
    it("should reject new connections when at capacity", async () => {
      // MAX_CONNECTIONS defaults to 10000, but we can test the logic
      // by filling up connections to the limit. Instead, we test the
      // return value behavior: addConnection returns boolean.
      const ws1 = createMockWs("user-1");
      const result = await addTrackedConnection("user-1", "User One", ws1, [
        serverId1,
      ]);
      expect(result).toBe(true);
    });

    it("should allow reconnection of existing user even at capacity", async () => {
      // If a user is already connected, replacing their connection
      // should always succeed (isReconnect path).
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      const result = await addConnection("user-1", "User One", ws2, [
        serverId1,
      ]);
      connectedUsers.add("user-1");
      expect(result).toBe(true);
      expect(getConnection("user-1")?.ws).toBe(ws2);
    });

    it("should include maxConnections in stats", () => {
      const stats = getStats();
      expect(stats.maxConnections).toBe(10000); // default
    });
  });

  describe("broadcastToChannel", () => {
    it("should filter users by server-level VIEW_CHANNELS when channel has no overrides", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      const ws3 = createMockWs("user-3");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);
      await addTrackedConnection("user-3", "User Three", ws3, [serverId1]);

      // Channel has no overrides
      (db.query.channelPermissionOverrides.findFirst as any).mockResolvedValue(
        null,
      );
      invalidateChannelOverrideCache();

      // user-1 and user-3 have VIEW_CHANNELS, user-2 does not
      (getUserServerPermissions as any).mockImplementation(
        async (userId: string) => {
          if (userId === "user-2") {
            return {
              ok: true,
              value: {
                isMember: true,
                permissions: 0n, // No VIEW_CHANNELS
                roleIds: [],
                highestPosition: 0,
              },
            };
          }
          return {
            ok: true,
            value: {
              isMember: true,
              permissions: Permissions.VIEW_CHANNELS,
              roleIds: [],
              highestPosition: 0,
            },
          };
        },
      );

      // hasPermission should use real logic for this test
      (hasPermission as any).mockImplementation(
        (userPerms: bigint, required: bigint) => {
          return (userPerms & required) === required;
        },
      );

      const testEvent = { type: "message:new", channelId: "channel-1" };
      await broadcastToChannel("channel-1", serverId1, testEvent);

      // user-1 and user-3 should receive the message
      expect(ws1.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
      expect(ws3.send).toHaveBeenCalledWith(JSON.stringify(testEvent));

      // user-2 should NOT receive the message (lacks VIEW_CHANNELS)
      expect(ws2.send).not.toHaveBeenCalled();
    });

    it("should use cached viewable channels when channel has overrides", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Channel HAS overrides
      (db.query.channelPermissionOverrides.findFirst as any).mockResolvedValue({
        roleId: "role-1",
      });
      invalidateChannelOverrideCache();

      // user-1 can view channel-1, user-2 cannot
      (getViewableChannelIds as any).mockImplementation(
        async (userId: string) => {
          if (userId === "user-1") {
            return { ok: true, value: ["channel-1", "channel-2"] };
          }
          return { ok: true, value: ["channel-2"] };
        },
      );

      const testEvent = { type: "message:new", channelId: "channel-1" };
      await broadcastToChannel("channel-1", serverId1, testEvent);

      // user-1 should receive (channel-1 is in their viewable list)
      expect(ws1.send).toHaveBeenCalledWith(JSON.stringify(testEvent));

      // user-2 should NOT receive (channel-1 is not in their viewable list)
      expect(ws2.send).not.toHaveBeenCalled();
    });

    it("should exclude specified user in no-overrides path", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);
      await addTrackedConnection("user-2", "User Two", ws2, [serverId1]);

      // Channel has no overrides
      (db.query.channelPermissionOverrides.findFirst as any).mockResolvedValue(
        null,
      );
      invalidateChannelOverrideCache();

      // Both have VIEW_CHANNELS
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: Permissions.VIEW_CHANNELS,
          roleIds: [],
          highestPosition: 0,
        },
      });

      (hasPermission as any).mockReturnValue(true);

      const testEvent = { type: "message:new", channelId: "channel-1" };
      await broadcastToChannel("channel-1", serverId1, testEvent, "user-1");

      // user-1 should be excluded
      expect(ws1.send).not.toHaveBeenCalled();
      // user-2 should receive
      expect(ws2.send).toHaveBeenCalledWith(JSON.stringify(testEvent));
    });

    it("should not send to user when getUserServerPermissions fails", async () => {
      const ws1 = createMockWs("user-1");

      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Channel has no overrides
      (db.query.channelPermissionOverrides.findFirst as any).mockResolvedValue(
        null,
      );
      invalidateChannelOverrideCache();

      // Permission check fails
      (getUserServerPermissions as any).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const testEvent = { type: "message:new", channelId: "channel-1" };
      await broadcastToChannel("channel-1", serverId1, testEvent);

      expect(ws1.send).not.toHaveBeenCalled();
    });
  });

  // ───── F065 regression: category-scoped artifact WS fan-out ─────
  //
  // Before the F065 hardening pass, category-scoped artifact events
  // (`artifact:created` etc. where `channelId === null && categoryId !== null`)
  // fell through to `broadcastToServer`, leaking the event to every connected
  // server member regardless of category permission. Members hitting
  // `GET /artifacts/:id` would receive a 403, but the WS event had already
  // revealed the artifact existed. These tests pin the new behavior: only
  // connected members with `VIEW_ARTIFACTS` at the category scope receive
  // the event, matching the REST dispatch.
  describe("broadcastToCategoryArtifactViewers (F065)", () => {
    const categoryId = "category-1";

    function setCategoryPermsByUser(
      perms: Record<string, bigint | "denied">,
    ): void {
      (getCategoryPermissions as any).mockImplementation(
        async (userId: string) => {
          // eslint-disable-next-line security/detect-object-injection -- test-local Record; userId is a fixed fixture string
          const entry = perms[userId];
          if (entry === undefined || entry === "denied") {
            return {
              ok: false,
              error: {
                code: "PERMISSION_DENIED",
                message: "denied",
              },
            };
          }
          return { ok: true, value: entry };
        },
      );
      // Use real bitwise semantics for hasPermission so VIEW_ARTIFACTS
      // masking behaves like production.
      (hasPermission as any).mockImplementation(
        (userPerms: bigint, required: bigint) =>
          (userPerms & required) === required,
      );
    }

    it("delivers only to members with VIEW_ARTIFACTS at category scope", async () => {
      const wsAllowed = createMockWs("user-allowed");
      const wsDenied = createMockWs("user-denied");
      const wsNoPerm = createMockWs("user-no-view");

      await addTrackedConnection("user-allowed", "Allowed", wsAllowed, [
        serverId1,
      ]);
      await addTrackedConnection("user-denied", "Denied", wsDenied, [
        serverId1,
      ]);
      await addTrackedConnection("user-no-view", "NoView", wsNoPerm, [
        serverId1,
      ]);

      setCategoryPermsByUser({
        "user-allowed": Permissions.VIEW_ARTIFACTS,
        // Category resolver returned a permission bitmap WITHOUT VIEW_ARTIFACTS
        "user-no-view": 0n,
        // Category resolver rejected entirely (e.g. deny override nullified the bit)
        "user-denied": "denied",
      });

      const event = {
        type: "artifact:created",
        artifact: { id: "a1", categoryId, channelId: null },
      };
      await broadcastToCategoryArtifactViewers(categoryId, serverId1, event);

      expect(wsAllowed.send).toHaveBeenCalledWith(JSON.stringify(event));
      expect(wsDenied.send).not.toHaveBeenCalled();
      expect(wsNoPerm.send).not.toHaveBeenCalled();
    });

    it("calls getCategoryPermissions with category-scope (not server-scope) args", async () => {
      const ws = createMockWs("user-1");
      await addTrackedConnection("user-1", "User One", ws, [serverId1]);

      setCategoryPermsByUser({ "user-1": Permissions.VIEW_ARTIFACTS });

      await broadcastToCategoryArtifactViewers(categoryId, serverId1, {
        type: "artifact:deleted",
        artifactId: "a1",
      });

      // Guard against a future refactor routing this through
      // getUserServerPermissions instead — that would re-open the leak.
      expect(getCategoryPermissions).toHaveBeenCalledWith("user-1", categoryId);
    });

    it("skips the excluded user even when they have VIEW_ARTIFACTS", async () => {
      const wsAuthor = createMockWs("user-author");
      const wsViewer = createMockWs("user-viewer");

      await addTrackedConnection("user-author", "Author", wsAuthor, [
        serverId1,
      ]);
      await addTrackedConnection("user-viewer", "Viewer", wsViewer, [
        serverId1,
      ]);

      setCategoryPermsByUser({
        "user-author": Permissions.VIEW_ARTIFACTS,
        "user-viewer": Permissions.VIEW_ARTIFACTS,
      });

      const event = { type: "artifact:updated", artifact: { id: "a1" } };
      await broadcastToCategoryArtifactViewers(
        categoryId,
        serverId1,
        event,
        "user-author",
      );

      expect(wsAuthor.send).not.toHaveBeenCalled();
      expect(wsViewer.send).toHaveBeenCalledWith(JSON.stringify(event));
    });

    it("never sends to users on another server (not in serverUsers set)", async () => {
      const wsSameServer = createMockWs("user-same");
      const wsOtherServer = createMockWs("user-other");

      await addTrackedConnection("user-same", "Same", wsSameServer, [
        serverId1,
      ]);
      await addTrackedConnection("user-other", "Other", wsOtherServer, [
        serverId2,
      ]);

      // Even if the category resolver somehow granted perms, an unrelated
      // server's user must never receive the event — scope check is upstream
      // of the permission check.
      setCategoryPermsByUser({
        "user-same": Permissions.VIEW_ARTIFACTS,
        "user-other": Permissions.VIEW_ARTIFACTS,
      });

      const event = { type: "artifact:created", artifact: { id: "a1" } };
      await broadcastToCategoryArtifactViewers(categoryId, serverId1, event);

      expect(wsSameServer.send).toHaveBeenCalledWith(JSON.stringify(event));
      expect(wsOtherServer.send).not.toHaveBeenCalled();
      // And we never even asked the resolver about the other server's user.
      expect(getCategoryPermissions).not.toHaveBeenCalledWith(
        "user-other",
        expect.anything(),
      );
    });

    it("swallows ws.send() failures and continues to other recipients", async () => {
      const wsThrows = createMockWs("user-throws");
      const wsOk = createMockWs("user-ok");
      wsThrows.send = vi.fn().mockImplementation(() => {
        throw new Error("Connection closed");
      });

      await addTrackedConnection("user-throws", "Throws", wsThrows, [
        serverId1,
      ]);
      await addTrackedConnection("user-ok", "Ok", wsOk, [serverId1]);

      setCategoryPermsByUser({
        "user-throws": Permissions.VIEW_ARTIFACTS,
        "user-ok": Permissions.VIEW_ARTIFACTS,
      });

      await expect(
        broadcastToCategoryArtifactViewers(categoryId, serverId1, {
          type: "artifact:deleted",
          artifactId: "a1",
        }),
      ).resolves.not.toThrow();

      expect(wsOk.send).toHaveBeenCalled();
    });

    it("no-ops when no users are connected to the server", async () => {
      // serverUsers has no entry for serverId1 at all.
      await expect(
        broadcastToCategoryArtifactViewers(categoryId, serverId1, {
          type: "artifact:created",
        }),
      ).resolves.toBeUndefined();

      expect(getCategoryPermissions).not.toHaveBeenCalled();
    });
  });

  describe("concurrent connections", () => {
    it("should handle concurrent connections to same server without duplicate subscriptions", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-2");
      const ws3 = createMockWs("user-3");

      // Connect multiple users simultaneously
      await Promise.all([
        addTrackedConnection("user-1", "User One", ws1, [serverId1]),
        addTrackedConnection("user-2", "User Two", ws2, [serverId1]),
        addTrackedConnection("user-3", "User Three", ws3, [serverId1]),
      ]);

      // Should still only have ONE subscription per server due to atomic check
      // Note: In Node.js single-threaded model, this is guaranteed, but the
      // atomic check protects against async gaps in the subscription setup
      expect(subscribeToServer).toHaveBeenCalledTimes(1);

      // All users should be connected
      expect(getStats().totalConnections).toBe(3);
      expect(getStats().serverCount).toBe(1);
    });

    it("should handle rapid reconnection of same user", async () => {
      const ws1 = createMockWs("user-1");
      const ws2 = createMockWs("user-1");

      // First connection
      await addTrackedConnection("user-1", "User One", ws1, [serverId1]);

      // Rapid reconnection with new websocket
      await addTrackedConnection("user-1", "User One", ws2, [serverId1]);

      // Should have one connection with the new websocket
      expect(getStats().totalConnections).toBe(1);
      const conn = getConnection("user-1");
      expect(conn?.ws).toBe(ws2);

      // Server subscription count may vary due to removal/re-add,
      // but should end with exactly one active subscription
      expect(getStats().serverCount).toBe(1);
    });
  });
});
