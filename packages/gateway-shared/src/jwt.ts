// JWT utilities using jose library

import {
  SignJWT,
  jwtVerify,
  errors,
  type JWTPayload,
  type CryptoKey as JoseCryptoKey,
} from "jose";
import type { TokenPair } from "@commune/types";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "jwt"]);

// 32 random bytes base64-encoded = 44 chars
const MIN_SECRET_LENGTH = 44;

// Security: Require JWT_SECRET in production
function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL: JWT_SECRET environment variable must be set in production",
      );
    }
    // Allow development fallback only in non-production
    log.warn("Using development JWT secret. Set JWT_SECRET in production.");
    return new TextEncoder().encode(
      "development-secret-do-not-use-in-production",
    );
  }

  if (secret.length < MIN_SECRET_LENGTH) {
    const msg = `JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters (generate with: openssl rand -base64 32)`;
    if (process.env.NODE_ENV === "production") {
      throw new Error(`FATAL: ${msg}`);
    }
    log.warn(msg);
  }

  return new TextEncoder().encode(secret);
}

// Pre-import JWT secret as CryptoKey — avoids re-deriving the key on every sign/verify call
const JWT_SECRET_RAW = getJwtSecret();
let JWT_SECRET: JoseCryptoKey;

const initPromise = crypto.subtle
  .importKey("raw", JWT_SECRET_RAW, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ])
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

export interface TokenPayload extends JWTPayload {
  userId: string; // populated from the standard `sub` claim by verifyToken
  type: "access" | "refresh";
}

export type TokenError = Error & { code: "TOKEN_EXPIRED" | "TOKEN_INVALID" };
export type TokenResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: TokenError };

export async function generateAccessToken(userId: string): Promise<string> {
  const key = await getKey();
  return new SignJWT({
    type: "access",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer("commune")
    .setAudience("commune-api")
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(key);
}

export async function generateRefreshToken(userId: string): Promise<string> {
  const key = await getKey();
  return new SignJWT({
    type: "refresh",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer("commune")
    .setAudience("commune-api")
    .setIssuedAt()
    .setExpirationTime(REFRESH_TOKEN_EXPIRY)
    .sign(key);
}

export async function verifyToken(
  token: string,
): Promise<TokenResult<TokenPayload>> {
  try {
    const key = await getKey();
    const { payload } = await jwtVerify(token, key, {
      issuer: "commune",
      audience: "commune-api",
      algorithms: ["HS256"],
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

    return {
      ok: true,
      value: { ...payload, userId, type } as TokenPayload,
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

export async function generateTokenPair(userId: string): Promise<TokenPair> {
  const [accessToken, refreshToken] = await Promise.all([
    generateAccessToken(userId),
    generateRefreshToken(userId),
  ]);

  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_EXPIRY_SECONDS,
  };
}
