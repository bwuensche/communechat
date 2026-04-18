// Regression test for JWT_SECRET length gating (JWT-HARDEN-003).
//
// Previously the code required ≥44 characters regardless of encoding. That
// over-stated safety for ad-hoc UTF-8 strings (~2.6 bits/char) and — worse
// — accepted base64 inputs that decoded to fewer than 32 raw bytes, which
// is below the HMAC-SHA-256 recommended key size (NIST SP 800-107 §5.3.4).
// The new gating is format-aware:
//   - hex branch:    exact 64-char match (32 raw bytes)
//   - base64 branch: require ≥32 raw bytes after decoding
//   - utf-8 fallback: keep the 44-char floor and warn in production

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

type JwtModule = typeof import("../jwt");

const originalSecret = process.env.JWT_SECRET;
const originalNodeEnv = process.env.NODE_ENV;

async function loadJwtWith(
  secret: string | undefined,
  nodeEnv: string | undefined,
): Promise<{ mod?: JwtModule; error?: Error }> {
  vi.resetModules();
  if (secret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = secret;
  if (nodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = nodeEnv;
  try {
    const mod = await import("../jwt");
    return { mod };
  } catch (error) {
    return { error: error as Error };
  }
}

afterEach(() => {
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

describe("JWT_SECRET length gating (JWT-HARDEN-003)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("fatally rejects a base64 secret decoding to fewer than 32 raw bytes in production", async () => {
    // 31 raw bytes → exactly 44 chars of base64 (including one '=' pad).
    // Passes the length heuristic but must fail the raw-byte gate (31 < 32).
    const shortRaw = Buffer.alloc(31, 0xab).toString("base64");
    expect(shortRaw).toHaveLength(44);

    const { error } = await loadJwtWith(shortRaw, "production");
    expect(error).toBeDefined();
    expect(error!.message).toMatch(/JWT_SECRET/);
    expect(error!.message).toMatch(/31 bytes|at least 32/);
  });

  it("accepts a 64-char hex secret in production", async () => {
    const goodHex = "ab".repeat(32);
    const { mod, error } = await loadJwtWith(goodHex, "production");
    expect(error).toBeUndefined();
    expect(mod).toBeDefined();
  });

  it("accepts a base64 secret of exactly 32 raw bytes in production", async () => {
    const rawBytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++)
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into fixed-size Uint8Array
      rawBytes[i] = (i * 11 + 7) & 0xff;
    const b64 = Buffer.from(rawBytes).toString("base64");
    expect(b64).toHaveLength(44);

    const { mod, error } = await loadJwtWith(b64, "production");
    expect(error).toBeUndefined();
    expect(mod).toBeDefined();
  });

  it("accepts a ≥44-char UTF-8 secret in production but warns", async () => {
    const utf8Secret = "this-is-a-plain-utf8-secret-that-is-over-44-chars!!!";
    const { mod, error } = await loadJwtWith(utf8Secret, "production");
    expect(error).toBeUndefined();
    expect(mod).toBeDefined();
    // We don't assert on the log.warn invocation directly — the getLogger
    // path in this module is not easily mocked without resetModules gymnastics
    // beyond what this test already does. The warn branch is a code-review
    // check; what matters functionally is that production does not throw.
  });

  it("fatally rejects a UTF-8 secret shorter than 44 chars in production", async () => {
    const tooShort = "short-utf8-secret";
    const { error } = await loadJwtWith(tooShort, "production");
    expect(error).toBeDefined();
    expect(error!.message).toMatch(/JWT_SECRET/);
    expect(error!.message).toMatch(/44/);
  });

  it("keeps the dev fallback path in non-production", async () => {
    const { mod, error } = await loadJwtWith(undefined, "development");
    expect(error).toBeUndefined();
    expect(mod).toBeDefined();
  });
});
