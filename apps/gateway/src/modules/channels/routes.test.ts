// Channel routes tests
// Tests that channel/category CRUD operations publish real-time events

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { channelRoutes } from "./routes";

// Mock dependencies
vi.mock("@commune/utils", () => ({
  createCategorySchema: {
    parse: (data: unknown) => data,
  },
  updateCategorySchema: {
    parse: (data: unknown) => data,
  },
  createChannelSchema: {
    parse: (data: unknown) => data,
  },
  updateChannelSchema: {
    parse: (data: unknown) => data,
  },
  reorderChannelsSchema: {
    parse: (data: unknown) => data,
  },
}));

vi.mock("@hono/zod-validator", () => ({
  zValidator: (target: string) => {
    return async (c: any, next: any) => {
      // Parse the request body and store it so c.req.valid(target) works
      if (target === "json") {
        const body = await c.req.json();
        c.req.addValidatedData(target, body);
      }
      return next();
    };
  },
}));

vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c: any, next: any) => {
    c.set("userId", "test-user-id");
    return next();
  }),
  requireScope: vi.fn(() => (c: any, next: any) => next()),
}));

vi.mock("./service", () => ({
  createChannel: vi.fn(),
  updateChannel: vi.fn(),
  deleteChannel: vi.fn(),
  getChannel: vi.fn(),
  getServerChannels: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
  reorderChannels: vi.fn(),
  getChannelInfo: vi.fn(),
}));

vi.mock("./override-service", () => ({
  getChannelOverrides: vi.fn(),
  setChannelOverride: vi.fn(),
  deleteChannelOverride: vi.fn(),
}));

vi.mock("../../platform/pubsub", () => ({
  publishChannelCrudEvent: vi.fn().mockResolvedValue(undefined),
  // F061: publishWithRetry wraps the inner publish call. In tests we pass
  // through to the inner function and surface its resolved value so mock
  // assertions on publishChannelCrudEvent continue to work unchanged.
  publishWithRetry: vi.fn(async (publish: () => Promise<unknown>) => {
    try {
      return await publish();
    } catch {
      return null;
    }
  }),
}));

import * as channelService from "./service";
import { publishChannelCrudEvent } from "../../platform/pubsub";

describe("Channel Routes - Event Publishing", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1", channelRoutes);
  });

  describe("POST /api/v1/servers/:serverId/categories", () => {
    it("should publish category:create event on success", async () => {
      // createdAt is a string because chatClient returns JSON-deserialized data
      const mockCategory = {
        id: "cat-1",
        serverId: "server-1",
        name: "New Category",
        position: 0,
        createdAt: "2024-01-01T00:00:00.000Z",
      } as any;

      vi.mocked(channelService.createCategory).mockResolvedValue({
        ok: true,
        value: mockCategory,
      });

      const response = await app.request(
        "/api/v1/servers/server-1/categories",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "New Category" }),
        },
      );

      expect(response.status).toBe(201);
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "category:create",
        serverId: "server-1",
        categoryId: "cat-1",
        name: "New Category",
        position: 0,
        createdAt: expect.any(String),
      });
    });

    it("should not publish event on failure", async () => {
      vi.mocked(channelService.createCategory).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "No permission" },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/categories",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "New Category" }),
        },
      );

      expect(response.status).toBe(403);
      expect(publishChannelCrudEvent).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/v1/servers/:serverId/channels", () => {
    it("should publish channel:create event on success", async () => {
      // createdAt is a string because chatClient returns JSON-deserialized data
      const mockChannel = {
        id: "ch-1",
        serverId: "server-1",
        name: "general",
        type: "text" as const,
        categoryId: "cat-1",
        topic: "General chat",
        position: 0,
        createdAt: "2024-01-01T00:00:00.000Z",
      } as any;

      vi.mocked(channelService.createChannel).mockResolvedValue({
        ok: true,
        value: mockChannel,
      });

      const response = await app.request("/api/v1/servers/server-1/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "general",
          type: "text",
          categoryId: "cat-1",
        }),
      });

      expect(response.status).toBe(201);
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "channel:create",
        serverId: "server-1",
        channelId: "ch-1",
        name: "general",
        channelType: "text",
        categoryId: "cat-1",
        topic: "General chat",
        position: 0,
        createdAt: expect.any(String),
      });
    });

    it("should handle createdAt as string from JSON-deserialized response", async () => {
      // Regression: chatClient returns JSON where dates are strings, not Date objects.
      // Calling .toISOString() on a string crashes at runtime.
      const mockChannel = {
        id: "ch-2",
        serverId: "server-1",
        name: "bugs",
        type: "text" as const,
        categoryId: null,
        topic: null,
        position: 1,
        createdAt: "2024-06-15T12:30:00.000Z",
      } as any;

      vi.mocked(channelService.createChannel).mockResolvedValue({
        ok: true,
        value: mockChannel,
      });

      const response = await app.request("/api/v1/servers/server-1/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "bugs", type: "text" }),
      });

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        channel: { createdAt: string };
      };
      expect(body.channel).toBeDefined();
      expect(body.channel.createdAt).toBe("2024-06-15T12:30:00.000Z");
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "channel:create",
        serverId: "server-1",
        channelId: "ch-2",
        name: "bugs",
        channelType: "text",
        categoryId: null,
        topic: null,
        position: 1,
        createdAt: "2024-06-15T12:30:00.000Z",
      });
    });
  });

  describe("PATCH /api/v1/categories/:categoryId", () => {
    it("should publish category:update event on success", async () => {
      const mockCategory = {
        id: "cat-1",
        serverId: "server-1",
        name: "Updated Name",
        position: 2,
        createdAt: "2024-01-01T00:00:00.000Z",
      } as any;

      vi.mocked(channelService.updateCategory).mockResolvedValue({
        ok: true,
        value: mockCategory,
      });

      const response = await app.request("/api/v1/categories/cat-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Updated Name" }),
      });

      expect(response.status).toBe(200);
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "category:update",
        serverId: "server-1",
        categoryId: "cat-1",
        name: "Updated Name",
        position: 2,
      });
    });
  });

  describe("DELETE /api/v1/categories/:categoryId", () => {
    it("should publish category:delete event on success", async () => {
      vi.mocked(channelService.deleteCategory).mockResolvedValue({
        ok: true,
        value: { serverId: "server-1" },
      });

      const response = await app.request("/api/v1/categories/cat-1", {
        method: "DELETE",
      });

      expect(response.status).toBe(200);
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "category:delete",
        serverId: "server-1",
        categoryId: "cat-1",
      });
    });
  });

  describe("PATCH /api/v1/servers/:serverId/channels/positions", () => {
    it("should publish channels:reorder event on success", async () => {
      vi.mocked(channelService.reorderChannels).mockResolvedValue({
        ok: true,
        value: undefined,
      });

      const positions = [
        { id: "ch-1", position: 1 },
        { id: "ch-2", position: 0, categoryId: "cat-1" },
      ];

      const response = await app.request(
        "/api/v1/servers/server-1/channels/positions",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channels: positions }),
        },
      );

      expect(response.status).toBe(200);
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "channels:reorder",
        serverId: "server-1",
        positions,
      });
    });

    it("should not publish event on failure", async () => {
      vi.mocked(channelService.reorderChannels).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "No permission" },
      });

      const response = await app.request(
        "/api/v1/servers/server-1/channels/positions",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channels: [{ id: "ch-1", position: 0 }] }),
        },
      );

      expect(response.status).toBe(403);
      expect(publishChannelCrudEvent).not.toHaveBeenCalled();
    });
  });

  describe("PATCH /api/v1/channels/:channelId", () => {
    it("should publish channel:update event on success", async () => {
      const mockChannel = {
        id: "ch-1",
        serverId: "server-1",
        name: "renamed",
        type: "text" as const,
        categoryId: null,
        topic: "New topic",
        position: 1,
        createdAt: "2024-01-01T00:00:00.000Z",
      } as any;

      vi.mocked(channelService.updateChannel).mockResolvedValue({
        ok: true,
        value: mockChannel,
      });

      const response = await app.request("/api/v1/channels/ch-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "renamed", topic: "New topic" }),
      });

      expect(response.status).toBe(200);
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "channel:update",
        serverId: "server-1",
        channelId: "ch-1",
        name: "renamed",
        channelType: "text",
        categoryId: null,
        topic: "New topic",
        position: 1,
      });
    });
  });

  describe("DELETE /api/v1/channels/:channelId", () => {
    it("should publish channel:delete event on success", async () => {
      vi.mocked(channelService.deleteChannel).mockResolvedValue({
        ok: true,
        value: { serverId: "server-1" },
      });

      const response = await app.request("/api/v1/channels/ch-1", {
        method: "DELETE",
      });

      expect(response.status).toBe(200);
      expect(publishChannelCrudEvent).toHaveBeenCalledWith("server-1", {
        type: "channel:delete",
        serverId: "server-1",
        channelId: "ch-1",
      });
    });

    it("should not publish event when deletion fails", async () => {
      vi.mocked(channelService.deleteChannel).mockResolvedValue({
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Not found" },
      });

      const response = await app.request("/api/v1/channels/ch-invalid", {
        method: "DELETE",
      });

      expect(response.status).toBe(404);
      expect(publishChannelCrudEvent).not.toHaveBeenCalled();
    });
  });
});
