// Agent profile routes tests
// Tests that membership checks are enforced on server-scoped endpoints

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { agentProfileRoutes } from "./agent-profile-routes";

vi.mock("@hono/zod-validator", () => ({
  zValidator: (target: string) => {
    return async (c: any, next: any) => {
      if (target === "json") {
        const body = await c.req.json();
        c.req.addValidatedData(target, body);
      }
      return next();
    };
  },
}));

vi.mock("../middleware/auth-middleware", () => ({
  authMiddleware: vi.fn((c: any, next: any) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
}));

vi.mock("../services/agent-profile-service", () => ({
  createAgent: vi.fn(),
  listAgents: vi.fn(),
  getAgent: vi.fn(),
  updateAgent: vi.fn(),
  deleteAgent: vi.fn(),
  getAgentServerSettings: vi.fn(),
  updateAgentServerSettings: vi.fn(),
}));

import { checkMembership } from "../lib/permissions";
import {
  listAgents,
  getAgentServerSettings,
} from "../services/agent-profile-service";

describe("Agent Profile Routes - Membership Checks", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1", agentProfileRoutes);
  });

  describe("GET /api/v1/servers/:serverId/agents", () => {
    it("should return 403 when user is not a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const response = await app.request("/api/v1/servers/server-1/agents", {
        method: "GET",
      });

      expect(response.status).toBe(403);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("You are not a member of this server");
      expect(listAgents).not.toHaveBeenCalled();
    });

    it("should proceed when user is a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({ ok: true, value: true });
      vi.mocked(listAgents).mockResolvedValue({
        ok: true,
        value: [],
      });

      const response = await app.request("/api/v1/servers/server-1/agents", {
        method: "GET",
      });

      expect(response.status).toBe(200);
      expect(checkMembership).toHaveBeenCalledWith("test-user-id", "server-1");
      expect(listAgents).toHaveBeenCalledWith("server-1");
    });
  });

  describe("GET /api/v1/servers/:serverId/settings/agents", () => {
    it("should return 403 when user is not a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/settings/agents",
        { method: "GET" },
      );

      expect(response.status).toBe(403);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("You are not a member of this server");
      expect(getAgentServerSettings).not.toHaveBeenCalled();
    });

    it("should proceed when user is a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({ ok: true, value: true });
      vi.mocked(getAgentServerSettings).mockResolvedValue({
        ok: true,
        value: { agentsEnabled: true, maxAgentsPerUser: 5 },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/settings/agents",
        { method: "GET" },
      );

      expect(response.status).toBe(200);
      expect(checkMembership).toHaveBeenCalledWith("test-user-id", "server-1");
      expect(getAgentServerSettings).toHaveBeenCalledWith("server-1");
    });
  });
});
