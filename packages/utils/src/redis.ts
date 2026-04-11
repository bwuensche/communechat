// Redis client wrapper using ioredis

import Redis from "ioredis";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "redis"]);

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";

// Singleton Redis client
let redisClient: Redis | null = null;

export function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy(times) {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
    });

    redisClient.on("error", (error) => {
      log.error("Redis connection error", { error });
    });

    redisClient.on("connect", () => {
      log.info("Connected to Redis");
    });
  }

  return redisClient;
}

// Close the Redis connection (for graceful shutdown)
export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
  }
}

// Re-export Redis type for consumers
export { Redis };
