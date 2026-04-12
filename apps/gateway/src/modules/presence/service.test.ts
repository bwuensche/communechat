// Presence service tests (F008)

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Mock logger before other mocks
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@commune/utils/logger", () => ({
  getLogger: () => mockLogger,
  createLogger: () => mockLogger,
}));

import * as presenceService from "./service";
import { db } from "@commune/db";
import { getRedis } from "@commune/utils/redis";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    query: {
      users: {
        findFirst: vi.fn(),
      },
      members: {
        findMany: vi.fn(),
      },
    },
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  },
  users: {
    id: "id",
    customStatus: "customStatus",
    showActivityStatus: "showActivityStatus",
  },
  members: {
    userId: "userId",
    serverId: "serverId",
  },
  dmConversations: {
    id: "id",
    isGroup: "isGroup",
  },
  dmParticipants: {
    conversationId: "conversationId",
    userId: "userId",
  },
}));

// Mock Redis
vi.mock("@commune/utils/redis", () => ({
  getRedis: vi.fn(),
}));

// Logger mock is defined at the top of the file using vi.hoisted() for assertability

describe("Presence Service", () => {
  const mockRedis = {
    hgetall: vi.fn(),
    hget: vi.fn(),
    hset: vi.fn(),
    hdel: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    expire: vi.fn(),
    exists: vi.fn(),
    keys: vi.fn(),
    scan: vi.fn(),
    pipeline: vi.fn(),
  };

  const mockPipeline = {
    hgetall: vi.fn().mockReturnThis(),
    hget: vi.fn().mockReturnThis(),
    exists: vi.fn().mockReturnThis(),
    exec: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (getRedis as any).mockReturnValue(mockRedis);
    mockRedis.pipeline.mockReturnValue(mockPipeline);
  });

  describe("setOnline", () => {
    it("should create presence entry with online status", async () => {
      (db.query.users.findFirst as any).mockResolvedValue(null);

      await presenceService.setOnline("user1");

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          status: "online",
        }),
      );
      expect(mockRedis.expire).toHaveBeenCalledWith("presence:user1", 3600);
    });

    it("should include existing custom status from database", async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        customStatus: "In a meeting",
      });

      await presenceService.setOnline("user1");

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          status: "online",
          customStatus: "In a meeting",
        }),
      );
    });

    it("should set activity timestamp for idle detection", async () => {
      (db.query.users.findFirst as any).mockResolvedValue(null);

      await presenceService.setOnline("user1");

      expect(mockRedis.set).toHaveBeenCalledWith(
        "activity:user1",
        expect.any(String),
        "EX",
        1800,
      );
    });
  });

  describe("setOffline", () => {
    it("should update status to offline", async () => {
      await presenceService.setOffline("user1");

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          status: "offline",
        }),
      );
    });

    it("should preserve lastSeen timestamp", async () => {
      await presenceService.setOffline("user1");

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          lastSeen: expect.any(String),
        }),
      );
    });

    it("should remove activity key", async () => {
      await presenceService.setOffline("user1");

      expect(mockRedis.del).toHaveBeenCalledWith("activity:user1");
    });

    it("should set short TTL on presence for last seen display", async () => {
      await presenceService.setOffline("user1");

      expect(mockRedis.expire).toHaveBeenCalledWith("presence:user1", 1800);
    });
  });

  describe("updateStatus", () => {
    it("should update status successfully", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "dnd",
        lastSeen: Date.now().toString(),
      });

      const result = await presenceService.updateStatus("user1", "dnd");

      expect(result.ok).toBe(true);
      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          status: "dnd",
        }),
      );
    });

    it("should validate custom status length", async () => {
      const longStatus = "a".repeat(129);
      const result = await presenceService.updateStatus(
        "user1",
        "online",
        longStatus,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CUSTOM_STATUS_TOO_LONG");
      }
    });

    it("should handle null custom status (clear)", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        lastSeen: Date.now().toString(),
      });

      const result = await presenceService.updateStatus(
        "user1",
        "online",
        null,
      );

      expect(result.ok).toBe(true);
      expect(mockRedis.hdel).toHaveBeenCalledWith(
        "presence:user1",
        "customStatus",
      );
    });

    it("should persist custom status to database", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        lastSeen: Date.now().toString(),
      });

      await presenceService.updateStatus(
        "user1",
        "online",
        "Working from home",
      );

      expect(db.update).toHaveBeenCalled();
    });

    it("should refresh activity when going online", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        lastSeen: Date.now().toString(),
      });

      await presenceService.updateStatus("user1", "online");

      expect(mockRedis.set).toHaveBeenCalledWith(
        "activity:user1",
        expect.any(String),
        "EX",
        1800,
      );
    });
  });

  describe("getPresence", () => {
    it("should return null for unknown user", async () => {
      mockRedis.hgetall.mockResolvedValue({});

      const result = await presenceService.getPresence("unknown-user");

      expect(result).toBeNull();
    });

    it("should return presence data for known user", async () => {
      const now = Date.now();
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        customStatus: "Available",
        lastSeen: now.toString(),
        connectedAt: now.toString(),
      });

      const result = await presenceService.getPresence("user1");

      expect(result).not.toBeNull();
      expect(result?.status).toBe("online");
      expect(result?.customStatus).toBe("Available");
      expect(result?.lastSeen).toBe(now);
    });

    it("should parse activity JSON", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        lastSeen: Date.now().toString(),
        activity: JSON.stringify({ type: "voice", details: "In #general" }),
      });

      const result = await presenceService.getPresence("user1");

      expect(result?.activity).toEqual({
        type: "voice",
        details: "In #general",
      });
    });

    it("should handle invalid activity JSON gracefully", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        lastSeen: Date.now().toString(),
        activity: "invalid json",
      });

      const result = await presenceService.getPresence("user1");

      expect(result?.activity).toBeUndefined();
    });
  });

  describe("getUsersPresence", () => {
    it("should return empty map for empty input", async () => {
      const result = await presenceService.getUsersPresence([]);

      expect(result.size).toBe(0);
      expect(mockRedis.pipeline).not.toHaveBeenCalled();
    });

    it("should return presence for multiple users", async () => {
      const now = Date.now();
      mockPipeline.exec.mockResolvedValue([
        [null, { status: "online", lastSeen: now.toString() }],
        [null, { status: "idle", lastSeen: now.toString() }],
      ]);

      const result = await presenceService.getUsersPresence(["user1", "user2"]);

      expect(result.size).toBe(2);
      expect(result.get("user1")?.status).toBe("online");
      expect(result.get("user2")?.status).toBe("idle");
    });

    it("should handle missing users gracefully", async () => {
      mockPipeline.exec.mockResolvedValue([
        [null, { status: "online", lastSeen: Date.now().toString() }],
        [null, {}], // Empty result for user2
        [new Error("Redis error"), null], // Error for user3
      ]);

      const result = await presenceService.getUsersPresence([
        "user1",
        "user2",
        "user3",
      ]);

      expect(result.size).toBe(1);
      expect(result.has("user1")).toBe(true);
      expect(result.has("user2")).toBe(false);
      expect(result.has("user3")).toBe(false);
    });
  });

  describe("recordActivity", () => {
    it("should refresh activity TTL", async () => {
      mockRedis.hget.mockResolvedValue("online");

      await presenceService.recordActivity("user1");

      expect(mockRedis.set).toHaveBeenCalledWith(
        "activity:user1",
        expect.any(String),
        "EX",
        1800,
      );
    });

    it("should transition idle user to online", async () => {
      mockRedis.hget.mockResolvedValue("idle");

      await presenceService.recordActivity("user1");

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          status: "online",
        }),
      );
    });

    it("should transition missing status to online", async () => {
      mockRedis.hget.mockResolvedValue(null);

      const result = await presenceService.recordActivity("user1");

      expect(result).toEqual({ becameOnline: true });
      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          status: "online",
          lastSeen: expect.any(String),
        }),
      );
    });

    it("should not change status if already online", async () => {
      mockRedis.hget.mockResolvedValue("online");

      const result = await presenceService.recordActivity("user1");

      // Should only update lastSeen, not status
      expect(result).toEqual({ becameOnline: false });
      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        "lastSeen",
        expect.any(String),
      );
    });
  });

  describe("updateActivity", () => {
    it("should set activity in presence hash", async () => {
      await presenceService.updateActivity("user1", {
        type: "voice",
        details: "In #general",
      });

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        "activity",
        JSON.stringify({ type: "voice", details: "In #general" }),
      );
    });

    it("should clear activity when null", async () => {
      await presenceService.updateActivity("user1", null);

      expect(mockRedis.hdel).toHaveBeenCalledWith("presence:user1", "activity");
    });
  });

  describe("checkIdleUsers", () => {
    it("should return users without recent activity", async () => {
      mockRedis.scan.mockResolvedValue([
        "0",
        ["presence:user1", "presence:user2"],
      ]);

      const statusPipeline = {
        hget: vi.fn().mockReturnThis(),
        exists: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([
          [null, "online"],
          [null, "online"],
        ]),
      };

      const activityPipeline = {
        hget: vi.fn().mockReturnThis(),
        exists: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([
          [null, 0], // user1 has no activity -> should become idle
          [null, 1], // user2 has activity -> should stay online
        ]),
      };

      mockRedis.pipeline
        .mockReturnValueOnce(statusPipeline)
        .mockReturnValueOnce(activityPipeline);

      const result = await presenceService.checkIdleUsers();

      expect(result).toContain("user1");
      expect(result).not.toContain("user2");
    });

    it("should not return users with recent activity", async () => {
      mockRedis.scan.mockResolvedValue(["0", ["presence:user1"]]);

      const statusPipeline = {
        hget: vi.fn().mockReturnThis(),
        exists: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([[null, "online"]]),
      };

      const activityPipeline = {
        hget: vi.fn().mockReturnThis(),
        exists: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([[null, 1]]), // Activity exists
      };

      mockRedis.pipeline
        .mockReturnValueOnce(statusPipeline)
        .mockReturnValueOnce(activityPipeline);

      const result = await presenceService.checkIdleUsers();

      expect(result).not.toContain("user1");
    });

    it("should not return already idle users", async () => {
      mockRedis.scan.mockResolvedValue(["0", ["presence:user1"]]);

      const statusPipeline = {
        hget: vi.fn().mockReturnThis(),
        exists: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([[null, "idle"]]),
      };

      mockRedis.pipeline.mockReturnValueOnce(statusPipeline);

      const result = await presenceService.checkIdleUsers();

      expect(result).toHaveLength(0);
    });

    it("should not return dnd users", async () => {
      mockRedis.scan.mockResolvedValue(["0", ["presence:user1"]]);

      const statusPipeline = {
        hget: vi.fn().mockReturnThis(),
        exists: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue([[null, "dnd"]]),
      };

      mockRedis.pipeline.mockReturnValueOnce(statusPipeline);

      const result = await presenceService.checkIdleUsers();

      expect(result).toHaveLength(0);
    });
  });

  describe("transitionToIdle", () => {
    it("should update status to idle", async () => {
      await presenceService.transitionToIdle("user1");

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:user1",
        expect.objectContaining({
          status: "idle",
        }),
      );
    });

    it("should refresh presence TTL", async () => {
      await presenceService.transitionToIdle("user1");

      expect(mockRedis.expire).toHaveBeenCalledWith("presence:user1", 3600);
    });
  });

  describe("getUserServerIds", () => {
    it("should return all server IDs for user", async () => {
      (db.query.members.findMany as any).mockResolvedValue([
        { serverId: "server1" },
        { serverId: "server2" },
        { serverId: "server3" },
      ]);

      const result = await presenceService.getUserServerIds("user1");

      expect(result).toEqual(["server1", "server2", "server3"]);
    });

    it("should return empty array when user has no servers", async () => {
      (db.query.members.findMany as any).mockResolvedValue([]);

      const result = await presenceService.getUserServerIds("user1");

      expect(result).toEqual([]);
    });
  });

  describe("refreshPresence", () => {
    it("should refresh TTL when presence exists", async () => {
      mockRedis.exists.mockResolvedValue(1);

      await presenceService.refreshPresence("user1");

      expect(mockRedis.expire).toHaveBeenCalledWith("presence:user1", 3600);
    });

    it("should not set TTL when presence does not exist", async () => {
      mockRedis.exists.mockResolvedValue(0);

      await presenceService.refreshPresence("user1");

      expect(mockRedis.expire).not.toHaveBeenCalled();
    });
  });

  // ============ F045: Agent-specific presence functions ============

  describe("updateAgentStatus", () => {
    it("should set status to busy and store agent fields when activity is provided", async () => {
      await presenceService.updateAgentStatus(
        "agent1",
        "coding",
        "Implementing auth module",
        "channel-42",
      );

      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:agent1",
        expect.objectContaining({
          status: "busy",
          lastSeen: expect.any(String),
          agentActivity: "coding",
          agentActivityDetail: "Implementing auth module",
          agentChannelId: "channel-42",
        }),
      );
    });

    it("should refresh TTL when activity is provided", async () => {
      await presenceService.updateAgentStatus("agent1", "coding");

      expect(mockRedis.expire).toHaveBeenCalledWith("presence:agent1", 3600);
    });

    it("should omit agentActivityDetail when not provided", async () => {
      await presenceService.updateAgentStatus("agent1", "thinking");

      const hsetCall = mockRedis.hset.mock.calls[0];
      const updates = hsetCall?.[1] as Record<string, string>;
      expect(updates.agentActivity).toBe("thinking");
      expect(updates).not.toHaveProperty("agentActivityDetail");
    });

    it("should omit agentChannelId when not provided", async () => {
      await presenceService.updateAgentStatus(
        "agent1",
        "thinking",
        "Planning next steps",
      );

      const hsetCall = mockRedis.hset.mock.calls[0];
      const updates = hsetCall?.[1] as Record<string, string>;
      expect(updates.agentActivity).toBe("thinking");
      expect(updates.agentActivityDetail).toBe("Planning next steps");
      expect(updates).not.toHaveProperty("agentChannelId");
    });

    it("should clear agent fields and set status to online when activity is empty", async () => {
      await presenceService.updateAgentStatus("agent1");

      expect(mockRedis.hdel).toHaveBeenCalledWith(
        "presence:agent1",
        "agentActivity",
        "agentActivityDetail",
        "agentChannelId",
      );
      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:agent1",
        expect.objectContaining({
          status: "online",
          lastSeen: expect.any(String),
        }),
      );
    });

    it("should clear agent fields when activity is undefined", async () => {
      await presenceService.updateAgentStatus("agent1", undefined);

      expect(mockRedis.hdel).toHaveBeenCalledWith(
        "presence:agent1",
        "agentActivity",
        "agentActivityDetail",
        "agentChannelId",
      );
    });

    it("should clear agent fields when activity is empty string", async () => {
      await presenceService.updateAgentStatus("agent1", "");

      expect(mockRedis.hdel).toHaveBeenCalledWith(
        "presence:agent1",
        "agentActivity",
        "agentActivityDetail",
        "agentChannelId",
      );
      expect(mockRedis.hset).toHaveBeenCalledWith(
        "presence:agent1",
        expect.objectContaining({
          status: "online",
        }),
      );
    });

    it("should refresh TTL when clearing agent status", async () => {
      await presenceService.updateAgentStatus("agent1");

      expect(mockRedis.expire).toHaveBeenCalledWith("presence:agent1", 3600);
    });
  });

  describe("getSubagents", () => {
    it("should return parsed subagent info from Redis", async () => {
      const subagents = [
        { id: "sub1", name: "Researcher", status: "active" },
        { id: "sub2", name: "Coder", status: "idle" },
      ];
      mockRedis.get.mockResolvedValue(JSON.stringify(subagents));

      const result = await presenceService.getSubagents("agent1");

      expect(mockRedis.get).toHaveBeenCalledWith("agent:subagents:agent1");
      expect(result).toEqual(subagents);
    });

    it("should return empty array when key does not exist", async () => {
      mockRedis.get.mockResolvedValue(null);

      const result = await presenceService.getSubagents("agent1");

      expect(mockRedis.get).toHaveBeenCalledWith("agent:subagents:agent1");
      expect(result).toEqual([]);
    });

    it("should return empty array when JSON is invalid", async () => {
      mockRedis.get.mockResolvedValue("not valid json{{{");

      const result = await presenceService.getSubagents("agent1");

      expect(result).toEqual([]);
    });

    it("should return empty array for empty string value", async () => {
      mockRedis.get.mockResolvedValue("");

      const result = await presenceService.getSubagents("agent1");

      // Empty string is falsy, so returns []
      expect(result).toEqual([]);
    });
  });

  describe("setSubagents", () => {
    it("should store subagent info as JSON with TTL", async () => {
      const subagents = [{ id: "sub1", name: "Researcher", status: "active" }];

      await presenceService.setSubagents("agent1", subagents);

      expect(mockRedis.set).toHaveBeenCalledWith(
        "agent:subagents:agent1",
        JSON.stringify(subagents),
        "EX",
        3600,
      );
    });

    it("should handle empty subagent array", async () => {
      await presenceService.setSubagents("agent1", []);

      expect(mockRedis.set).toHaveBeenCalledWith(
        "agent:subagents:agent1",
        "[]",
        "EX",
        3600,
      );
    });

    it("should handle multiple subagents", async () => {
      const subagents = [
        { id: "sub1", name: "Researcher", status: "active" },
        { id: "sub2", name: "Coder", status: "busy" },
        { id: "sub3", name: "Tester", status: "idle" },
      ];

      await presenceService.setSubagents("agent1", subagents);

      expect(mockRedis.set).toHaveBeenCalledWith(
        "agent:subagents:agent1",
        JSON.stringify(subagents),
        "EX",
        3600,
      );
    });
  });

  describe("metrics", () => {
    const mockPresenceCounter = { inc: vi.fn() };

    beforeEach(() => {
      presenceService.setPresenceMetrics(mockPresenceCounter);
    });

    afterEach(() => {
      presenceService.setPresenceMetrics(null as any);
    });

    it("increments presence counter with status type on updateStatus", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "dnd",
        lastSeen: Date.now().toString(),
      });

      const result = await presenceService.updateStatus("user1", "dnd");

      expect(result.ok).toBe(true);
      expect(mockPresenceCounter.inc).toHaveBeenCalledWith({ type: "dnd" });
      expect(mockPresenceCounter.inc).toHaveBeenCalledTimes(1);
    });

    it("increments presence counter with 'online' on updateStatus to online", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        lastSeen: Date.now().toString(),
      });

      const result = await presenceService.updateStatus("user1", "online");

      expect(result.ok).toBe(true);
      expect(mockPresenceCounter.inc).toHaveBeenCalledWith({ type: "online" });
    });
  });

  describe("structured log emission — presence activity parse errors", () => {
    it("should emit 'Failed to parse presence activity data' error log for invalid activity JSON in getPresence", async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: "online",
        lastSeen: Date.now().toString(),
        activity: "not valid json{{{",
      });

      await presenceService.getPresence("user-log-test");

      expect(mockLogger.error).toHaveBeenCalledWith(
        "Failed to parse presence activity data",
        expect.objectContaining({ userId: "user-log-test" }),
      );
    });

    it("should emit 'Failed to parse presence activity data in batch' error log for invalid activity JSON in getUsersPresence", async () => {
      mockPipeline.exec.mockResolvedValue([
        [
          null,
          {
            status: "online",
            lastSeen: Date.now().toString(),
            activity: "{{broken json",
          },
        ],
      ]);

      await presenceService.getUsersPresence(["user-batch-log"]);

      expect(mockLogger.error).toHaveBeenCalledWith(
        "Failed to parse presence activity data in batch",
        expect.objectContaining({ userId: "user-batch-log" }),
      );
    });

    it("should emit 'Failed to parse subagent data' error log for invalid subagent JSON", async () => {
      mockRedis.get.mockResolvedValue("not valid json{{{");

      await presenceService.getSubagents("agent-log-test");

      expect(mockLogger.error).toHaveBeenCalledWith(
        "Failed to parse subagent data",
        expect.objectContaining({ userId: "agent-log-test" }),
      );
    });
  });
});
