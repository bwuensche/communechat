// Bot routes tests
// Tests that membership checks are enforced on server-scoped endpoints

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { botRoutes } from "./bot-routes";

vi.mock("../middleware/auth-middleware", () => ({
  authMiddleware: vi.fn((c: any, next: any) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

vi.mock("../lib/permissions", () => ({
  checkMembership: vi.fn(),
}));

vi.mock("../lib/bots-client", () => ({
  createBot: vi.fn(),
  listBots: vi.fn(),
  getBot: vi.fn(),
  updateBot: vi.fn(),
  deleteBot: vi.fn(),
  regenerateSecret: vi.fn(),
  getBotInvocations: vi.fn(),
}));

import { checkMembership } from "../lib/permissions";
import * as botsClient from "../lib/bots-client";

describe("Bot Routes - Membership Checks", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1", botRoutes);
  });

  describe("POST /api/v1/servers/:serverId/bots", () => {
    it("should return 403 when user is not a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const response = await app.request("/api/v1/servers/server-1/bots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "test-bot",
          webhookUrl: "https://example.com/hook",
        }),
      });

      expect(response.status).toBe(403);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("You are not a member of this server");
      expect(botsClient.createBot).not.toHaveBeenCalled();
    });

    it("should proceed when user is a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({ ok: true, value: true });
      vi.mocked(botsClient.createBot).mockResolvedValue({
        ok: true,
        value: { id: "bot-1", name: "test-bot", serverId: "server-1" },
      });

      const response = await app.request("/api/v1/servers/server-1/bots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "test-bot",
          webhookUrl: "https://example.com/hook",
        }),
      });

      expect(response.status).toBe(201);
      expect(checkMembership).toHaveBeenCalledWith("test-user-id", "server-1");
      expect(botsClient.createBot).toHaveBeenCalled();
    });
  });

  describe("GET /api/v1/servers/:serverId/bots", () => {
    it("should return 403 when user is not a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const response = await app.request("/api/v1/servers/server-1/bots", {
        method: "GET",
      });

      expect(response.status).toBe(403);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("You are not a member of this server");
      expect(botsClient.listBots).not.toHaveBeenCalled();
    });

    it("should proceed when user is a member", async () => {
      vi.mocked(checkMembership).mockResolvedValue({ ok: true, value: true });
      vi.mocked(botsClient.listBots).mockResolvedValue({
        ok: true,
        value: [],
      });

      const response = await app.request("/api/v1/servers/server-1/bots", {
        method: "GET",
      });

      expect(response.status).toBe(200);
      expect(checkMembership).toHaveBeenCalledWith("test-user-id", "server-1");
      expect(botsClient.listBots).toHaveBeenCalledWith(
        "server-1",
        "test-user-id",
      );
    });
  });
});
