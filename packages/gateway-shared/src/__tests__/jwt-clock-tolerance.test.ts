// Regression test for JWT clock-tolerance hardening.
//
// Verifies that verifyToken accepts tokens whose `exp` is a few seconds in
// the past (protecting against NTP drift between gateway instances) but
// still rejects tokens whose `exp` is meaningfully stale.
//
// Verified against jose ^6.2.2 — see jose/dist/types/types.d.ts:511
// (`clockTolerance?: string | number`).

import { describe, it, expect, vi } from "vitest";

const TEST_SECRET = vi.hoisted(() => {
  const secret =
    "test-jwt-clock-tolerance-secret-that-is-long-enough-44-chars!!!!";
  process.env.JWT_SECRET = secret;
  return secret;
});

import { SignJWT, type CryptoKey as JoseCryptoKey } from "jose";
import { verifyToken } from "../jwt";

async function craftExpiredAt(
  secondsInPast: number,
  opts: { typ?: string } = {},
): Promise<string> {
  const rawBytes = new TextEncoder().encode(TEST_SECRET);
  const key = (await crypto.subtle.importKey(
    "raw",
    rawBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  )) as JoseCryptoKey;

  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ type: "access" })
    .setProtectedHeader({ alg: "HS256", typ: opts.typ ?? "JWT" })
    .setJti("test-jti")
    .setSubject("user-1")
    .setIssuer("commune")
    .setAudience("commune-api")
    .setIssuedAt(now - 60)
    .setExpirationTime(now - secondsInPast)
    .sign(key);
}

describe("verifyToken clock tolerance (JWT-HARDEN-001)", () => {
  it("accepts a token whose exp is 3 seconds in the past (within 5s tolerance)", async () => {
    const token = await craftExpiredAt(3);
    const result = await verifyToken(token);

    expect(result.ok).toBe(true);
  });

  it("rejects a token whose exp is 30 seconds in the past", async () => {
    const token = await craftExpiredAt(30);
    const result = await verifyToken(token);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("TOKEN_EXPIRED");
    }
  });
});
