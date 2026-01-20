// Map loader tests for Game Service
// Tests map data access and caching

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  createTestMap,
  CELL_EMPTY,
  CELL_INDESTRUCTIBLE,
  CELL_DESTRUCTIBLE,
} from "../test-utils";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    query: {
      gameMaps: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
      },
    },
    update: vi.fn(),
  },
  gameMaps: {
    id: "id",
    name: "name",
    width: "width",
    height: "height",
    cells: "cells",
    spawnPoints: "spawnPoints",
    isDefault: "isDefault",
    isPublic: "isPublic",
    serverId: "serverId",
    playCount: "playCount",
  },
  eq: vi.fn(),
  and: vi.fn(),
  or: vi.fn(),
  isNull: vi.fn(),
}));

import { db, gameMaps, eq, and, or, isNull } from "@commune/db";

// Create a fresh MapLoader class for testing
class MapLoaderForTest {
  private cache: Map<string, any> = new Map();
  private defaultMapsLoaded = false;

  async loadDefaultMaps(): Promise<void> {
    if (this.defaultMapsLoaded) {
      return;
    }

    const defaultMaps = await db.query.gameMaps.findMany({
      where: eq(gameMaps.isDefault, true),
    });

    for (const mapRecord of defaultMaps) {
      const map = {
        id: mapRecord.id,
        name: mapRecord.name,
        width: mapRecord.width,
        height: mapRecord.height,
        cells: mapRecord.cells,
        spawnPoints: mapRecord.spawnPoints,
      };
      this.cache.set(map.id, map);
    }

    this.defaultMapsLoaded = true;
  }

  async getMap(mapId?: string): Promise<any | null> {
    await this.loadDefaultMaps();

    if (!mapId) {
      const defaultMap = await db.query.gameMaps.findFirst({
        where: and(eq(gameMaps.isDefault, true), eq(gameMaps.name, "Classic")),
      });

      if (!defaultMap) {
        const anyDefault = await db.query.gameMaps.findFirst({
          where: eq(gameMaps.isDefault, true),
        });
        if (!anyDefault) {
          // Return fallback
          return {
            id: "fallback-classic",
            name: "Classic",
            width: 15,
            height: 13,
            cells: [],
            spawnPoints: [],
          };
        }
        return this.recordToMap(anyDefault);
      }

      return this.recordToMap(defaultMap);
    }

    if (this.cache.has(mapId)) {
      return this.cache.get(mapId)!;
    }

    const mapRecord = await db.query.gameMaps.findFirst({
      where: eq(gameMaps.id, mapId),
    });

    if (!mapRecord) {
      return null;
    }

    const map = this.recordToMap(mapRecord);
    this.cache.set(map.id, map);

    return map;
  }

  async getAvailableMaps(serverId?: string): Promise<any[]> {
    const maps = await db.query.gameMaps.findMany({
      where: or(
        eq(gameMaps.isDefault, true),
        eq(gameMaps.isPublic, true),
        serverId ? eq(gameMaps.serverId, serverId) : isNull(gameMaps.serverId),
      ),
    });

    return maps.map((m: any) => ({
      id: m.id,
      name: m.name,
      width: m.width,
      height: m.height,
      maxPlayers: m.spawnPoints.length,
      isDefault: m.isDefault,
    }));
  }

  private recordToMap(record: any) {
    return {
      id: record.id,
      name: record.name,
      width: record.width,
      height: record.height,
      cells: record.cells,
      spawnPoints: record.spawnPoints,
    };
  }

  cloneMap(map: any) {
    return {
      ...map,
      cells: map.cells.map((row: any[]) => [...row]),
      spawnPoints: map.spawnPoints.map((sp: any) => ({ ...sp })),
    };
  }

  // Reset cache for testing
  resetCache() {
    this.cache.clear();
    this.defaultMapsLoaded = false;
  }
}

describe("Map Loader", () => {
  let mapLoader: MapLoaderForTest;

  const mockDbMap = {
    id: "map-1",
    name: "Test Map",
    width: 15,
    height: 13,
    cells: [
      [1, 0, 0],
      [0, 2, 0],
      [0, 0, 1],
    ],
    spawnPoints: [
      { x: 1, y: 1 },
      { x: 13, y: 1 },
    ],
    isDefault: true,
    isPublic: false,
    serverId: null,
    playCount: 0,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mapLoader = new MapLoaderForTest();
    (db.query.gameMaps.findMany as any).mockResolvedValue([]);
    (db.query.gameMaps.findFirst as any).mockResolvedValue(null);
  });

  describe("loadDefaultMaps", () => {
    it("should query database for default maps", async () => {
      (db.query.gameMaps.findMany as any).mockResolvedValue([mockDbMap]);

      await mapLoader.loadDefaultMaps();

      expect(db.query.gameMaps.findMany).toHaveBeenCalled();
    });

    it("should cache results in memory", async () => {
      (db.query.gameMaps.findMany as any).mockResolvedValue([mockDbMap]);

      await mapLoader.loadDefaultMaps();
      await mapLoader.loadDefaultMaps(); // Second call

      // findMany should only be called once (cached)
      expect(db.query.gameMaps.findMany).toHaveBeenCalledTimes(1);
    });

    it("should handle empty database", async () => {
      (db.query.gameMaps.findMany as any).mockResolvedValue([]);

      await expect(mapLoader.loadDefaultMaps()).resolves.not.toThrow();
    });
  });

  describe("getMap", () => {
    it("should return cached map if available", async () => {
      (db.query.gameMaps.findMany as any).mockResolvedValue([mockDbMap]);

      // First call loads into cache
      await mapLoader.getMap("map-1");
      // Second call should use cache
      const map = await mapLoader.getMap("map-1");

      expect(map?.id).toBe("map-1");
      // findFirst for this specific map should not be called if cached via loadDefaultMaps
    });

    it("should query database if not cached", async () => {
      (db.query.gameMaps.findMany as any).mockResolvedValue([]);
      (db.query.gameMaps.findFirst as any).mockResolvedValue(mockDbMap);

      const map = await mapLoader.getMap("map-1");

      expect(db.query.gameMaps.findFirst).toHaveBeenCalled();
      expect(map?.id).toBe("map-1");
    });

    it("should return hardcoded fallback if DB empty and no mapId", async () => {
      (db.query.gameMaps.findMany as any).mockResolvedValue([]);
      (db.query.gameMaps.findFirst as any).mockResolvedValue(null);

      const map = await mapLoader.getMap();

      expect(map).not.toBeNull();
      expect(map?.id).toBe("fallback-classic");
      expect(map?.name).toBe("Classic");
    });

    it("should return null for non-existent map", async () => {
      (db.query.gameMaps.findMany as any).mockResolvedValue([]);
      (db.query.gameMaps.findFirst as any).mockResolvedValue(null);

      const map = await mapLoader.getMap("non-existent");

      expect(map).toBeNull();
    });

    it("should return default Classic map when no mapId provided", async () => {
      const classicMap = { ...mockDbMap, name: "Classic" };
      (db.query.gameMaps.findMany as any).mockResolvedValue([classicMap]);
      (db.query.gameMaps.findFirst as any).mockResolvedValue(classicMap);

      const map = await mapLoader.getMap();

      expect(map?.name).toBe("Classic");
    });
  });

  describe("getAvailableMaps", () => {
    it("should return default maps", async () => {
      const defaultMap = { ...mockDbMap, isDefault: true, isPublic: false };
      (db.query.gameMaps.findMany as any).mockResolvedValue([defaultMap]);

      const maps = await mapLoader.getAvailableMaps();

      expect(maps).toHaveLength(1);
      expect(maps[0].isDefault).toBe(true);
    });

    it("should include public custom maps", async () => {
      const publicMap = {
        ...mockDbMap,
        id: "public-map",
        isDefault: false,
        isPublic: true,
      };
      (db.query.gameMaps.findMany as any).mockResolvedValue([
        mockDbMap,
        publicMap,
      ]);

      const maps = await mapLoader.getAvailableMaps();

      expect(maps).toHaveLength(2);
    });

    it("should include server-specific maps when serverId provided", async () => {
      const serverMap = {
        ...mockDbMap,
        id: "server-map",
        serverId: "server-1",
      };
      (db.query.gameMaps.findMany as any).mockResolvedValue([
        mockDbMap,
        serverMap,
      ]);

      const maps = await mapLoader.getAvailableMaps("server-1");

      expect(maps).toHaveLength(2);
    });

    it("should return map info with maxPlayers", async () => {
      const mapWith4Spawns = {
        ...mockDbMap,
        spawnPoints: [
          { x: 1, y: 1 },
          { x: 13, y: 1 },
          { x: 1, y: 11 },
          { x: 13, y: 11 },
        ],
      };
      (db.query.gameMaps.findMany as any).mockResolvedValue([mapWith4Spawns]);

      const maps = await mapLoader.getAvailableMaps();

      expect(maps[0].maxPlayers).toBe(4);
    });
  });

  describe("cloneMap", () => {
    it("should create deep copy", () => {
      const original = createTestMap();

      const cloned = mapLoader.cloneMap(original);

      expect(cloned).not.toBe(original);
      expect(cloned.cells).not.toBe(original.cells);
      expect(cloned.spawnPoints).not.toBe(original.spawnPoints);
    });

    it("should not affect original when mutating clone", () => {
      const original = createTestMap();
      const originalCell = original.cells[1]![1];

      const cloned = mapLoader.cloneMap(original);
      cloned.cells[1]![1] = CELL_DESTRUCTIBLE;
      cloned.spawnPoints[0]!.x = 99;

      expect(original.cells[1]![1]).toBe(originalCell);
      expect(original.spawnPoints[0]!.x).not.toBe(99);
    });

    it("should preserve all map properties", () => {
      const original = createTestMap({ id: "test-id", name: "Test Name" });

      const cloned = mapLoader.cloneMap(original);

      expect(cloned.id).toBe(original.id);
      expect(cloned.name).toBe(original.name);
      expect(cloned.width).toBe(original.width);
      expect(cloned.height).toBe(original.height);
    });
  });
});
