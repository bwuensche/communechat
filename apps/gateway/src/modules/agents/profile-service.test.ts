// Agent Profile Service tests (F045a)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the token service
vi.mock("../tokens/service", () => ({
  generateToken: vi.fn(),
}));

// Mock permissions
vi.mock("../../platform/permissions", () => ({
  getUserServerPermissions: vi.fn(),
  hasPermission: vi.fn(),
  checkPermission: vi.fn(),
}));

// Mock audit service
vi.mock("../admin/audit-service", () => ({
  createAuditLog: vi.fn().mockResolvedValue(undefined),
}));

// Mock logger
vi.mock("@commune/utils/logger", () => {
  const logger = {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  };
  return {
    getLogger: () => logger,
    createLogger: () => logger,
  };
});

// Mock the database
vi.mock("@commune/db", () => {
  const mockReturning = vi.fn();
  const mockWhere = vi.fn().mockReturnValue({ returning: mockReturning });
  const mockSet = vi.fn().mockReturnValue({ where: mockWhere });
  const mockValues = vi.fn().mockReturnValue({ returning: mockReturning });
  const mockLeftJoinLimit = vi.fn();
  const mockFromLeftJoinWhere = vi.fn().mockReturnValue({
    limit: mockLeftJoinLimit,
  });
  const mockFromLeftJoin = vi.fn().mockReturnValue({
    where: mockFromLeftJoinWhere,
  });
  const mockInnerJoinWhere = vi.fn();
  const mockInnerJoinLeftJoinWhereLimit = vi.fn();
  // where() returns an object with .limit() for getAgent chain
  // listAgents tests override this with mockResolvedValueOnce
  const mockInnerJoinLeftJoinWhereResult = {
    limit: mockInnerJoinLeftJoinWhereLimit,
  };
  const mockInnerJoinLeftJoinWhere = vi
    .fn()
    .mockReturnValue(mockInnerJoinLeftJoinWhereResult);
  const mockInnerJoinLeftJoin = vi.fn().mockReturnValue({
    where: mockInnerJoinLeftJoinWhere,
  });
  // innerJoin returns an object that supports chaining another innerJoin, leftJoin, or where
  const innerJoinResult: Record<string, any> = {
    where: mockInnerJoinWhere,
    leftJoin: mockInnerJoinLeftJoin,
  };
  const mockInnerJoin = vi.fn().mockReturnValue(innerJoinResult);
  // Support chained innerJoin calls (e.g., .innerJoin(agents).innerJoin(members))
  innerJoinResult.innerJoin = mockInnerJoin;
  const mockFrom = vi.fn().mockReturnValue({
    innerJoin: mockInnerJoin,
    leftJoin: mockFromLeftJoin,
  });

  return {
    db: {
      query: {
        servers: { findFirst: vi.fn() },
        members: { findFirst: vi.fn() },
        users: { findFirst: vi.fn() },
        agents: { findFirst: vi.fn() },
      },
      select: vi.fn().mockReturnValue({ from: mockFrom }),
      insert: vi.fn().mockReturnValue({ values: mockValues }),
      update: vi.fn().mockReturnValue({ set: mockSet }),
      delete: vi.fn().mockReturnValue({ where: vi.fn() }),
      transaction: vi.fn(),
    },
    users: {
      id: "id",
      username: "username",
      actorType: "actorType",
      displayName: "displayName",
      createdAt: "createdAt",
      updatedAt: "updatedAt",
    },
    actors: {
      id: "id",
      username: "username",
      actorType: "actorType",
      displayName: "displayName",
      createdAt: "createdAt",
      updatedAt: "updatedAt",
    },
    members: { userId: "userId", serverId: "serverId" },
    servers: { id: "id" },
    agents: { actorId: "actorId", ownerId: "ownerId" },
    eq: vi.fn((...args: unknown[]) => ({ type: "eq", args })),
    and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
    sql: Object.assign(vi.fn(), { raw: vi.fn() }),
  };
});

// Helper to get deep mock references
function getMockChain() {
  const selectFrom = (db.select as any)().from;
  const selectFromResult = selectFrom();
  const selectFromInnerJoin = selectFromResult.innerJoin;
  const selectFromInnerJoinResult = selectFromInnerJoin();
  const selectFromInnerJoinWhere = selectFromInnerJoinResult.where;
  const selectFromInnerJoinLeftJoin = selectFromInnerJoinResult.leftJoin;
  const selectFromInnerJoinLeftJoinWhere = selectFromInnerJoinLeftJoin().where;
  const selectFromInnerJoinLeftJoinWhereLimit =
    selectFromInnerJoinLeftJoinWhere().limit;
  const selectFromLeftJoin = selectFromResult.leftJoin;
  const selectFromLeftJoinWhere = selectFromLeftJoin().where;
  const selectFromLeftJoinWhereLimit = selectFromLeftJoinWhere().limit;
  const insertValues = (db.insert as any)().values;
  const insertReturning = insertValues().returning;
  const updateSet = (db.update as any)().set;
  const updateWhere = updateSet().where;
  const updateReturning = updateWhere().returning;
  const deleteWhere = (db.delete as any)().where;

  return {
    selectFrom,
    selectFromInnerJoin,
    selectFromInnerJoinWhere,
    selectFromInnerJoinLeftJoin,
    selectFromInnerJoinLeftJoinWhere,
    selectFromInnerJoinLeftJoinWhereLimit,
    selectFromLeftJoin,
    selectFromLeftJoinWhere,
    selectFromLeftJoinWhereLimit,
    insertValues,
    insertReturning,
    updateSet,
    updateWhere,
    updateReturning,
    deleteWhere,
  };
}

// Import after mocking
import * as agentProfileService from "./profile-service";
import { generateToken } from "../tokens/service";
import { checkPermission } from "../../platform/permissions";
import { createAuditLog } from "../admin/audit-service";
import { getLogger } from "@commune/utils/logger";

const mockLog = getLogger(["commune", "gateway", "agents"]);

const NOW = new Date("2024-01-15T10:00:00.000Z");

function makeAgentUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "agent-1",
    username: "test-agent",
    displayName: "Test Bot",
    actorType: "agent",
    ownerId: "owner-1",
    agentMeta: null,
    createdAt: NOW,
    ...overrides,
  };
}

describe("Agent Profile Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createAgent", () => {
    it("should create an agent successfully", async () => {
      const agentUser = makeAgentUser();

      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: true,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      // members.findFirst called twice: once for requester, once for owner
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "owner-1",
        serverId: "server-1",
      });

      // users.findFirst for human check on owner
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "owner-1",
        actorType: "human",
        username: "owner-user",
        displayName: "Owner User",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinWhere.mockResolvedValueOnce([{ count: 0 }]);

      (db.transaction as any).mockImplementation(async (fn: any) => {
        const tx = {
          insert: vi.fn().mockReturnValue({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([agentUser]),
            }),
          }),
        };
        return fn(tx);
      });

      const mockToken = {
        token: "cmc_test-token",
        id: "token-1",
        name: "test-agent-auto-token",
        prefix: "test-tok",
        scopes: ["messages:send"],
        createdAt: NOW.toISOString(),
        expiresAt: null,
      };
      (generateToken as any).mockResolvedValue({ ok: true, value: mockToken });

      const result = await agentProfileService.createAgent(
        "server-1",
        "owner-1",
        "owner-1",
        {
          username: "test-agent",
          displayName: "Test Bot",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.agent.id).toBe("agent-1");
        expect(result.value.agent.username).toBe("test-agent");
        expect(result.value.agent.actorType).toBe("agent");
        expect(result.value.agent.ownerId).toBe("owner-1");
        expect(result.value.agent.createdAt).toBe(NOW.toISOString());
        expect(result.value.token.token).toBe("cmc_test-token");
      }
    });

    it("should return NOT_FOUND when server does not exist", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue(null);

      const result = await agentProfileService.createAgent(
        "bad-server",
        "owner-1",
        "owner-1",
        {
          username: "test-agent",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });

    it("should return AGENTS_DISABLED when agents are not enabled", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: false,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      const result = await agentProfileService.createAgent(
        "server-1",
        "owner-1",
        "owner-1",
        {
          username: "test-agent",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("AGENTS_DISABLED");
      }
    });

    it("should return NOT_MEMBER when requester is not a member of the server", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: true,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      (db.query.members.findFirst as any).mockResolvedValue(null);

      const result = await agentProfileService.createAgent(
        "server-1",
        "requester-1",
        "owner-1",
        {
          username: "test-agent",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return INVALID_OWNER when owner is not a human user", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: true,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "requester-1",
        serverId: "server-1",
      });

      // requester !== owner, so permission check fires — mock as admin to pass
      (checkPermission as any).mockResolvedValue({ ok: true, value: true });

      (db.query.users.findFirst as any).mockResolvedValue(null);

      const result = await agentProfileService.createAgent(
        "server-1",
        "requester-1",
        "agent-user",
        {
          username: "test-agent",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_OWNER");
      }
    });

    it("should return AGENT_LIMIT_REACHED when at max agents", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: true,
        maxAgentsPerUser: 2,
        deletedAt: null,
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "owner-1",
        serverId: "server-1",
      });

      (db.query.users.findFirst as any).mockResolvedValue({
        id: "owner-1",
        actorType: "human",
        username: "owner-user",
        displayName: "Owner User",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinWhere.mockResolvedValueOnce([{ count: 2 }]);

      const result = await agentProfileService.createAgent(
        "server-1",
        "owner-1",
        "owner-1",
        {
          username: "test-agent",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("AGENT_LIMIT_REACHED");
      }
    });

    it("should return USERNAME_TAKEN on unique constraint violation", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: true,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "owner-1",
        serverId: "server-1",
      });

      (db.query.users.findFirst as any).mockResolvedValue({
        id: "owner-1",
        actorType: "human",
        username: "owner-user",
        displayName: "Owner User",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinWhere.mockResolvedValueOnce([{ count: 0 }]);

      (db.transaction as any).mockRejectedValue(
        new Error("unique constraint violation"),
      );

      const result = await agentProfileService.createAgent(
        "server-1",
        "owner-1",
        "owner-1",
        {
          username: "taken-name",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USERNAME_TAKEN");
      }
    });

    it("should return PERMISSION_DENIED when non-admin creates agent for different owner", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: true,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "requester-1",
        serverId: "server-1",
      });

      // requester !== owner, and no ADMINISTRATOR permission
      (checkPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message:
            "You can only create agents for yourself unless you are an administrator",
        },
      });

      const result = await agentProfileService.createAgent(
        "server-1",
        "requester-1",
        "different-owner",
        {
          username: "test-agent",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should allow admin to create agent for different owner", async () => {
      const agentUser = makeAgentUser({ ownerId: "different-owner" });

      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        agentsEnabled: true,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "admin-1",
        serverId: "server-1",
      });

      // admin has ADMINISTRATOR permission
      (checkPermission as any).mockResolvedValue({ ok: true, value: true });

      // owner is human and a member
      (db.query.users.findFirst as any).mockResolvedValue({
        id: "different-owner",
        actorType: "human",
        username: "other-user",
        displayName: "Other User",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinWhere.mockResolvedValueOnce([{ count: 0 }]);

      (db.transaction as any).mockImplementation(async (fn: any) => {
        const tx = {
          insert: vi.fn().mockReturnValue({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([agentUser]),
            }),
          }),
        };
        return fn(tx);
      });

      const mockToken = {
        token: "cmc_test-token",
        id: "token-1",
        name: "test-agent-auto-token",
        prefix: "test-tok",
        scopes: ["messages:send"],
        createdAt: NOW.toISOString(),
        expiresAt: null,
      };
      (generateToken as any).mockResolvedValue({ ok: true, value: mockToken });

      const result = await agentProfileService.createAgent(
        "server-1",
        "admin-1",
        "different-owner",
        {
          username: "test-agent",
          displayName: "Test Bot",
        },
      );

      expect(result.ok).toBe(true);
    });
  });

  describe("listAgents", () => {
    it("should return agents in a server", async () => {
      const agents = [
        makeAgentUser({ id: "agent-1", username: "agent-1" }),
        makeAgentUser({ id: "agent-2", username: "agent-2" }),
      ];

      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhere.mockResolvedValueOnce(agents);

      const result = await agentProfileService.listAgents("server-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
        expect(result.value.map((agent) => agent.username)).toEqual([
          "agent-1",
          "agent-2",
        ]);
      }
    });

    it("should return empty list when no agents exist", async () => {
      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhere.mockResolvedValueOnce([]);

      const result = await agentProfileService.listAgents("server-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(0);
      }
    });
  });

  describe("getAgent", () => {
    it("should return an agent when found", async () => {
      const agentUser = makeAgentUser();
      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        agentUser,
      ]);

      const result = await agentProfileService.getAgent("agent-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("agent-1");
        expect(result.value.username).toBe("test-agent");
      }
    });

    it("should return NOT_FOUND when agent does not exist", async () => {
      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([]);

      const result = await agentProfileService.getAgent("nonexistent");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });
  });

  describe("updateAgent", () => {
    it("should update agent when requester is the owner", async () => {
      const agentUser = makeAgentUser();
      // agents.findFirst is used for ownership check
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: agentUser.id,
        ownerId: agentUser.ownerId,
        agentMeta: agentUser.agentMeta,
      });
      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        {
          ...agentUser,
          displayName: "Updated Name",
        },
      ]);

      const result = await agentProfileService.updateAgent(
        "agent-1",
        "server-1",
        "owner-1",
        { displayName: "Updated Name" },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.displayName).toBe("Updated Name");
      }
    });

    it("should return PERMISSION_DENIED when requester is not the owner and lacks MANAGE_AGENTS", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "other-owner",
        agentMeta: null,
      });
      (checkPermission as any).mockResolvedValueOnce({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message:
            "Only the agent owner or users with MANAGE_AGENTS can update this agent",
        },
      });

      const result = await agentProfileService.updateAgent(
        "agent-1",
        "server-1",
        "owner-1",
        { displayName: "Updated Name" },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });
  });

  describe("deleteAgent", () => {
    it("should delete agent when requester is the owner", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      const result = await agentProfileService.deleteAgent(
        "agent-1",
        "server-1",
        "owner-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.deleted).toBe(true);
      }
    });

    it("should return PERMISSION_DENIED when requester is not the owner and lacks MANAGE_AGENTS", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "other-owner",
      });
      (checkPermission as any).mockResolvedValueOnce({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message:
            "Only the agent owner or users with MANAGE_AGENTS can delete this agent",
        },
      });

      const result = await agentProfileService.deleteAgent(
        "agent-1",
        "server-1",
        "owner-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });
  });

  describe("getAgentServerSettings", () => {
    it("should return server agent settings", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        agentsEnabled: true,
        maxAgentsPerUser: 5,
        deletedAt: null,
      });

      const result =
        await agentProfileService.getAgentServerSettings("server-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.agentsEnabled).toBe(true);
        expect(result.value.maxAgentsPerUser).toBe(5);
      }
    });

    it("should return NOT_FOUND for deleted server", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        agentsEnabled: true,
        maxAgentsPerUser: 5,
        deletedAt: new Date(),
      });

      const result =
        await agentProfileService.getAgentServerSettings("server-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });
  });

  describe("updateAgentServerSettings", () => {
    it("should update settings when requester is the server owner", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        ownerId: "owner-1",
        agentsEnabled: false,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      const mocks = getMockChain();
      mocks.updateReturning.mockResolvedValueOnce([
        { agentsEnabled: true, maxAgentsPerUser: 10 },
      ]);

      const result = await agentProfileService.updateAgentServerSettings(
        "server-1",
        "owner-1",
        { agentsEnabled: true, maxAgentsPerUser: 10 },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.agentsEnabled).toBe(true);
        expect(result.value.maxAgentsPerUser).toBe(10);
      }
    });

    it("should return PERMISSION_DENIED when requester is not the server owner and lacks MANAGE_AGENTS", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        ownerId: "other-owner",
        agentsEnabled: false,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });
      (checkPermission as any).mockResolvedValueOnce({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message:
            "Only the server owner or users with MANAGE_AGENTS can update agent settings",
        },
      });

      const result = await agentProfileService.updateAgentServerSettings(
        "server-1",
        "owner-1",
        { agentsEnabled: true },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should allow non-owner update when requester has MANAGE_AGENTS permission", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        ownerId: "other-owner",
        agentsEnabled: false,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      // Requester has MANAGE_AGENTS permission
      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      const mocks = getMockChain();
      mocks.updateReturning.mockResolvedValueOnce([
        { agentsEnabled: true, maxAgentsPerUser: 10 },
      ]);

      const result = await agentProfileService.updateAgentServerSettings(
        "server-1",
        "requester-1",
        { agentsEnabled: true, maxAgentsPerUser: 10 },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.agentsEnabled).toBe(true);
        expect(result.value.maxAgentsPerUser).toBe(10);
      }
    });

    it("should emit structured log for non-owner settings update", async () => {
      (db.query.servers.findFirst as any).mockResolvedValue({
        id: "server-1",
        ownerId: "other-owner",
        agentsEnabled: false,
        maxAgentsPerUser: 3,
        deletedAt: null,
      });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      const mocks = getMockChain();
      mocks.updateReturning.mockResolvedValueOnce([
        { agentsEnabled: true, maxAgentsPerUser: 10 },
      ]);

      await agentProfileService.updateAgentServerSettings(
        "server-1",
        "requester-1",
        { agentsEnabled: true, maxAgentsPerUser: 10 },
      );

      expect(mockLog.info).toHaveBeenCalledWith(
        "Non-owner agent settings update via MANAGE_AGENTS",
        expect.objectContaining({
          requesterId: "requester-1",
          serverId: "server-1",
          settings: { agentsEnabled: true, maxAgentsPerUser: 10 },
        }),
      );
    });
  });

  describe("updateAgent — MANAGE_AGENTS permission", () => {
    it("should allow non-owner update when requester has MANAGE_AGENTS permission", async () => {
      const agentUser = makeAgentUser({ ownerId: "different-owner" });

      // Agent exists with a different owner
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: agentUser.id,
        ownerId: "different-owner",
        agentMeta: null,
      });

      // Requester has MANAGE_AGENTS permission
      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      // Mock the users.findFirst call for audit log (existing actor displayName)
      (db.query.users.findFirst as any).mockResolvedValueOnce({
        displayName: "Old Name",
      });

      // Re-fetch via getAgent returns updated agent
      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        { ...agentUser, displayName: "Updated Name" },
      ]);

      const result = await agentProfileService.updateAgent(
        "agent-1",
        "server-1",
        "requester-1",
        { displayName: "Updated Name" },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.displayName).toBe("Updated Name");
      }
    });

    it("should create audit log for non-owner updates", async () => {
      const agentUser = makeAgentUser({ ownerId: "different-owner" });

      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: agentUser.id,
        ownerId: "different-owner",
        agentMeta: null,
      });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      (db.query.users.findFirst as any).mockResolvedValueOnce({
        displayName: "Old Name",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        { ...agentUser, displayName: "New Name" },
      ]);

      await agentProfileService.updateAgent(
        "agent-1",
        "server-1",
        "requester-1",
        { displayName: "New Name" },
      );

      expect(createAuditLog).toHaveBeenCalledWith(
        "server-1",
        "requester-1",
        "AGENT_UPDATE",
        expect.objectContaining({
          targetType: "agent",
          targetId: "agent-1",
        }),
      );
    });

    it("should emit structured log for non-owner update", async () => {
      const agentUser = makeAgentUser({ ownerId: "different-owner" });

      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: agentUser.id,
        ownerId: "different-owner",
        agentMeta: null,
      });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      (db.query.users.findFirst as any).mockResolvedValueOnce({
        displayName: "Old Name",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        { ...agentUser, displayName: "New Name" },
      ]);

      await agentProfileService.updateAgent(
        "agent-1",
        "server-1",
        "requester-1",
        { displayName: "New Name" },
      );

      expect(mockLog.info).toHaveBeenCalledWith(
        "Non-owner agent update via MANAGE_AGENTS",
        expect.objectContaining({
          requesterId: "requester-1",
          agentId: "agent-1",
          serverId: "server-1",
        }),
      );
    });
  });

  describe("deleteAgent — MANAGE_AGENTS permission", () => {
    it("should allow non-owner delete when requester has MANAGE_AGENTS permission", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "different-owner",
      });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      const result = await agentProfileService.deleteAgent(
        "agent-1",
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.deleted).toBe(true);
      }
    });

    it("should create audit log for non-owner deletes", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "different-owner",
      });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      await agentProfileService.deleteAgent(
        "agent-1",
        "server-1",
        "requester-1",
      );

      expect(createAuditLog).toHaveBeenCalledWith(
        "server-1",
        "requester-1",
        "AGENT_DELETE",
        expect.objectContaining({
          targetType: "agent",
          targetId: "agent-1",
        }),
      );
    });

    it("should emit structured log for non-owner delete", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "different-owner",
      });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      await agentProfileService.deleteAgent(
        "agent-1",
        "server-1",
        "requester-1",
      );

      expect(mockLog.info).toHaveBeenCalledWith(
        "Non-owner agent delete via MANAGE_AGENTS",
        expect.objectContaining({
          requesterId: "requester-1",
          agentId: "agent-1",
          serverId: "server-1",
        }),
      );
    });
  });

  describe("transferOwnership", () => {
    it("should transfer ownership when requester has TRANSFER_AGENT_OWNERSHIP", async () => {
      // Agent exists
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "old-owner",
        agentMeta: null,
      });

      // Agent is in the server
      (db.query.members.findFirst as any)
        .mockResolvedValueOnce({ userId: "agent-1", serverId: "server-1" })
        // New owner is a member of the server
        .mockResolvedValueOnce({ userId: "new-owner", serverId: "server-1" });

      // Requester has TRANSFER_AGENT_OWNERSHIP permission
      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      // New owner is human
      (db.query.users.findFirst as any).mockResolvedValueOnce({
        id: "new-owner",
        actorType: "human",
      });

      // Re-fetch via getAgent returns updated profile
      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        makeAgentUser({ ownerId: "new-owner" }),
      ]);

      const result = await agentProfileService.transferOwnership(
        "agent-1",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.ownerId).toBe("new-owner");
      }
    });

    it("should return PERMISSION_DENIED when requester lacks TRANSFER_AGENT_OWNERSHIP", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "old-owner",
        agentMeta: null,
      });

      (db.query.members.findFirst as any).mockResolvedValueOnce({
        userId: "agent-1",
        serverId: "server-1",
      });

      // Permission check fails (no TRANSFER_AGENT_OWNERSHIP)
      (checkPermission as any).mockResolvedValueOnce({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You need TRANSFER_AGENT_OWNERSHIP permission",
        },
      });

      const result = await agentProfileService.transferOwnership(
        "agent-1",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return NOT_FOUND when agent does not exist", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce(null);

      const result = await agentProfileService.transferOwnership(
        "nonexistent",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
        expect(result.error.message).toBe("Agent not found");
      }
    });

    it("should return NOT_FOUND when agent is not in the server", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "old-owner",
        agentMeta: null,
      });

      // Agent is NOT a member of this server
      (db.query.members.findFirst as any).mockResolvedValueOnce(null);

      const result = await agentProfileService.transferOwnership(
        "agent-1",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
        expect(result.error.message).toBe("Agent is not in this server");
      }
    });

    it("should return INVALID_OWNER when new owner is not human", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "old-owner",
        agentMeta: null,
      });

      (db.query.members.findFirst as any).mockResolvedValueOnce({
        userId: "agent-1",
        serverId: "server-1",
      });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      // New owner is an agent, not human
      (db.query.users.findFirst as any).mockResolvedValueOnce({
        id: "new-owner",
        actorType: "agent",
      });

      const result = await agentProfileService.transferOwnership(
        "agent-1",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_OWNER");
        expect(result.error.message).toBe("New owner must be a human user");
      }
    });

    it("should return INVALID_OWNER when new owner is not a server member", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "old-owner",
        agentMeta: null,
      });

      (db.query.members.findFirst as any)
        // Agent is in the server
        .mockResolvedValueOnce({ userId: "agent-1", serverId: "server-1" })
        // New owner is NOT a member
        .mockResolvedValueOnce(null);

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      (db.query.users.findFirst as any).mockResolvedValueOnce({
        id: "new-owner",
        actorType: "human",
      });

      const result = await agentProfileService.transferOwnership(
        "agent-1",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_OWNER");
        expect(result.error.message).toBe(
          "New owner must be a member of this server",
        );
      }
    });

    it("should create audit log with before/after owner", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "old-owner",
        agentMeta: null,
      });

      (db.query.members.findFirst as any)
        .mockResolvedValueOnce({ userId: "agent-1", serverId: "server-1" })
        .mockResolvedValueOnce({ userId: "new-owner", serverId: "server-1" });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      (db.query.users.findFirst as any).mockResolvedValueOnce({
        id: "new-owner",
        actorType: "human",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        makeAgentUser({ ownerId: "new-owner" }),
      ]);

      await agentProfileService.transferOwnership(
        "agent-1",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(createAuditLog).toHaveBeenCalledWith(
        "server-1",
        "requester-1",
        "AGENT_OWNERSHIP_TRANSFER",
        expect.objectContaining({
          targetType: "agent",
          targetId: "agent-1",
          changes: {
            before: { ownerId: "old-owner" },
            after: { ownerId: "new-owner" },
          },
        }),
      );
    });

    it("should emit structured log for ownership transfer", async () => {
      (db.query.agents.findFirst as any).mockResolvedValueOnce({
        actorId: "agent-1",
        ownerId: "old-owner",
        agentMeta: null,
      });

      (db.query.members.findFirst as any)
        .mockResolvedValueOnce({ userId: "agent-1", serverId: "server-1" })
        .mockResolvedValueOnce({ userId: "new-owner", serverId: "server-1" });

      (checkPermission as any).mockResolvedValueOnce({ ok: true, value: true });

      (db.query.users.findFirst as any).mockResolvedValueOnce({
        id: "new-owner",
        actorType: "human",
      });

      const mocks = getMockChain();
      mocks.selectFromInnerJoinLeftJoinWhereLimit.mockResolvedValueOnce([
        makeAgentUser({ ownerId: "new-owner" }),
      ]);

      await agentProfileService.transferOwnership(
        "agent-1",
        "server-1",
        "requester-1",
        "new-owner",
      );

      expect(mockLog.info).toHaveBeenCalledWith(
        "Agent ownership transferred",
        expect.objectContaining({
          agentId: "agent-1",
          serverId: "server-1",
          oldOwnerId: "old-owner",
          newOwnerId: "new-owner",
          requesterId: "requester-1",
        }),
      );
    });
  });
});
