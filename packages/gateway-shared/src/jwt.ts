// JWT utilities using jose library

import {
  SignJWT,
  jwtVerify,
  errors,
  type JWTPayload,
  type CryptoKey as JoseCryptoKey,
} from "jose";
import { nanoid } from "nanoid";
import type { TokenPair } from "@commune/types";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "jwt"]);

// Raw-byte floor for secrets decoded out of hex or base64. HMAC-SHA-256's
// block size is 64 bytes but 32 bytes (256 bits) matches the output size
// and is the standard recommendation (NIST SP 800-107 §5.3.4).
const MIN_RAW_BYTES = 32;

// Character floor for UTF-8 fallback secrets. UTF-8 source material has
// far less entropy per character than random bytes (ASCII ≈ 2.6 bits/char,
// so 44 chars ≈ 114 bits). We keep the 44-char floor as a sanity barrier
// and emit a warning in production to steer operators toward `openssl rand`.
const MIN_UTF8_SECRET_LENGTH = 44;

const DEFAULT_ISSUER = "commune";

// Header typ value. RFC 7519 recommends `JWT` for this media type;
// pinning it on both sign and verify guards against cross-protocol
// confusion should we ever add a second jose-based token flow
// (JWE payloads, signed CSP reports, etc.).
const TOKEN_TYP = "JWT";

// Small constant absorbed into the verify path so transient NTP drift
// between the issuing and verifying gateways doesn't flap token checks
// at expiry boundaries. OWASP JWT Cheat Sheet guidance.
const CLOCK_TOLERANCE_SECONDS = 5;

// SEC-008: audience values are application-specific. The main gateway uses
// "commune-api"; admin-gateway tokens opt into "commune-admin-api" so a
// main-gateway access token can never be replayed against admin routes even
// though both processes share the signing secret.
const AUDIENCE_MAIN = "commune-api" as const;
const AUDIENCE_ADMIN = "commune-admin-api" as const;

export type TokenAudience = typeof AUDIENCE_MAIN | typeof AUDIENCE_ADMIN;

// Accepted audience list during verification. Both are still valid so that
// existing in-flight sessions keep working while the admin gateway migrates
// to its own audience. Callers that want to restrict further should pass
// `expectedAudience` to verifyToken.
const ACCEPTED_AUDIENCES: readonly TokenAudience[] = [
  AUDIENCE_MAIN,
  AUDIENCE_ADMIN,
];

/**
 * Decode a JWT_SECRET env var into raw bytes.
 *
 * Supports three input formats (auto-detected) to preserve full entropy:
 *   - 64-char lowercase hex (matches `openssl rand -hex 32`) → 32 raw bytes
 *   - base64 / base64url with ≥44 chars (matches `openssl rand -base64 32`) → raw bytes
 *   - any other string → UTF-8 encoded (backward compat for ad-hoc secrets)
 *
 * Returns `{ bytes, encoding }`. The encoding tag lets the caller apply a
 * stricter minimum-length rule for the raw-byte branches (≥32 bytes) and
 * warn when the UTF-8 fallback is used in production.
 *
 * JWT-001: previously the secret was always UTF-8 encoded, which meant a
 * base64-encoded 32-byte key was stored as 44 ASCII bytes rather than 32 raw
 * bytes. The key material differed from the operator's intent.
 */
type SecretEncoding = "hex" | "base64" | "utf8";

function decodeSecret(secret: string): {
  bytes: Uint8Array;
  encoding: SecretEncoding;
} {
  if (/^[a-f0-9]{64}$/i.test(secret)) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      // eslint-disable-next-line security/detect-object-injection -- numeric loop index into fixed-size Uint8Array
      bytes[i] = parseInt(secret.slice(i * 2, i * 2 + 2), 16);
    }
    return { bytes, encoding: "hex" };
  }
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(secret) && secret.length >= 44) {
    // Commit to base64 once the pattern matches — never silently reinterpret
    // a weak base64 string as a (longer, different) UTF-8 key. The raw-byte
    // gate in getJwtSecret is responsible for rejecting short decodes.
    const normalized = secret.replace(/-/g, "+").replace(/_/g, "/");
    const padded =
      normalized.length % 4 === 0
        ? normalized
        : normalized + "=".repeat(4 - (normalized.length % 4));
    const buf = Buffer.from(padded, "base64");
    return { bytes: new Uint8Array(buf), encoding: "base64" };
  }
  return { bytes: new TextEncoder().encode(secret), encoding: "utf8" };
}

// Security: require a strong JWT_SECRET in production.
//
// Gating is format-aware: hex and base64 inputs must decode to ≥32 raw
// bytes; UTF-8 fallbacks keep the 44-char floor but warn in production to
// steer operators toward a real random secret.
function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL: JWT_SECRET environment variable must be set in production",
      );
    }
    log.warn("Using development JWT secret. Set JWT_SECRET in production.");
    return new TextEncoder().encode(
      "development-secret-do-not-use-in-production",
    );
  }

  const { bytes, encoding } = decodeSecret(secret);
  const isProd = process.env.NODE_ENV === "production";

  if (encoding === "utf8") {
    if (secret.length < MIN_UTF8_SECRET_LENGTH) {
      const msg = `JWT_SECRET must be at least ${MIN_UTF8_SECRET_LENGTH} characters (prefer \`openssl rand -hex 32\` or \`openssl rand -base64 32\`)`;
      if (isProd) throw new Error(`FATAL: ${msg}`);
      log.warn(msg);
    } else if (isProd) {
      log.warn(
        "JWT_SECRET appears to be a plain UTF-8 string. Prefer `openssl rand -hex 32` or `openssl rand -base64 32` for full 256-bit entropy.",
      );
    }
  } else if (bytes.length < MIN_RAW_BYTES) {
    const msg = `JWT_SECRET decoded from ${encoding} is only ${bytes.length} bytes; need at least ${MIN_RAW_BYTES} bytes (generate with: openssl rand -${encoding === "hex" ? "hex 32" : "base64 32"})`;
    if (isProd) throw new Error(`FATAL: ${msg}`);
    log.warn(msg);
  }

  return bytes;
}

// Pre-import JWT secret as CryptoKey — avoids re-deriving the key on every sign/verify call
const JWT_SECRET_RAW = getJwtSecret();
let JWT_SECRET: JoseCryptoKey;

// Cast is safe: Node's Uint8Array<ArrayBufferLike> is accepted at runtime
// by SubtleCrypto.importKey, but the DOM lib's BufferSource is narrower
// (excludes SharedArrayBuffer). We never share the buffer, so the narrowed
// type is correct in practice — the cast silences a DOM-vs-Node type skew
// that surfaces only when downstream apps pull in the DOM lib.
const initPromise = crypto.subtle
  .importKey(
    "raw",
    JWT_SECRET_RAW as unknown as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  )
  .then((key) => {
    JWT_SECRET = key;
  });

async function getKey(): Promise<JoseCryptoKey> {
  await initPromise;
  return JWT_SECRET;
}

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "7d";
const ACCESS_TOKEN_EXPIRY_SECONDS = 900; // 15 minutes
export const ACCESS_TOKEN_LIFETIME_SECONDS = ACCESS_TOKEN_EXPIRY_SECONDS;

export interface TokenPayload extends JWTPayload {
  userId: string; // populated from the standard `sub` claim by verifyToken
  type: "access" | "refresh";
  jti: string;
}

export type TokenError = Error & { code: "TOKEN_EXPIRED" | "TOKEN_INVALID" };
export type TokenResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: TokenError };

export interface TokenIssueOptions {
  /** Audience for the generated token. Defaults to main-gateway ("commune-api"). */
  audience?: TokenAudience;
}

export async function generateAccessToken(
  userId: string,
  options: TokenIssueOptions = {},
): Promise<string> {
  const key = await getKey();
  return new SignJWT({
    type: "access",
  })
    .setProtectedHeader({ alg: "HS256", typ: TOKEN_TYP })
    .setJti(nanoid())
    .setSubject(userId)
    .setIssuer(DEFAULT_ISSUER)
    .setAudience(options.audience ?? AUDIENCE_MAIN)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(key);
}

export async function generateRefreshToken(
  userId: string,
  options: TokenIssueOptions = {},
): Promise<string> {
  const key = await getKey();
  return new SignJWT({
    type: "refresh",
  })
    .setProtectedHeader({ alg: "HS256", typ: TOKEN_TYP })
    .setJti(nanoid())
    .setSubject(userId)
    .setIssuer(DEFAULT_ISSUER)
    .setAudience(options.audience ?? AUDIENCE_MAIN)
    .setIssuedAt()
    .setExpirationTime(REFRESH_TOKEN_EXPIRY)
    .sign(key);
}

export interface TokenVerifyOptions {
  /**
   * Restrict accepted audience(s). Defaults to accepting both main and admin
   * audiences (ACCEPTED_AUDIENCES). Admin middleware should set this to
   * ["commune-admin-api"] once all active sessions have rotated over.
   */
  expectedAudience?: TokenAudience | readonly TokenAudience[];
}

export async function verifyToken(
  token: string,
  options: TokenVerifyOptions = {},
): Promise<TokenResult<TokenPayload>> {
  try {
    const key = await getKey();
    const expected = options.expectedAudience ?? ACCEPTED_AUDIENCES;
    // jose expects `string | string[]`; normalize our readonly narrow union.
    const audienceParam: string | string[] =
      typeof expected === "string" ? expected : [...expected];
    const { payload } = await jwtVerify(token, key, {
      issuer: DEFAULT_ISSUER,
      audience: audienceParam,
      algorithms: ["HS256"],
      typ: TOKEN_TYP,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
    });

    // userId must come from the standard sub claim — never trust a custom userId field
    const userId = payload.sub;
    if (typeof userId !== "string") {
      return {
        ok: false,
        error: Object.assign(new Error("Token missing sub claim"), {
          code: "TOKEN_INVALID" as const,
        }),
      };
    }

    const type = (payload as Record<string, unknown>)["type"];
    if (type !== "access" && type !== "refresh") {
      return {
        ok: false,
        error: Object.assign(new Error("Token missing type"), {
          code: "TOKEN_INVALID" as const,
        }),
      };
    }

    const jti = payload.jti;
    if (typeof jti !== "string" || jti.length === 0) {
      return {
        ok: false,
        error: Object.assign(new Error("Token missing jti claim"), {
          code: "TOKEN_INVALID" as const,
        }),
      };
    }

    return {
      ok: true,
      value: { ...payload, userId, type, jti } as TokenPayload,
    };
  } catch (error) {
    if (error instanceof errors.JWTExpired) {
      return {
        ok: false,
        error: Object.assign(error, { code: "TOKEN_EXPIRED" as const }),
      };
    }
    return {
      ok: false,
      error: Object.assign(error as Error, {
        code: "TOKEN_INVALID" as const,
      }),
    };
  }
}

export async function generateTokenPair(
  userId: string,
  options: TokenIssueOptions = {},
): Promise<TokenPair> {
  const [accessToken, refreshToken] = await Promise.all([
    generateAccessToken(userId, options),
    generateRefreshToken(userId, options),
  ]);

  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_EXPIRY_SECONDS,
  };
}

export const AUDIENCES = {
  main: AUDIENCE_MAIN,
  admin: AUDIENCE_ADMIN,
} as const;
