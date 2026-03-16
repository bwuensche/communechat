/**
 * Deep health check endpoints for the gateway.
 *
 * Provides two health check endpoints:
 * - GET /health/live  — Basic liveness (is the process running?)
 * - GET /health/ready — Readiness (are dependencies healthy?)
 *
 * The readiness check verifies:
 * - PostgreSQL connectivity (SELECT 1)
 * - Redis connectivity (PING)
 * - S3/SeaweedFS connectivity (HeadBucket)
 *
 * Response format:
 * ```json
 * {
 *   "status": "healthy" | "degraded" | "unhealthy",
 *   "checks": {
 *     "postgres": { "status": "up", "latencyMs": 2 },
 *     "redis": { "status": "up", "latencyMs": 1 },
 *     "s3": { "status": "up", "latencyMs": 5 }
 *   },
 *   "uptime": 12345
 * }
 * ```
 */

import { Hono } from "hono";
import { db, sql } from "@commune/db";
import { getRedis } from "@commune/utils/redis";
import { S3Client, HeadBucketCommand } from "@aws-sdk/client-s3";
import { markPublic } from "./auth-gate";
import { isShuttingDown } from "./graceful-shutdown";
import { log } from "./logger";

interface CheckResult {
  status: "up" | "down";
  latencyMs: number;
  error?: string;
}

/** Check PostgreSQL connectivity */
async function checkPostgres(): Promise<CheckResult> {
  const start = performance.now();
  try {
    await db.execute(sql`SELECT 1`);
    return { status: "up", latencyMs: Math.round(performance.now() - start) };
  } catch (err) {
    return {
      status: "down",
      latencyMs: Math.round(performance.now() - start),
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

/** Check Redis connectivity */
async function checkRedis(): Promise<CheckResult> {
  const start = performance.now();
  try {
    const redis = getRedis();
    const result = await redis.ping();
    if (result !== "PONG") {
      return {
        status: "down",
        latencyMs: Math.round(performance.now() - start),
        error: `Unexpected PING response: ${result}`,
      };
    }
    return { status: "up", latencyMs: Math.round(performance.now() - start) };
  } catch (err) {
    return {
      status: "down",
      latencyMs: Math.round(performance.now() - start),
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

/** Check S3/SeaweedFS connectivity */
async function checkS3(): Promise<CheckResult> {
  const start = performance.now();
  try {
    const s3Client = new S3Client({
      endpoint: process.env.S3_ENDPOINT || "http://127.0.0.1:8333",
      region: process.env.S3_REGION || "us-east-1",
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY || "commune",
        secretAccessKey: process.env.S3_SECRET_KEY || "commune123",
      },
      forcePathStyle: true,
    });

    const bucket = process.env.S3_BUCKET_FILES || "commune-files";
    await s3Client.send(new HeadBucketCommand({ Bucket: bucket }));
    s3Client.destroy();

    return { status: "up", latencyMs: Math.round(performance.now() - start) };
  } catch (err) {
    return {
      status: "down",
      latencyMs: Math.round(performance.now() - start),
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

const startTime = Date.now();

/** Health check routes */
export const healthRoutes = new Hono()
  /** Liveness probe: is the process running? */
  .get("/health/live", markPublic(), (c) => {
    if (isShuttingDown()) {
      return c.json({ status: "shutting_down" }, 503);
    }
    return c.json({ status: "ok" });
  })
  /** Readiness probe: are all dependencies healthy? */
  .get("/health/ready", markPublic(), async (c) => {
    if (isShuttingDown()) {
      return c.json({ status: "shutting_down" }, 503);
    }

    const [postgres, redis, s3] = await Promise.all([
      checkPostgres(),
      checkRedis(),
      checkS3(),
    ]);

    const checks = { postgres, redis, s3 };
    const allUp = Object.values(checks).every((ch) => ch.status === "up");
    const allDown = Object.values(checks).every((ch) => ch.status === "down");

    const status = allUp ? "healthy" : allDown ? "unhealthy" : "degraded";
    const httpStatus = allUp ? 200 : 503;

    if (status !== "healthy") {
      log.warn({ checks, status }, "Health check degraded");
    }

    return c.json(
      {
        status,
        checks,
        uptime: Math.round((Date.now() - startTime) / 1000),
      },
      httpStatus,
    );
  })
  /** Legacy health endpoint (backward compatible) */
  .get("/health", markPublic(), async (c) => {
    if (isShuttingDown()) {
      return c.json({ status: "shutting_down" }, 503);
    }

    // Quick check: just PostgreSQL and Redis (most critical)
    const [postgres, redis] = await Promise.all([
      checkPostgres(),
      checkRedis(),
    ]);

    const ok = postgres.status === "up" && redis.status === "up";

    return c.json(
      {
        status: ok ? "ok" : "degraded",
        checks: { postgres, redis },
      },
      ok ? 200 : 503,
    );
  });
