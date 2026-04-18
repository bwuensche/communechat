import { describe, it, expect, beforeAll, vi } from "vitest";

// vi.hoisted runs before import hoisting, ensuring the JWT module reads
// our test secret (not the dev fallback). Must be >= 44 chars.
const TEST_SECRET = vi.hoisted(() => {
  const secret =
    "test-jwt-secret-for-unit-tests-that-is-long-enough-for-44-chars!!!";
  process.env.JWT_SECRET = secret;
  return secret;
});

import { SignJWT, type CryptoKey as JoseCryptoKey } from "jose";
import {
  generateAccessToken,
  generateRefreshToken,
  generateTokenPair,
  verifyToken,
  AUDIENCES,
} from "../jwt";

// Pre-compute CryptoKeys for manual token crafting in negative-path tests.
// Type against jose's CryptoKey alias so this file compiles under the
// non-DOM TS lib config (tsconfig.base.json uses lib: ["ES2025"]).
const TEST_SECRET_BYTES = new TextEncoder().encode(TEST_SECRET);
let testKey: JoseCryptoKey;

const WRONG_SECRET = "a-completely-different-secret-that-is-also-long-enough!!";
const WRONG_SECRET_BYTES = new TextEncoder().encode(WRONG_SECRET);
let wrongKey: JoseCryptoKey;

beforeAll(async () => {
  testKey = await crypto.subtle.importKey(
    "raw",
    TEST_SECRET_BYTES,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  wrongKey = await crypto.subtle.importKey(
    "raw",
    WRONG_SECRET_BYTES,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
});

/** Helper: craft a token manually with full control over claims */
async function craftToken(
  claims: Record<string, unknown>,
  options: {
    key?: JoseCryptoKey;
    sub?: string;
    iss?: string;
    aud?: string;
    exp?: number;
  } = {},
): Promise<string> {
  const key = options.key ?? testKey;
  let builder = new SignJWT(claims).setProtectedHeader({
    alg: "HS256",
    typ: "JWT",
  });

  if (options.sub) builder = builder.setSubject(options.sub);
  if (options.iss) builder = builder.setIssuer(options.iss);
  if (options.aud) builder = builder.setAudience(options.aud);

  if (options.exp !== undefined) {
    builder = builder.setExpirationTime(options.exp);
  } else {
    builder = builder.setExpirationTime("15m");
  }

  return builder.sign(key);
}

describe("jwt utilities", () => {
  describe("generateAccessToken", () => {
    it("produces a verifiable token", async () => {
      const token = await generateAccessToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
    });

    it("includes sub claim matching userId", async () => {
      const token = await generateAccessToken("user-42");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.sub).toBe("user-42");
        expect(result.value.userId).toBe("user-42");
      }
    });

    it("includes iss claim 'commune'", async () => {
      const token = await generateAccessToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.iss).toBe("commune");
      }
    });

    it("includes aud claim 'commune-api'", async () => {
      const token = await generateAccessToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.aud).toBe("commune-api");
      }
    });

    it("includes type 'access' in payload", async () => {
      const token = await generateAccessToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.type).toBe("access");
      }
    });
  });

  describe("generateRefreshToken", () => {
    it("produces a verifiable token", async () => {
      const token = await generateRefreshToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
    });

    it("includes type 'refresh' in payload", async () => {
      const token = await generateRefreshToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.type).toBe("refresh");
      }
    });
  });

  describe("generateTokenPair", () => {
    it("returns both tokens and expiresIn of 900", async () => {
      const pair = await generateTokenPair("user-1");

      expect(pair.accessToken).toBeTypeOf("string");
      expect(pair.refreshToken).toBeTypeOf("string");
      expect(pair.expiresIn).toBe(900);

      // Both should be non-empty JWT strings (header.payload.signature)
      expect(pair.accessToken.split(".")).toHaveLength(3);
      expect(pair.refreshToken.split(".")).toHaveLength(3);
    });

    it("generates distinct access and refresh tokens", async () => {
      const pair = await generateTokenPair("user-1");

      expect(pair.accessToken).not.toBe(pair.refreshToken);
    });
  });

  describe("verifyToken", () => {
    it("returns ok:true for a valid access token", async () => {
      const token = await generateAccessToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.type).toBe("access");
      }
    });

    it("returns ok:true for a valid refresh token", async () => {
      const token = await generateRefreshToken("user-1");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.type).toBe("refresh");
      }
    });

    it("returns userId from sub claim", async () => {
      const token = await generateAccessToken("user-abc-123");
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.userId).toBe("user-abc-123");
      }
    });

    it("returns TOKEN_EXPIRED code for expired token", async () => {
      // Craft a token that expired 60 seconds ago
      const pastExp = Math.floor(Date.now() / 1000) - 60;
      const token = await craftToken(
        { userId: "user-1", type: "access" },
        { sub: "user-1", iss: "commune", aud: "commune-api", exp: pastExp },
      );

      const result = await verifyToken(token);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_EXPIRED");
        expect(result.error).toBeInstanceOf(Error);
      }
    });

    it("returns TOKEN_INVALID code for tampered signature", async () => {
      const token = await generateAccessToken("user-1");

      // Tamper with the signature (last segment)
      const parts = token.split(".");
      const sig = parts[2]!;
      // Flip a character in the signature
      const tampered = sig[0] === "A" ? "B" + sig.slice(1) : "A" + sig.slice(1);
      const tamperedToken = `${parts[0]}.${parts[1]}.${tampered}`;

      const result = await verifyToken(tamperedToken);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });

    it("returns TOKEN_INVALID code for wrong issuer", async () => {
      const token = await craftToken(
        { userId: "user-1", type: "access" },
        { sub: "user-1", iss: "wrong-issuer", aud: "commune-api" },
      );

      const result = await verifyToken(token);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });

    it("returns TOKEN_INVALID code for wrong audience", async () => {
      const token = await craftToken(
        { userId: "user-1", type: "access" },
        { sub: "user-1", iss: "commune", aud: "wrong-audience" },
      );

      const result = await verifyToken(token);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });

    it("returns TOKEN_INVALID code for token missing sub claim", async () => {
      // Craft a token with no sub claim
      const token = await craftToken(
        { type: "access" },
        { iss: "commune", aud: "commune-api" },
      );

      const result = await verifyToken(token);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
        expect(result.error.message).toContain("sub");
      }
    });

    it("returns TOKEN_INVALID code for token missing type claim", async () => {
      // Craft a token with sub but no type
      const token = await craftToken(
        { userId: "user-1" },
        { sub: "user-1", iss: "commune", aud: "commune-api" },
      );

      const result = await verifyToken(token);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
        expect(result.error.message).toContain("type");
      }
    });

    it("accepts the admin audience when issued that way", async () => {
      const token = await generateAccessToken("user-1", {
        audience: AUDIENCES.admin,
      });
      const result = await verifyToken(token);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.aud).toBe("commune-admin-api");
      }
    });

    it("rejects tokens when expectedAudience is restricted to admin only", async () => {
      const token = await generateAccessToken("user-1"); // main audience
      const result = await verifyToken(token, {
        expectedAudience: AUDIENCES.admin,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });

    it("rejects tokens signed with a different secret", async () => {
      const token = await craftToken(
        { userId: "user-1", type: "access" },
        {
          key: wrongKey,
          sub: "user-1",
          iss: "commune",
          aud: "commune-api",
        },
      );

      const result = await verifyToken(token);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });
  });
});
