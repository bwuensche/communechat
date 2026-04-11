// F053: Server Settings Service
// Business logic for per-server settings (screen share, file upload limits, etc.)

import { db, servers } from "@commune/db";
import { getLogger } from "@commune/utils/logger";
import { eq, and, isNull } from "drizzle-orm";
import { getRedis } from "@commune/utils/redis";
import { type Result, ok, err } from "../../platform/result";
import {
  type ServerSettings,
  type ScreenShareQuality,
  DEFAULT_SERVER_SETTINGS,
  capScreenShareQuality,
} from "@commune/types";
import { getPlatformSettings } from "../admin/settings-service";

const log = getLogger(["commune", "gateway", "servers"]);

const CACHE_KEY_PREFIX = "server:settings:";
const CACHE_TTL = 60; // seconds

export type SettingsErrorCode = "NOT_FOUND" | "NOT_OWNER" | "INVALID_SETTINGS";

/**
 * Get merged server settings (DB values + defaults).
 */
export async function getServerSettings(
  serverId: string,
): Promise<Result<ServerSettings, SettingsErrorCode>> {
  try {
    const redis = getRedis();
    const cacheKey = `${CACHE_KEY_PREFIX}${serverId}`;

    // Try cache first
    const cached = await redis.get(cacheKey);
    if (cached) {
      try {
        return ok({ ...DEFAULT_SERVER_SETTINGS, ...JSON.parse(cached) });
      } catch {
        // Fall through to DB on parse error
      }
    }

    const server = await db.query.servers.findFirst({
      where: and(eq(servers.id, serverId), isNull(servers.deletedAt)),
      columns: { settings: true },
    });

    if (!server) {
      return err("NOT_FOUND", "Server not found");
    }

    // Cache the raw settings
    await redis.set(
      cacheKey,
      JSON.stringify(server.settings || {}),
      "EX",
      CACHE_TTL,
    );

    return ok({
      ...DEFAULT_SERVER_SETTINGS,
      ...((server.settings as ServerSettings) || {}),
    });
  } catch (error) {
    log.error("Failed to get server settings", { error });
    return err("NOT_FOUND", "Failed to fetch server settings");
  }
}

/**
 * Update server settings (owner only). Merges patch into existing settings.
 */
export async function updateServerSettings(
  serverId: string,
  userId: string,
  patch: Partial<ServerSettings>,
): Promise<Result<ServerSettings, SettingsErrorCode>> {
  try {
    const server = await db.query.servers.findFirst({
      where: and(eq(servers.id, serverId), isNull(servers.deletedAt)),
      columns: { ownerId: true, settings: true },
    });

    if (!server) {
      return err("NOT_FOUND", "Server not found");
    }

    if (server.ownerId !== userId) {
      return err("NOT_OWNER", "Only the server owner can update settings");
    }

    const current = (server.settings as ServerSettings) || {};
    const updated = { ...current, ...patch };

    await db
      .update(servers)
      .set({ settings: updated, updatedAt: new Date() })
      .where(and(eq(servers.id, serverId), isNull(servers.deletedAt)));

    // Update cache with new value
    const redis = getRedis();
    const cacheKey = `${CACHE_KEY_PREFIX}${serverId}`;
    await redis.set(cacheKey, JSON.stringify(updated), "EX", CACHE_TTL);

    return ok({ ...DEFAULT_SERVER_SETTINGS, ...updated });
  } catch (error) {
    log.error("Failed to update server settings", { error });
    return err("INVALID_SETTINGS", "Failed to update server settings");
  }
}

/**
 * Compute effective screen share quality by capping against server and platform limits.
 */
export async function getEffectiveScreenShareQuality(
  serverId: string,
  requested: ScreenShareQuality,
): Promise<ScreenShareQuality> {
  const [serverResult, platformSettings] = await Promise.all([
    getServerSettings(serverId),
    getPlatformSettings(),
  ]);

  const serverMax = serverResult.ok
    ? serverResult.value.maxScreenShareQuality
    : undefined;
  const platformMax = platformSettings.maxScreenShareQuality;

  return capScreenShareQuality(requested, serverMax, platformMax);
}
