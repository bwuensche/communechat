// F053: Platform Settings Service (admin-gateway)
// Business logic for platform-wide settings (global admin configurable)

import { db, platformSettings } from "@commune/db";
import { eq } from "drizzle-orm";
import { getRedis } from "@commune/utils/redis";
import {
  type PlatformSettings,
  DEFAULT_PLATFORM_SETTINGS,
} from "@commune/types";
import { AdminActionType } from "@commune/types/admin";
import { logActivity } from "./service";
import { type Result, ok, err } from "@commune/gateway-shared";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "admin-gateway", "admin"]);

const CACHE_KEY = "platform:settings";
const CACHE_TTL = 60; // seconds

/**
 * Get current platform settings (cached in Redis, falls back to DB).
 * Always returns a fully-populated object by merging with defaults.
 */
export async function getPlatformSettings(): Promise<PlatformSettings> {
  const redis = getRedis();

  // Try cache first
  const cached = await redis.get(CACHE_KEY);
  if (cached) {
    try {
      return { ...DEFAULT_PLATFORM_SETTINGS, ...JSON.parse(cached) };
    } catch {
      // Fall through to DB on parse error
    }
  }

  // Read from DB
  const row = await db.query.platformSettings.findFirst({
    where: eq(platformSettings.id, "global"),
  });

  const settings = (row?.settings as PlatformSettings) || {};

  // Cache it
  await redis.set(CACHE_KEY, JSON.stringify(settings), "EX", CACHE_TTL);

  return { ...DEFAULT_PLATFORM_SETTINGS, ...settings };
}

/**
 * Update platform settings (global admin only). Merges patch into existing settings.
 * Invalidates Redis cache and logs the change.
 */
export async function updatePlatformSettings(
  adminUserId: string,
  patch: Partial<PlatformSettings>,
): Promise<Result<PlatformSettings, string>> {
  try {
    // Read current
    const row = await db.query.platformSettings.findFirst({
      where: eq(platformSettings.id, "global"),
    });

    const current = (row?.settings as PlatformSettings) || {};
    const updated = { ...current, ...patch };

    if (row) {
      // Update existing row
      await db
        .update(platformSettings)
        .set({
          settings: updated,
          updatedBy: adminUserId,
          updatedAt: new Date(),
        })
        .where(eq(platformSettings.id, "global"));
    } else {
      // Insert if no row exists yet
      await db.insert(platformSettings).values({
        id: "global",
        settings: updated,
        updatedBy: adminUserId,
        updatedAt: new Date(),
        createdAt: new Date(),
      });
    }

    // Update cache with new value (avoids cold-cache window)
    const redis = getRedis();
    await redis.set(CACHE_KEY, JSON.stringify(updated), "EX", CACHE_TTL);

    // Log activity (targetId is null — platform settings has no UUID primary key)
    await logActivity(
      adminUserId,
      AdminActionType.SYSTEM_SETTING_CHANGED,
      "platform_settings",
      null,
      { previous: current, updated },
    );

    return ok({ ...DEFAULT_PLATFORM_SETTINGS, ...updated });
  } catch (error) {
    log.error("Failed to update platform settings", { error });
    return err("INTERNAL_ERROR", "Failed to update platform settings");
  }
}
