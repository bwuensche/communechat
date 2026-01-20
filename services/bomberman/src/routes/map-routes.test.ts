// Map routes tests for Game Service
// Tests public API for browsing game maps

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { createTestMap } from "../test-utils";

// Mock the map loader
vi.mock("../maps/map-loader", () => ({
  mapLoader: {
    getAvailableMaps: vi.fn(),
    getMap: vi.fn(),
  },
}));

import { mapLoader } from "../maps/map-loader";

// Recreate the routes for testing
const createTestApp = () => {
  const app = new Hono();

  app.get("/maps", async (c) => {
    const serverId = c.req.query("serverId");
    try {
      const maps = await mapLoader.getAvailableMaps(serverId);
      return c.json({ ok: true, maps });
    } catch (error) {
      console.error("Error listing maps:", error);
      return c.json({ ok: false, error: "Failed to list maps" }, 500);
    }
  });

  app.get("/maps/:id", async (c) => {
    const mapId = c.req.param("id");
    try {
      const map = await mapLoader.getMap(mapId);
      if (!map) {
        return c.json({ ok: false, error: "Map not found" }, 404);
      }
      return c.json({ ok: true, map });
    } catch (error) {
      console.error("Error getting map:", error);
      return c.json({ ok: false, error: "Failed to get map" }, 500);
    }
  });

  return app;
};

describe("Map Routes", () => {
  let app: Hono;

  const mockMapInfo = [
    {
      id: "map-1",
      name: "Classic",
      width: 15,
      height: 13,
      maxPlayers: 4,
      isDefault: true,
    },
    {
      id: "map-2",
      name: "Arena",
      width: 11,
      height: 11,
      maxPlayers: 8,
      isDefault: true,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    app = createTestApp();
  });

  describe("GET /maps", () => {
    it("should return list of available maps", async () => {
      (mapLoader.getAvailableMaps as any).mockResolvedValue(mockMapInfo);

      const res = await app.request("/maps");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.maps).toHaveLength(2);
      expect(json.maps[0].name).toBe("Classic");
    });

    it("should filter by serverId if provided", async () => {
      (mapLoader.getAvailableMaps as any).mockResolvedValue([mockMapInfo[0]]);

      const res = await app.request("/maps?serverId=server-1");

      expect(res.status).toBe(200);
      expect(mapLoader.getAvailableMaps).toHaveBeenCalledWith("server-1");
    });

    it("should return empty array if no maps", async () => {
      (mapLoader.getAvailableMaps as any).mockResolvedValue([]);

      const res = await app.request("/maps");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.maps).toHaveLength(0);
    });

    it("should return 500 on error", async () => {
      (mapLoader.getAvailableMaps as any).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await app.request("/maps");

      expect(res.status).toBe(500);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(false);
    });
  });

  describe("GET /maps/:id", () => {
    it("should return map details", async () => {
      const testMap = createTestMap({ id: "map-1", name: "Classic" });
      (mapLoader.getMap as any).mockResolvedValue(testMap);

      const res = await app.request("/maps/map-1");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.map.id).toBe("map-1");
      expect(json.map.name).toBe("Classic");
    });

    it("should return 404 for non-existent map", async () => {
      (mapLoader.getMap as any).mockResolvedValue(null);

      const res = await app.request("/maps/non-existent");

      expect(res.status).toBe(404);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(false);
      expect(json.error).toContain("not found");
    });

    it("should return 500 on error", async () => {
      (mapLoader.getMap as any).mockRejectedValue(new Error("DB error"));

      const res = await app.request("/maps/map-1");

      expect(res.status).toBe(500);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(false);
    });

    it("should return full map structure", async () => {
      const testMap = createTestMap({ id: "map-1" });
      (mapLoader.getMap as any).mockResolvedValue(testMap);

      const res = await app.request("/maps/map-1");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.map).toHaveProperty("id");
      expect(json.map).toHaveProperty("name");
      expect(json.map).toHaveProperty("width");
      expect(json.map).toHaveProperty("height");
      expect(json.map).toHaveProperty("cells");
      expect(json.map).toHaveProperty("spawnPoints");
    });
  });
});
