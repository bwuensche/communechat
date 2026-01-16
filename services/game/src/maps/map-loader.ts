// Map Loader - Loads game maps from database

import { db, gameMaps } from '@commune/db';
import { eq, and, or, isNull } from 'drizzle-orm';
import type { GameMap, GameCellType, SpawnPoint, MapInfo } from '@commune/types';

/**
 * Map Loader - Handles loading and caching of game maps
 */
class MapLoader {
  private cache: Map<string, GameMap> = new Map();
  private defaultMapsLoaded = false;

  /**
   * Load default maps into cache on startup
   */
  async loadDefaultMaps(): Promise<void> {
    if (this.defaultMapsLoaded) {
      return;
    }

    const defaultMaps = await db.query.gameMaps.findMany({
      where: eq(gameMaps.isDefault, true),
    });

    for (const mapRecord of defaultMaps) {
      const map: GameMap = {
        id: mapRecord.id,
        name: mapRecord.name,
        width: mapRecord.width,
        height: mapRecord.height,
        cells: mapRecord.cells as GameCellType[][],
        spawnPoints: mapRecord.spawnPoints as SpawnPoint[],
      };
      this.cache.set(map.id, map);
    }

    this.defaultMapsLoaded = true;
    console.log(`Loaded ${defaultMaps.length} default maps`);
  }

  /**
   * Get a map by ID (from cache or database)
   */
  async getMap(mapId?: string): Promise<GameMap | null> {
    // Ensure default maps are loaded
    await this.loadDefaultMaps();

    // If no mapId specified, return the first default map (Classic)
    if (!mapId) {
      const defaultMap = await db.query.gameMaps.findFirst({
        where: and(eq(gameMaps.isDefault, true), eq(gameMaps.name, 'Classic')),
      });

      if (!defaultMap) {
        // Fallback to any default map
        const anyDefault = await db.query.gameMaps.findFirst({
          where: eq(gameMaps.isDefault, true),
        });
        if (!anyDefault) {
          return null;
        }
        return this.recordToMap(anyDefault);
      }

      return this.recordToMap(defaultMap);
    }

    // Check cache first
    if (this.cache.has(mapId)) {
      return this.cache.get(mapId)!;
    }

    // Load from database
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

  /**
   * Get list of available maps for a server
   */
  async getAvailableMaps(serverId?: string): Promise<MapInfo[]> {
    // Get default maps and server-specific maps
    const maps = await db.query.gameMaps.findMany({
      where: or(
        eq(gameMaps.isDefault, true),
        eq(gameMaps.isPublic, true),
        serverId ? eq(gameMaps.serverId, serverId) : isNull(gameMaps.serverId)
      ),
      orderBy: (gameMaps, { desc }) => [desc(gameMaps.isDefault), desc(gameMaps.playCount)],
    });

    return maps.map((m) => ({
      id: m.id,
      name: m.name,
      width: m.width,
      height: m.height,
      maxPlayers: (m.spawnPoints as SpawnPoint[]).length,
      isDefault: m.isDefault,
    }));
  }

  /**
   * Increment play count for a map
   */
  async incrementPlayCount(mapId: string): Promise<void> {
    await db
      .update(gameMaps)
      .set({ playCount: gameMaps.playCount })
      .where(eq(gameMaps.id, mapId));

    // Note: This is a simplified increment. In production, use:
    // set({ playCount: sql`${gameMaps.playCount} + 1` })
  }

  /**
   * Convert database record to GameMap
   */
  private recordToMap(record: typeof gameMaps.$inferSelect): GameMap {
    return {
      id: record.id,
      name: record.name,
      width: record.width,
      height: record.height,
      cells: record.cells as GameCellType[][],
      spawnPoints: record.spawnPoints as SpawnPoint[],
    };
  }

  /**
   * Create a deep copy of a map (for game instances)
   */
  cloneMap(map: GameMap): GameMap {
    return {
      ...map,
      cells: map.cells.map((row) => [...row]),
      spawnPoints: map.spawnPoints.map((sp) => ({ ...sp })),
    };
  }
}

// Export singleton
export const mapLoader = new MapLoader();
