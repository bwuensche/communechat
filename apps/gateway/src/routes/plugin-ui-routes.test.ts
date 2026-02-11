// Plugin UI routes tests - showPanel endpoint

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { pluginUIRoutes } from "./plugin-ui-routes";

// Mock dependencies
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

vi.mock("../services/server-service", () => ({
  checkServerMembership: vi.fn(),
}));

vi.mock("../lib/plugin-ui-client", () => ({
  getServerCommands: vi.fn(),
  getServerPanels: vi.fn(),
  executeCommand: vi.fn(),
  panelAction: vi.fn(),
  renderPanel: vi.fn(),
  showPanel: vi.fn(),
}));

import { checkServerMembership } from "../services/server-service";
import * as pluginUIClient from "../lib/plugin-ui-client";

describe("Plugin UI Routes - showPanel", () => {
  let app: Hono;

  const mockPanels = {
    ok: true as const,
    data: {
      serverId: "server-1",
      panels: [
        {
          id: "my-panel",
          title: "My Panel",
          icon: "star",
          position: "sidebar" as const,
          pluginId: "plugin-1",
          installedPluginId: "install-1",
        },
      ],
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1", pluginUIRoutes);

    // Default: user is a member
    vi.mocked(checkServerMembership).mockResolvedValue({
      ok: true,
      value: { role: "member" },
    } as any);

    // Default: panels exist
    vi.mocked(pluginUIClient.getServerPanels).mockResolvedValue(mockPanels);
  });

  describe("POST /api/v1/servers/:serverId/plugins/panels/:panelId/show", () => {
    it("should broadcast panel successfully", async () => {
      vi.mocked(pluginUIClient.showPanel).mockResolvedValue({
        ok: true,
        data: { panelId: "my-panel", broadcast: true },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/plugins/panels/my-panel/show",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: { artifact: "report-123" } }),
        },
      );

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual({
        panelId: "my-panel",
        pluginId: "plugin-1",
        broadcast: true,
      });

      expect(pluginUIClient.showPanel).toHaveBeenCalledWith(
        "install-1",
        "my-panel",
        { artifact: "report-123" },
      );
    });

    it("should broadcast without data body", async () => {
      vi.mocked(pluginUIClient.showPanel).mockResolvedValue({
        ok: true,
        data: { panelId: "my-panel", broadcast: true },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/plugins/panels/my-panel/show",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );

      expect(response.status).toBe(200);
      expect(pluginUIClient.showPanel).toHaveBeenCalledWith(
        "install-1",
        "my-panel",
        undefined,
      );
    });

    it("should return 403 when not a server member", async () => {
      vi.mocked(checkServerMembership).mockResolvedValue({
        ok: false,
        error: { code: "NOT_MEMBER", message: "Not a member" },
      } as any);

      const response = await app.request(
        "/api/v1/servers/server-1/plugins/panels/my-panel/show",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.code).toBe("NOT_MEMBER");
      expect(pluginUIClient.showPanel).not.toHaveBeenCalled();
    });

    it("should return 404 when panel not found on server", async () => {
      const response = await app.request(
        "/api/v1/servers/server-1/plugins/panels/nonexistent/show",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );

      expect(response.status).toBe(404);
      const body = await response.json();
      expect(body.code).toBe("PANEL_NOT_FOUND");
      expect(pluginUIClient.showPanel).not.toHaveBeenCalled();
    });

    it("should return 429 when rate limited", async () => {
      vi.mocked(pluginUIClient.showPanel).mockResolvedValue({
        ok: false,
        error: { code: "RATE_LIMITED", message: "Rate limited" },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/plugins/panels/my-panel/show",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );

      expect(response.status).toBe(429);
      const body = await response.json();
      expect(body.code).toBe("RATE_LIMITED");
    });

    it("should return 400 when data is an array", async () => {
      const response = await app.request(
        "/api/v1/servers/server-1/plugins/panels/my-panel/show",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: [1, 2] }),
        },
      );

      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.code).toBe("INVALID_INPUT");
      expect(pluginUIClient.showPanel).not.toHaveBeenCalled();
    });

    it("should return 500 when panels service unavailable", async () => {
      vi.mocked(pluginUIClient.getServerPanels).mockResolvedValue({
        ok: false,
        error: { code: "SERVICE_UNAVAILABLE", message: "Service down" },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/plugins/panels/my-panel/show",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );

      expect(response.status).toBe(500);
    });
  });
});
