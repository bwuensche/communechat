// Regression test for JWT `typ` header pinning.
//
// verifyToken must require typ="JWT" so that tokens minted for a different
// jose-based mechanism (JWE payloads, signed CSP reports, etc.) cannot
// cross-verify. Verified against jose ^6.2.2 — the `typ` option on
// `jwtVerify` (jose/dist/types/types.d.ts:542) makes the header required
// and enforces an exact match.

import { describe, it, expect, vi } from "vitest";

const TEST_SECRET = vi.hoisted(() => {
  const secret =
    "test-jwt-typ-pinning-secret-that-is-long-enough-for-44-chars!!!!";
  process.env.JWT_SECRET = secret;
  return secret;
});

import { SignJWT, type CryptoKey as JoseCryptoKey } from "jose";
import { generateAccessToken, verifyToken } from "../jwt";

async function getKey(): Promise<JoseCryptoKey> {
  const rawBytes = new TextEncoder().encode(TEST_SECRET);
  return (await crypto.subtle.importKey(
    "raw",
    rawBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  )) as JoseCryptoKey;
}

async function craftWithTyp(typ: string | undefined): Promise<string> {
  const key = await getKey();
  const header: { alg: "HS256"; typ?: string } = { alg: "HS256" };
  if (typ !== undefined) header.typ = typ;
  return new SignJWT({ type: "access" })
    .setProtectedHeader(header)
    .setJti("test-jti")
    .setSubject("user-1")
    .setIssuer("commune")
    .setAudience("commune-api")
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(key);
}

describe("verifyToken typ pinning (JWT-HARDEN-002)", () => {
  it("stamps typ='JWT' on tokens issued via generateAccessToken", async () => {
    const token = await generateAccessToken("user-1");
    const [headerB64] = token.split(".");
    const headerJson = Buffer.from(headerB64!, "base64url").toString("utf8");
    const header = JSON.parse(headerJson);
    expect(header.typ).toBe("JWT");
    expect(header.alg).toBe("HS256");
  });

  it("accepts a token whose protected header has typ='JWT'", async () => {
    const token = await craftWithTyp("JWT");
    const result = await verifyToken(token);
    expect(result.ok).toBe(true);
  });

  it("rejects a token with a non-JWT typ header", async () => {
    const token = await craftWithTyp("other+token");
    const result = await verifyToken(token);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("TOKEN_INVALID");
  });

  it("rejects a token missing a typ header", async () => {
    const token = await craftWithTyp(undefined);
    const result = await verifyToken(token);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("TOKEN_INVALID");
  });
});
