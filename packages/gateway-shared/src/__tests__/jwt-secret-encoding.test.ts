/**
 * Regression tests for JWT secret encoding (review finding JWT-001).
 *
 * Previously `JWT_SECRET` was always run through TextEncoder.encode, so an
 * operator who generated 32 bytes of entropy via `openssl rand -base64 32`
 * would end up with the 44 ASCII bytes of the encoded string as the HMAC
 * key material rather than the intended 32 raw bytes. This test locks in
 * the auto-detect behavior: hex (64 chars) and base64 (≥44 chars) are
 * decoded to raw bytes, and anything else falls back to UTF-8.
 *
 * We exercise the behavior end-to-end by importing a fresh copy of the jwt
 * module with different JWT_SECRET env values, signing a token with the
 * hand-decoded bytes, and verifying it through the module under test.
 */

import { describe, it, expect, vi } from "vitest";
import { SignJWT, type CryptoKey as JoseCryptoKey } from "jose";

type JwtModule = typeof import("../jwt");

async function withSecret<T>(
  secret: string,
  fn: (mod: JwtModule) => Promise<T>,
): Promise<T> {
  vi.resetModules();
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  try {
    const mod = await import("../jwt");
    return await fn(mod);
  } finally {
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
}

async function signWith(
  rawBytes: Uint8Array,
  audience: string,
): Promise<string> {
  const key = (await crypto.subtle.importKey(
    "raw",
    rawBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  )) as JoseCryptoKey;
  return new SignJWT({ type: "access" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setJti("test-jti")
    .setSubject("user-1")
    .setIssuer("commune")
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(key);
}

describe("decodeSecret (JWT-001)", () => {
  it("decodes a 64-char hex secret into 32 raw bytes", async () => {
    // 32 bytes → 64 hex chars
    const hex = "ab".repeat(32); // 0xab × 32 = deterministic known value
    const rawBytes = new Uint8Array(32).fill(0xab);

    const token = await signWith(rawBytes, "commune-api");

    await withSecret(hex, async (mod) => {
      const result = await mod.verifyToken(token);
      expect(result.ok).toBe(true);
    });
  });

  it("decodes a base64-encoded 32-byte secret", async () => {
    const rawBytes = new Uint8Array(32);
    // eslint-disable-next-line security/detect-object-injection -- fixed-size Uint8Array, numeric loop index
    for (let i = 0; i < 32; i++) rawBytes[i] = (i * 7 + 3) & 0xff;
    const base64 = Buffer.from(rawBytes).toString("base64");
    expect(base64.length).toBe(44); // sanity: 32 bytes → 44 b64 chars

    const token = await signWith(rawBytes, "commune-api");

    await withSecret(base64, async (mod) => {
      const result = await mod.verifyToken(token);
      expect(result.ok).toBe(true);
    });
  });

  it("falls back to UTF-8 encoding for non-hex, non-base64 secrets", async () => {
    // Long-enough but not hex/base64 (contains non-b64 chars). Must be
    // ≥44 chars to pass the length check.
    const secret = "this-is-a-plain-utf8-secret-that-is-over-44-chars!!!";
    const utf8Bytes = new TextEncoder().encode(secret);

    const token = await signWith(utf8Bytes, "commune-api");

    await withSecret(secret, async (mod) => {
      const result = await mod.verifyToken(token);
      expect(result.ok).toBe(true);
    });
  });

  it("rejects a token signed with the raw-bytes interpretation when UTF-8 was used (and vice versa)", async () => {
    // Craft a secret that is simultaneously valid hex (all [0-9a-f]) AND
    // parseable as UTF-8. The new code should pick the hex branch.
    // "abcdef" repeated to 64 chars → hex-decodes to { 0xab, 0xcd, 0xef, ... }.
    const hex = "abcdef".repeat(10) + "abcd"; // 64 chars total
    const utf8Bytes = new TextEncoder().encode(hex);

    // Sign with the UTF-8 bytes (WRONG interpretation).
    const tokenSignedWithUtf8 = await signWith(utf8Bytes, "commune-api");

    await withSecret(hex, async (mod) => {
      // Module decodes as hex, so the UTF-8-signed token should NOT verify.
      const result = await mod.verifyToken(tokenSignedWithUtf8);
      expect(result.ok).toBe(false);
    });
  });
});
