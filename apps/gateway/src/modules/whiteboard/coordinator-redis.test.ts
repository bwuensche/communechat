// F066: Unit tests for whiteboard coordinator election Lua CAS scripts.
//
// Coverage:
//   • elect: first call elects, second call from same gw is "already_held"
//   • elect: a different gw racing in parallel sees "already_held"
//   • refresh: still-the-holder → "refreshed"
//   • refresh: another gw stole the lease → "lost"
//   • release: holder → "released"
//   • release: not-holder → "not_holder"
//   • peek: returns the current holder
//
// We mock the Redis client with an in-memory map that's enough to satisfy
// the four eval branches the Lua scripts use (SET NX EX, GET, EXPIRE, DEL).

import { describe, it, expect, vi, beforeEach } from "vitest";

interface RedisRecord {
  value: string;
  expiresAt: number | null;
}
const store = new Map<string, RedisRecord>();

function nowMs(): number {
  return Date.now();
}

function get(key: string): string | null {
  const rec = store.get(key);
  if (!rec) return null;
  if (rec.expiresAt !== null && rec.expiresAt <= nowMs()) {
    store.delete(key);
    return null;
  }
  return rec.value;
}

function set(
  key: string,
  value: string,
  opts: { nx?: boolean; ttlSec?: number },
): "OK" | null {
  if (opts.nx && get(key) !== null) return null;
  const expiresAt =
    typeof opts.ttlSec === "number" ? nowMs() + opts.ttlSec * 1000 : null;
  store.set(key, { value, expiresAt });
  return "OK";
}

function expire(key: string, ttlSec: number): number {
  const rec = store.get(key);
  if (!rec) return 0;
  rec.expiresAt = nowMs() + ttlSec * 1000;
  return 1;
}

function del(key: string): number {
  return store.delete(key) ? 1 : 0;
}

const fakeRedis = {
  async eval(script: string, _numKeys: number, key: string, ...rest: string[]) {
    if (script.includes("'NX'")) {
      // ELECT_LUA
      const [gw, ttl] = rest;
      const ok = set(key, gw!, { nx: true, ttlSec: parseInt(ttl!, 10) });
      if (ok) return ["elected", gw];
      return ["already_held", get(key) ?? ""];
    }
    if (script.includes("EXPIRE")) {
      // REFRESH_LUA
      const [gw, ttl] = rest;
      const cur = get(key);
      if (cur === gw) {
        expire(key, parseInt(ttl!, 10));
        return ["refreshed", gw];
      }
      return ["lost", cur ?? ""];
    }
    if (script.includes("DEL")) {
      // RELEASE_LUA
      const [gw] = rest;
      const cur = get(key);
      if (cur === gw) {
        del(key);
        return ["released"];
      }
      return ["not_holder"];
    }
    throw new Error("unknown lua script");
  },
  async get(key: string) {
    return get(key);
  },
};

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => fakeRedis,
}));

vi.mock("@commune/utils/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

import {
  electCoordinator,
  refreshCoordinator,
  releaseCoordinator,
  peekCoordinator,
} from "./coordinator-redis";

const artifactId = "00000000-0000-0000-0000-00000000aaaa";
const gwA = "gateway-a";
const gwB = "gateway-b";

beforeEach(() => {
  store.clear();
});

describe("electCoordinator", () => {
  it("elects when no holder", async () => {
    const result = await electCoordinator(artifactId, gwA);
    expect(result).toEqual({ status: "elected", gatewayId: gwA });
  });

  it("returns already_held when called twice by the same holder", async () => {
    await electCoordinator(artifactId, gwA);
    const result = await electCoordinator(artifactId, gwA);
    expect(result).toEqual({ status: "already_held", holderGatewayId: gwA });
  });

  it("returns already_held with the original holder id when a peer races in", async () => {
    await electCoordinator(artifactId, gwA);
    const result = await electCoordinator(artifactId, gwB);
    expect(result).toEqual({ status: "already_held", holderGatewayId: gwA });
  });
});

describe("refreshCoordinator", () => {
  it("refreshes when caller still holds the lease", async () => {
    await electCoordinator(artifactId, gwA);
    const result = await refreshCoordinator(artifactId, gwA);
    expect(result).toEqual({ status: "refreshed" });
  });

  it("returns lost when another gateway has taken over", async () => {
    await electCoordinator(artifactId, gwA);
    // Simulate take-over: A's lease expired, B grabs it.
    store.delete(`wb:${artifactId}:coord`);
    await electCoordinator(artifactId, gwB);

    const result = await refreshCoordinator(artifactId, gwA);
    expect(result).toEqual({ status: "lost", holderGatewayId: gwB });
  });

  it("returns lost with null when the key is missing entirely", async () => {
    const result = await refreshCoordinator(artifactId, gwA);
    expect(result).toEqual({ status: "lost", holderGatewayId: null });
  });
});

describe("releaseCoordinator", () => {
  it("releases when caller holds the lease", async () => {
    await electCoordinator(artifactId, gwA);
    const result = await releaseCoordinator(artifactId, gwA);
    expect(result).toEqual({ status: "released" });
    expect(await peekCoordinator(artifactId)).toBeNull();
  });

  it("does not release when caller is not the holder", async () => {
    await electCoordinator(artifactId, gwA);
    const result = await releaseCoordinator(artifactId, gwB);
    expect(result).toEqual({ status: "not_holder" });
    expect(await peekCoordinator(artifactId)).toBe(gwA);
  });
});
