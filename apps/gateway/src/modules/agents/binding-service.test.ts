// F060: Agent Binding Service tests

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the database
vi.mock("@commune/db", () => {
  const mockReturning = vi.fn();
  const mockWhere = vi.fn().mockReturnValue({ returning: mockReturning });
  const mockSet = vi.fn().mockReturnValue({ where: mockWhere });
  const mockValues = vi.fn().mockReturnValue({ returning: mockReturning });

  return {
    db: {
      query: {
        agents: { findFirst: vi.fn() },
        members: { findFirst: vi.fn() },
        channels: { findFirst: vi.fn() },
        messages: { findFirst: vi.fn() },
        dmConversations: { findFirst: vi.fn() },
        agentBindings: {
          findFirst: vi.fn(),
          findMany: vi.fn(),
        },
      },
      insert: vi.fn().mockReturnValue({ values: mockValues }),
      update: vi.fn().mockReturnValue({ set: mockSet }),
      delete: vi.fn().mockReturnValue({ where: vi.fn() }),
    },
    agentBindings: {
      id: "id",
      serverId: "serverId",
      agentId: "agentId",
      targetType: "targetType",
      targetId: "targetId",
    },
    agents: { actorId: "actorId" },
    members: { userId: "userId", serverId: "serverId" },
    channels: { id: "id", serverId: "serverId" },
    messages: { id: "id", channelId: "channelId" },
    dmConversations: { id: "id" },
    eq: vi.fn((...args: unknown[]) => ({ type: "eq", args })),
    and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  };
});

// Mock permissions
vi.mock("../../platform/permissions", () => ({
  getUserServerPermissions: vi.fn(),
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

import { db } from "@commune/db";
import * as bindingService from "./binding-service";
import {
  getUserServerPermissions,
  checkPermission,
} from "../../platform/permissions";
import { createAuditLog } from "../admin/audit-service";
import { getLogger } from "@commune/utils/logger";

const mockLog = getLogger(["commune", "gateway", "agents"]);

const NOW = new Date("2024-01-15T10:00:00.000Z");

// Helper to get deep mock references for chained DB calls
function getMockChain() {
  const insertValues = (db.insert as any)().values;
  const insertReturning = insertValues().returning;
  const updateSet = (db.update as any)().set;
  const updateWhere = updateSet().where;
  const updateReturning = updateWhere().returning;
  const deleteWhere = (db.delete as any)().where;

  return {
    insertValues,
    insertReturning,
    updateSet,
    updateWhere,
    updateReturning,
    deleteWhere,
  };
}

function makeBindingRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "binding-1",
    serverId: "server-1",
    agentId: "agent-1",
    targetType: "channel",
    targetId: "channel-1",
    priority: 0,
    enabled: true,
    requireMentionOverride: null,
    createdById: "requester-1",
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** Mock checkPermission to return success (ASSIGN_AGENTS granted) */
function mockPermissionWithAssignAgents() {
  (checkPermission as any).mockResolvedValue({ ok: true, value: true });
  // Also mock getUserServerPermissions for listBindings (uses membership check only)
  (getUserServerPermissions as any).mockResolvedValue({
    ok: true,
    value: { permissions: 1n << 26n, roleIds: [], highestPosition: 1 },
  });
}

/** Mock checkPermission to return PERMISSION_DENIED */
function mockPermissionWithoutAssignAgents() {
  (checkPermission as any).mockResolvedValue({
    ok: false,
    error: {
      code: "PERMISSION_DENIED",
      message: "No ASSIGN_AGENTS permission",
    },
  });
  (getUserServerPermissions as any).mockResolvedValue({
    ok: true,
    value: { permissions: 0n, roleIds: [], highestPosition: 1 },
  });
}

/** Mock getUserServerPermissions to return NOT_MEMBER error */
function mockPermissionNotMember() {
  (checkPermission as any).mockResolvedValue({
    ok: false,
    error: {
      code: "NOT_MEMBER",
      message: "You are not a member of this server",
    },
  });
  (getUserServerPermissions as any).mockResolvedValue({
    ok: false,
    error: {
      code: "NOT_MEMBER",
      message: "You are not a member of this server",
    },
  });
}

describe("Agent Binding Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ===========================================================================
  // createBinding
  // ===========================================================================

  describe("createBinding", () => {
    it("should create a binding when requester has ASSIGN_AGENTS permission", async () => {
      mockPermissionWithAssignAgents();

      // Agent exists
      (db.query.agents.findFirst as any).mockResolvedValue({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      // Agent is a server member
      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "agent-1",
        serverId: "server-1",
      });

      // Channel exists in the correct server
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel-1",
        serverId: "server-1",
      });

      const bindingRecord = makeBindingRecord();
      const mocks = getMockChain();
      mocks.insertReturning.mockResolvedValueOnce([bindingRecord]);

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("binding-1");
        expect(result.value.agentId).toBe("agent-1");
        expect(result.value.targetType).toBe("channel");
        expect(result.value.targetId).toBe("channel-1");
        expect(result.value.enabled).toBe(true);
        expect(result.value.priority).toBe(0);
      }
    });

    it("should return PERMISSION_DENIED when requester lacks ASSIGN_AGENTS", async () => {
      mockPermissionWithoutAssignAgents();

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return NOT_FOUND when agent does not exist", async () => {
      mockPermissionWithAssignAgents();

      // Agent does not exist
      (db.query.agents.findFirst as any).mockResolvedValue(null);

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "nonexistent-agent",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
        expect(result.error.message).toBe("Agent not found");
      }
    });

    it("should return NOT_MEMBER when agent is not a server member", async () => {
      mockPermissionWithAssignAgents();

      // Agent exists
      (db.query.agents.findFirst as any).mockResolvedValue({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      // Agent is NOT a server member
      (db.query.members.findFirst as any).mockResolvedValue(null);

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
        expect(result.error.message).toBe(
          "Agent is not a member of this server",
        );
      }
    });

    it("should return NOT_FOUND when channel does not exist", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agents.findFirst as any).mockResolvedValue({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "agent-1",
        serverId: "server-1",
      });

      // Channel does not exist
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "nonexistent-channel",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
        expect(result.error.message).toBe("Target channel not found");
      }
    });

    it("should return INVALID_INPUT when channel belongs to different server", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agents.findFirst as any).mockResolvedValue({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "agent-1",
        serverId: "server-1",
      });

      // Channel exists but in a different server
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel-1",
        serverId: "different-server",
      });

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).toBe(
          "Target channel does not belong to this server",
        );
      }
    });

    it("should handle duplicate binding (unique constraint violation)", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agents.findFirst as any).mockResolvedValue({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "agent-1",
        serverId: "server-1",
      });

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel-1",
        serverId: "server-1",
      });

      // Simulate unique constraint violation (postgres error code 23505)
      const mocks = getMockChain();
      const pgError = Object.assign(new Error("unique constraint"), {
        code: "23505",
      });
      mocks.insertReturning.mockRejectedValueOnce(pgError);

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("DUPLICATE_BINDING");
      }
    });

    it("should create audit log on success", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agents.findFirst as any).mockResolvedValue({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "agent-1",
        serverId: "server-1",
      });

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel-1",
        serverId: "server-1",
      });

      const bindingRecord = makeBindingRecord();
      const mocks = getMockChain();
      mocks.insertReturning.mockResolvedValueOnce([bindingRecord]);

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(true);
      expect(createAuditLog).toHaveBeenCalledWith(
        "server-1",
        "requester-1",
        "AGENT_BINDING_CREATE",
        expect.objectContaining({
          targetType: "agent_binding",
          targetId: "binding-1",
        }),
      );
    });

    it("should emit structured log for binding creation", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agents.findFirst as any).mockResolvedValue({
        actorId: "agent-1",
        ownerId: "owner-1",
      });

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "agent-1",
        serverId: "server-1",
      });

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel-1",
        serverId: "server-1",
      });

      const bindingRecord = makeBindingRecord();
      const mocks = getMockChain();
      mocks.insertReturning.mockResolvedValueOnce([bindingRecord]);

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(true);
      expect(mockLog.info).toHaveBeenCalledWith(
        "Agent binding created",
        expect.objectContaining({
          bindingId: "binding-1",
          serverId: "server-1",
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
          requesterId: "requester-1",
        }),
      );
    });

    it("should return NOT_MEMBER when getUserServerPermissions returns NOT_MEMBER", async () => {
      mockPermissionNotMember();

      const result = await bindingService.createBinding(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
          targetType: "channel",
          targetId: "channel-1",
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });
  });

  // ===========================================================================
  // listBindings
  // ===========================================================================

  describe("listBindings", () => {
    it("should list all bindings for a server when requester is a member", async () => {
      // Requester is a member (getUserServerPermissions returns ok)
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: 0n, roleIds: [], highestPosition: 1 },
      });

      const records = [
        makeBindingRecord({ id: "binding-1", agentId: "agent-1" }),
        makeBindingRecord({ id: "binding-2", agentId: "agent-2" }),
      ];
      (db.query.agentBindings.findMany as any).mockResolvedValue(records);

      const result = await bindingService.listBindings(
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
        expect(result.value[0]!.id).toBe("binding-1");
        expect(result.value[1]!.id).toBe("binding-2");
      }
    });

    it("should filter by agentId when provided", async () => {
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: 0n, roleIds: [], highestPosition: 1 },
      });

      const records = [
        makeBindingRecord({ id: "binding-1", agentId: "agent-1" }),
      ];
      (db.query.agentBindings.findMany as any).mockResolvedValue(records);

      const result = await bindingService.listBindings(
        "server-1",
        "requester-1",
        {
          agentId: "agent-1",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(1);
        expect(result.value[0]!.agentId).toBe("agent-1");
      }
    });

    it("should filter by targetType when provided", async () => {
      (getUserServerPermissions as any).mockResolvedValue({
        ok: true,
        value: { permissions: 0n, roleIds: [], highestPosition: 1 },
      });

      const records = [
        makeBindingRecord({ id: "binding-1", targetType: "channel" }),
      ];
      (db.query.agentBindings.findMany as any).mockResolvedValue(records);

      const result = await bindingService.listBindings(
        "server-1",
        "requester-1",
        {
          targetType: "channel",
        },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(1);
        expect(result.value[0]!.targetType).toBe("channel");
      }
    });

    it("should return NOT_MEMBER when requester is not a server member", async () => {
      mockPermissionNotMember();

      const result = await bindingService.listBindings(
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });
  });

  // ===========================================================================
  // updateBinding
  // ===========================================================================

  describe("updateBinding", () => {
    it("should update binding when requester has ASSIGN_AGENTS permission", async () => {
      mockPermissionWithAssignAgents();

      // Existing binding found
      (db.query.agentBindings.findFirst as any).mockResolvedValue(
        makeBindingRecord({ priority: 0, enabled: true }),
      );

      const updatedRecord = makeBindingRecord({ priority: 5, enabled: false });
      const mocks = getMockChain();
      mocks.updateReturning.mockResolvedValueOnce([updatedRecord]);

      const result = await bindingService.updateBinding(
        "binding-1",
        "server-1",
        "requester-1",
        { priority: 5, enabled: false },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.priority).toBe(5);
        expect(result.value.enabled).toBe(false);
      }
    });

    it("should return PERMISSION_DENIED when requester lacks ASSIGN_AGENTS", async () => {
      mockPermissionWithoutAssignAgents();

      const result = await bindingService.updateBinding(
        "binding-1",
        "server-1",
        "requester-1",
        { priority: 5 },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return NOT_FOUND when binding does not exist", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agentBindings.findFirst as any).mockResolvedValue(null);

      const result = await bindingService.updateBinding(
        "nonexistent",
        "server-1",
        "requester-1",
        { priority: 5 },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });

    it("should return NOT_FOUND when binding belongs to different server", async () => {
      mockPermissionWithAssignAgents();

      // findFirst uses AND(eq(id, bindingId), eq(serverId, serverId))
      // so if the binding belongs to a different server, it returns null
      (db.query.agentBindings.findFirst as any).mockResolvedValue(null);

      const result = await bindingService.updateBinding(
        "binding-1",
        "server-1",
        "requester-1",
        { priority: 5 },
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });

    it("should create audit log on success", async () => {
      mockPermissionWithAssignAgents();

      const existing = makeBindingRecord({ priority: 0, enabled: true });
      (db.query.agentBindings.findFirst as any).mockResolvedValue(existing);

      const updatedRecord = makeBindingRecord({ priority: 5, enabled: false });
      const mocks = getMockChain();
      mocks.updateReturning.mockResolvedValueOnce([updatedRecord]);

      const result = await bindingService.updateBinding(
        "binding-1",
        "server-1",
        "requester-1",
        { priority: 5, enabled: false },
      );

      expect(result.ok).toBe(true);
      expect(createAuditLog).toHaveBeenCalledWith(
        "server-1",
        "requester-1",
        "AGENT_BINDING_UPDATE",
        expect.objectContaining({
          targetType: "agent_binding",
          targetId: "binding-1",
        }),
      );
    });

    it("should emit structured log for binding update", async () => {
      mockPermissionWithAssignAgents();

      const existing = makeBindingRecord({ priority: 0, enabled: true });
      (db.query.agentBindings.findFirst as any).mockResolvedValue(existing);

      const updatedRecord = makeBindingRecord({ priority: 5, enabled: false });
      const mocks = getMockChain();
      mocks.updateReturning.mockResolvedValueOnce([updatedRecord]);

      const result = await bindingService.updateBinding(
        "binding-1",
        "server-1",
        "requester-1",
        { priority: 5, enabled: false },
      );

      expect(result.ok).toBe(true);
      expect(mockLog.info).toHaveBeenCalledWith(
        "Agent binding updated",
        expect.objectContaining({
          bindingId: "binding-1",
          serverId: "server-1",
          requesterId: "requester-1",
        }),
      );
    });
  });

  // ===========================================================================
  // deleteBinding
  // ===========================================================================

  describe("deleteBinding", () => {
    it("should delete binding when requester has ASSIGN_AGENTS permission", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agentBindings.findFirst as any).mockResolvedValue(
        makeBindingRecord(),
      );

      const result = await bindingService.deleteBinding(
        "binding-1",
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.deleted).toBe(true);
      }
    });

    it("should return PERMISSION_DENIED when requester lacks ASSIGN_AGENTS", async () => {
      mockPermissionWithoutAssignAgents();

      const result = await bindingService.deleteBinding(
        "binding-1",
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return NOT_FOUND when binding does not exist", async () => {
      mockPermissionWithAssignAgents();

      (db.query.agentBindings.findFirst as any).mockResolvedValue(null);

      const result = await bindingService.deleteBinding(
        "nonexistent",
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });

    it("should create audit log on success", async () => {
      mockPermissionWithAssignAgents();

      const existing = makeBindingRecord();
      (db.query.agentBindings.findFirst as any).mockResolvedValue(existing);

      const result = await bindingService.deleteBinding(
        "binding-1",
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(true);
      expect(createAuditLog).toHaveBeenCalledWith(
        "server-1",
        "requester-1",
        "AGENT_BINDING_DELETE",
        expect.objectContaining({
          targetType: "agent_binding",
          targetId: "binding-1",
        }),
      );
    });

    it("should emit structured log for binding deletion", async () => {
      mockPermissionWithAssignAgents();

      const existing = makeBindingRecord();
      (db.query.agentBindings.findFirst as any).mockResolvedValue(existing);

      const result = await bindingService.deleteBinding(
        "binding-1",
        "server-1",
        "requester-1",
      );

      expect(result.ok).toBe(true);
      expect(mockLog.info).toHaveBeenCalledWith(
        "Agent binding deleted",
        expect.objectContaining({
          bindingId: "binding-1",
          serverId: "server-1",
          agentId: "agent-1",
          requesterId: "requester-1",
        }),
      );
    });
  });
});
