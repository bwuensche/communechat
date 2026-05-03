// F066: Per-artifact coordinator election in Redis.
//
// CRDT replicas converge on every gateway, but a few side effects must run
// exactly once per artifact:
//   * archiving Yjs ops to a Redis stream
//   * refreshing the live snapshot in Redis
//   * scheduling the 60s idle Postgres snapshot
//
// We elect a single coordinator gateway per artifact via `SET NX EX` on
// `wb:{artifactId}:coord`, refreshed every 10s. If the holder fails to
// refresh, the key auto-expires and any other gateway with subscribers
// races to take over. CAS scripts ensure the holder identity is checked
// atomically — modeled on `artifact-lock-redis.ts`.

import { getRedis } from "@commune/utils/redis";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "whiteboard", "coordinator"]);

export const COORD_TTL_SECONDS = 30;
export const COORD_REFRESH_INTERVAL_MS = 10_000;

export function coordKey(artifactId: string): string {
  return `wb:${artifactId}:coord`;
}

export type ElectOutcome =
  | { status: "elected"; gatewayId: string }
  | { status: "already_held"; holderGatewayId: string };

export type RefreshOutcome =
  | { status: "refreshed" }
  | { status: "lost"; holderGatewayId: string | null };

export type ReleaseOutcome = { status: "released" } | { status: "not_holder" };

// Try to elect this gateway as coordinator. SET NX with TTL.
//   KEYS[1] = coord key
//   ARGV[1] = gatewayId
//   ARGV[2] = ttlSeconds
//   returns ["elected", gatewayId] or ["already_held", currentHolder]
const ELECT_LUA = `
local key = KEYS[1]
local gw = ARGV[1]
local ttl = tonumber(ARGV[2])
if redis.call('SET', key, gw, 'NX', 'EX', ttl) then
  return {'elected', gw}
end
local current = redis.call('GET', key) or ''
return {'already_held', current}
`;

// Refresh the TTL only if we're still the holder. CAS on identity.
//   KEYS[1] = coord key
//   ARGV[1] = gatewayId
//   ARGV[2] = ttlSeconds
//   returns ["refreshed"] or ["lost", currentHolder]
const REFRESH_LUA = `
local key = KEYS[1]
local gw = ARGV[1]
local ttl = tonumber(ARGV[2])
local current = redis.call('GET', key)
if current == gw then
  redis.call('EXPIRE', key, ttl)
  return {'refreshed', gw}
end
return {'lost', current or ''}
`;

// Release the coordinator key only if we hold it.
//   KEYS[1] = coord key
//   ARGV[1] = gatewayId
//   returns ["released"] or ["not_holder"]
const RELEASE_LUA = `
local key = KEYS[1]
local gw = ARGV[1]
local current = redis.call('GET', key)
if current == gw then
  redis.call('DEL', key)
  return {'released'}
end
return {'not_holder'}
`;

export async function electCoordinator(
  artifactId: string,
  gatewayId: string,
): Promise<ElectOutcome> {
  const redis = getRedis();
  try {
    const result = (await redis.eval(
      ELECT_LUA,
      1,
      coordKey(artifactId),
      gatewayId,
      String(COORD_TTL_SECONDS),
    )) as [string, string];
    if (result[0] === "elected") {
      return { status: "elected", gatewayId };
    }
    return { status: "already_held", holderGatewayId: result[1] };
  } catch (error) {
    log.error("Coordinator elect failed", { error, artifactId, gatewayId });
    throw error;
  }
}

export async function refreshCoordinator(
  artifactId: string,
  gatewayId: string,
): Promise<RefreshOutcome> {
  const redis = getRedis();
  try {
    const result = (await redis.eval(
      REFRESH_LUA,
      1,
      coordKey(artifactId),
      gatewayId,
      String(COORD_TTL_SECONDS),
    )) as [string, string];
    if (result[0] === "refreshed") return { status: "refreshed" };
    return { status: "lost", holderGatewayId: result[1] || null };
  } catch (error) {
    log.error("Coordinator refresh failed", { error, artifactId, gatewayId });
    return { status: "lost", holderGatewayId: null };
  }
}

export async function releaseCoordinator(
  artifactId: string,
  gatewayId: string,
): Promise<ReleaseOutcome> {
  const redis = getRedis();
  try {
    const result = (await redis.eval(
      RELEASE_LUA,
      1,
      coordKey(artifactId),
      gatewayId,
    )) as [string];
    return result[0] === "released"
      ? { status: "released" }
      : { status: "not_holder" };
  } catch (error) {
    log.error("Coordinator release failed", { error, artifactId, gatewayId });
    return { status: "not_holder" };
  }
}

export async function peekCoordinator(
  artifactId: string,
): Promise<string | null> {
  const redis = getRedis();
  try {
    const v = await redis.get(coordKey(artifactId));
    return v ?? null;
  } catch (error) {
    log.error("Coordinator peek failed", { error, artifactId });
    return null;
  }
}
