import { db, sql } from "@commune/db";
import { jobLog } from "../platform/logger";
import type { MetricsCounter, MetricsHistogram } from "@commune/gateway-shared";

let jobsCompleted: MetricsCounter | null = null;
let jobsFailed: MetricsCounter | null = null;
let jobsDuration: MetricsHistogram | null = null;
export function setJobMetrics(
  completed: MetricsCounter,
  failed: MetricsCounter,
  duration: MetricsHistogram,
) {
  jobsCompleted = completed;
  jobsFailed = failed;
  jobsDuration = duration;
}

const DEFAULT_MONITOR_INTERVAL_MS = 10 * 60 * 1000;
const DEFAULT_STALE_THRESHOLD_MINUTES = 30;

const monitorEnabled =
  process.env.PERMISSION_PROJECTION_MONITOR_ENABLED !== "false";
const monitorLogHealthy =
  process.env.PERMISSION_PROJECTION_MONITOR_LOG_HEALTHY === "true";
const monitorIntervalMs = parsePositiveInt(
  process.env.PERMISSION_PROJECTION_MONITOR_INTERVAL_MS,
  DEFAULT_MONITOR_INTERVAL_MS,
  "PERMISSION_PROJECTION_MONITOR_INTERVAL_MS",
);
const staleThresholdMinutes = parsePositiveInt(
  process.env.PERMISSION_PROJECTION_STALE_MINUTES,
  DEFAULT_STALE_THRESHOLD_MINUTES,
  "PERMISSION_PROJECTION_STALE_MINUTES",
);

type RawValue = string | number | bigint | null | undefined;

type CountRow = {
  count?: RawValue;
};

type AgeRow = {
  age_minutes?: RawValue;
};

export type PermissionProjectionHealthSnapshot = {
  missingServerRows: number;
  missingChannelRows: number;
  staleServerRows: number;
  staleChannelRows: number;
  oldestServerProjectionMinutes: number;
  oldestChannelProjectionMinutes: number;
  staleThresholdMinutes: number;
  checkedAt: Date;
};

let monitorInterval: ReturnType<typeof setInterval> | null = null;

function parsePositiveInt(
  value: string | undefined,
  fallback: number,
  envKey: string,
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    jobLog.warn("Invalid environment variable, using fallback", {
      envKey,
      value,
      fallback,
    });
    return fallback;
  }
  return parsed;
}

function toNumber(value: RawValue): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "bigint") return Number(value);
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function queryCount(query: ReturnType<typeof sql>): Promise<number> {
  const rows = (await db.execute(query)) as unknown as CountRow[];
  return Math.max(0, Math.floor(toNumber(rows[0]?.count)));
}

async function queryAgeMinutes(query: ReturnType<typeof sql>): Promise<number> {
  const rows = (await db.execute(query)) as unknown as AgeRow[];
  return Math.max(0, toNumber(rows[0]?.age_minutes));
}

export async function collectPermissionProjectionHealthSnapshot(
  thresholdMinutes = staleThresholdMinutes,
): Promise<PermissionProjectionHealthSnapshot> {
  const missingServerRows = await queryCount(sql`
    SELECT COUNT(*)::BIGINT AS count
    FROM members m
    LEFT JOIN member_server_permissions msp
      ON msp.user_id = m.user_id
      AND msp.server_id = m.server_id
    WHERE msp.user_id IS NULL
  `);

  const missingChannelRows = await queryCount(sql`
    WITH override_channels AS (
      SELECT c.id, c.server_id
      FROM channels c
      WHERE EXISTS (
        SELECT 1
        FROM channel_permission_overrides cpo
        WHERE cpo.channel_id = c.id
      )
    ),
    member_counts AS (
      SELECT m.server_id, COUNT(*)::BIGINT AS member_count
      FROM members m
      GROUP BY m.server_id
    ),
    projection_counts AS (
      SELECT mcp.channel_id, COUNT(*)::BIGINT AS projection_count
      FROM member_channel_permissions mcp
      INNER JOIN override_channels oc ON oc.id = mcp.channel_id
      GROUP BY mcp.channel_id
    )
    SELECT COALESCE(
      SUM(
        GREATEST(
          mc.member_count - COALESCE(pc.projection_count, 0::BIGINT),
          0::BIGINT
        )
      ),
      0::BIGINT
    )::BIGINT AS count
    FROM override_channels oc
    INNER JOIN member_counts mc ON mc.server_id = oc.server_id
    LEFT JOIN projection_counts pc ON pc.channel_id = oc.id
  `);

  const staleServerRows = await queryCount(sql`
    SELECT COUNT(*)::BIGINT AS count
    FROM member_server_permissions
    WHERE computed_at < (NOW() - make_interval(mins => ${thresholdMinutes}))
  `);

  const staleChannelRows = await queryCount(sql`
    SELECT COUNT(*)::BIGINT AS count
    FROM member_channel_permissions
    WHERE computed_at < (NOW() - make_interval(mins => ${thresholdMinutes}))
  `);

  const oldestServerProjectionMinutes = await queryAgeMinutes(sql`
    SELECT
      COALESCE(
        EXTRACT(EPOCH FROM (NOW() - MIN(computed_at))) / 60,
        0
      ) AS age_minutes
    FROM member_server_permissions
  `);

  const oldestChannelProjectionMinutes = await queryAgeMinutes(sql`
    SELECT
      COALESCE(
        EXTRACT(EPOCH FROM (NOW() - MIN(computed_at))) / 60,
        0
      ) AS age_minutes
    FROM member_channel_permissions
  `);

  return {
    missingServerRows,
    missingChannelRows,
    staleServerRows,
    staleChannelRows,
    oldestServerProjectionMinutes,
    oldestChannelProjectionMinutes,
    staleThresholdMinutes: thresholdMinutes,
    checkedAt: new Date(),
  };
}

function logProjectionHealth(
  snapshot: PermissionProjectionHealthSnapshot,
): void {
  const {
    missingServerRows,
    missingChannelRows,
    staleServerRows,
    staleChannelRows,
    staleThresholdMinutes: thresholdMinutes,
    oldestServerProjectionMinutes,
    oldestChannelProjectionMinutes,
  } = snapshot;

  if (missingServerRows > 0 || missingChannelRows > 0) {
    jobLog.error("Missing projection rows", {
      missingServerRows,
      missingChannelRows,
    });
  }

  if (staleServerRows > 0 || staleChannelRows > 0) {
    jobLog.warn("Stale projection rows detected", {
      staleServerRows,
      staleChannelRows,
      thresholdMinutes,
      oldestServerProjectionMinutes,
      oldestChannelProjectionMinutes,
    });
    return;
  }

  if (monitorLogHealthy) {
    jobLog.info("Projection health check passed", {
      oldestServerProjectionMinutes,
      oldestChannelProjectionMinutes,
      thresholdMinutes,
    });
  }
}

export async function checkPermissionProjectionHealth(): Promise<PermissionProjectionHealthSnapshot | null> {
  const start = performance.now();
  try {
    const snapshot = await collectPermissionProjectionHealthSnapshot(
      staleThresholdMinutes,
    );
    logProjectionHealth(snapshot);
    jobsCompleted?.inc({ type: "permission_projection" });
    return snapshot;
  } catch (error) {
    jobLog.error("Health check failed", { error });
    jobsFailed?.inc({ type: "permission_projection" });
    return null;
  } finally {
    const duration = (performance.now() - start) / 1000;
    jobsDuration?.observe({ type: "permission_projection" }, duration);
  }
}

export function startPermissionProjectionMonitor(): void {
  if (!monitorEnabled) {
    jobLog.info("Permission projection monitor disabled");
    return;
  }

  if (monitorInterval) {
    jobLog.warn("Permission projection monitor already running");
    return;
  }

  jobLog.info("Starting permission projection monitor", {
    monitorIntervalMs,
    staleThresholdMinutes,
  });

  monitorInterval = setInterval(() => {
    void checkPermissionProjectionHealth();
  }, monitorIntervalMs);

  void checkPermissionProjectionHealth();
}

export function stopPermissionProjectionMonitor(): void {
  if (!monitorInterval) return;
  clearInterval(monitorInterval);
  monitorInterval = null;
  jobLog.info("Stopped permission projection monitor");
}
