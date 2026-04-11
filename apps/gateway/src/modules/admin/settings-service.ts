import { db, platformSettings } from "@commune/db";
import { eq } from "drizzle-orm";
import { getRedis } from "@commune/utils/redis";
import {
  type PlatformSettings,
  DEFAULT_PLATFORM_SETTINGS,
} from "@commune/types";

const CACHE_KEY = "platform:settings";
const CACHE_TTL = 60;

export async function getPlatformSettings(): Promise<PlatformSettings> {
  const redis = getRedis();
  const cached = await redis.get(CACHE_KEY);

  if (cached) {
    try {
      return { ...DEFAULT_PLATFORM_SETTINGS, ...JSON.parse(cached) };
    } catch {
      // Fall through to DB on parse error.
    }
  }

  const row = await db.query.platformSettings.findFirst({
    where: eq(platformSettings.id, "global"),
  });

  const settings = (row?.settings as PlatformSettings) || {};

  await redis.set(CACHE_KEY, JSON.stringify(settings), "EX", CACHE_TTL);

  return { ...DEFAULT_PLATFORM_SETTINGS, ...settings };
}
