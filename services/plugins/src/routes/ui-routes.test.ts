// UI Routes tests - showPanel endpoint

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { uiRoutes } from "./ui-routes";

// Mock dependencies
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
  },
  pluginCommands: {},
  installedPlugins: {},
  eq: vi.fn(),
  and: vi.fn(),
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(),
  and: vi.fn(),
}));

const mockShowPanel = vi.fn();
const mockGetIsolateManager = vi.fn(() => ({
  showPanel: mockShowPanel,
}));

vi.mock("../lib/sandbox/isolate-manager", () => ({
  getIsolateManager: () => mockGetIsolateManager(),
}));

describe("UI Routes - showPanel", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/ui", uiRoutes);
  });

  describe("POST /ui/panels/:installedPluginId/:panelId/show", () => {
    it("should broadcast panel successfully", async () => {
      mockShowPanel.mockResolvedValue({ ok: true });

      const response = await app.request("/ui/panels/install-1/my-panel/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: { key: "value" } }),
      });

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual({
        ok: true,
        data: { panelId: "my-panel", broadcast: true },
      });
      expect(mockShowPanel).toHaveBeenCalledWith("install-1", "my-panel", {
        key: "value",
      });
    });

    it("should broadcast without data", async () => {
      mockShowPanel.mockResolvedValue({ ok: true });

      const response = await app.request("/ui/panels/install-1/my-panel/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(200);
      expect(mockShowPanel).toHaveBeenCalledWith(
        "install-1",
        "my-panel",
        undefined,
      );
    });

    it("should return 404 when panel not found", async () => {
      mockShowPanel.mockResolvedValue({
        ok: false,
        error: { code: "NOT_FOUND", message: "Panel 'bad' not found" },
      });

      const response = await app.request("/ui/panels/install-1/bad/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(404);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("should return 429 when rate limited", async () => {
      mockShowPanel.mockResolvedValue({
        ok: false,
        error: {
          code: "RATE_LIMITED",
          message: "Rate limited: max 30 calls per 60s",
        },
      });

      const response = await app.request("/ui/panels/install-1/my-panel/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(429);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("RATE_LIMITED");
    });

    it("should return 400 when data is an array", async () => {
      const response = await app.request("/ui/panels/install-1/my-panel/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: [1, 2, 3] }),
      });

      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("INVALID_INPUT");
      expect(mockShowPanel).not.toHaveBeenCalled();
    });

    it("should return 400 when data is null", async () => {
      const response = await app.request("/ui/panels/install-1/my-panel/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: null }),
      });

      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("INVALID_INPUT");
      expect(mockShowPanel).not.toHaveBeenCalled();
    });
  });
});
