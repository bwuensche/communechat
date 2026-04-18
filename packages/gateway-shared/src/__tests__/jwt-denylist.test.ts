// Regression test for access-token denylist (JWT-HARDEN-005).
//
// Every issued access token carries a unique `jti` claim. Operators can
// call `revokeAccessToken(jti)` to blacklist an in-flight session until
// the token's natural expiry (≤ 15 min). `isAccessTokenDenylisted(jti)`
// is consulted by the auth middleware on every request.

import { describe, it, expect, vi, beforeEach } from "vitest";

const TEST_SECRET = vi.hoisted(() => {
  const secret =
    "test-jwt-denylist-secret-that-is-long-enough-for-44-chars!!!!!!";
  process.env.JWT_SECRET = secret;
  return secret;
});

// In-memory Redis mock — enough to exercise SET ... EX and GET.
type Entry = { value: string; expiresAt: number | null };
const store = new Map<string, Entry>();
const now = () => Date.now();

vi.mock("@commune/utils/redis", () => {
  return {
    getRedis: () => ({
      set: vi.fn(
        async (
          key: string,
          value: string,
          _mode?: string,
          ttl?: number,
        ): Promise<"OK"> => {
          store.set(key, {
            value,
            expiresAt: ttl ? now() + ttl * 1000 : null,
          });
          return "OK";
        },
      ),
      get: vi.fn(async (key: string): Promise<string | null> => {
        const entry = store.get(key);
        if (!entry) return null;
        if (entry.expiresAt && entry.expiresAt <= now()) {
          store.delete(key);
          return null;
        }
        return entry.value;
      }),
      del: vi.fn(async (key: string): Promise<number> => {
        const had = store.delete(key);
        return had ? 1 : 0;
      }),
    }),
  };
});

import { generateAccessToken, verifyToken } from "../jwt";
import {
  revokeAccessToken,
  isAccessTokenDenylisted,
  ACCESS_TOKEN_DENYLIST_PREFIX,
} from "../access-token-denylist";

function decodeJwt(token: string): Record<string, unknown> {
  const payload = token.split(".")[1]!;
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

describe("access token denylist", () => {
  beforeEach(() => store.clear());

  it("stamps a unique jti on every access token", async () => {
    const a = await generateAccessToken("user-1");
    const b = await generateAccessToken("user-1");
    const claimsA = decodeJwt(a);
    const claimsB = decodeJwt(b);

    expect(claimsA.jti).toBeTypeOf("string");
    expect(claimsB.jti).toBeTypeOf("string");
    expect(claimsA.jti).not.toBe(claimsB.jti);
  });

  it("verifyToken surfaces the jti claim", async () => {
    const token = await generateAccessToken("user-1");
    const result = await verifyToken(token);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.jti).toBeTypeOf("string");
    }
  });

  it("isAccessTokenDenylisted returns false for a never-revoked jti", async () => {
    expect(await isAccessTokenDenylisted("never-seen")).toBe(false);
  });

  it("revokeAccessToken flips the jti to denylisted", async () => {
    await revokeAccessToken("abc123");
    expect(await isAccessTokenDenylisted("abc123")).toBe(true);
  });

  it("uses the documented redis key prefix", async () => {
    await revokeAccessToken("prefix-check");
    expect(store.has(`${ACCESS_TOKEN_DENYLIST_PREFIX}prefix-check`)).toBe(true);
  });

  it("stores the denylist entry with a TTL matching the access-token lifetime", async () => {
    await revokeAccessToken("with-ttl");
    const entry = store.get(`${ACCESS_TOKEN_DENYLIST_PREFIX}with-ttl`)!;
    expect(entry.expiresAt).not.toBeNull();
    const ttlMs = entry.expiresAt! - now();
    // Expect TTL ~≥ access-token lifetime (15m = 900s) so the denylist
    // outlives every in-flight token signed before revocation. Allow
    // fuzzy tolerance so clock skew during the test doesn't flake.
    expect(ttlMs).toBeGreaterThanOrEqual(895 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(1000 * 1000);
  });
});
