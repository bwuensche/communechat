// JWT utilities using jose library

import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { TokenPair } from "@commune/types";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "jwt"]);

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

  // Warn if secret is too short
  if (secret.length < 32) {
    log.warn("JWT_SECRET should be at least 32 characters for security");
  }

  return new TextEncoder().encode(secret);
}

const JWT_SECRET = getJwtSecret();

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "7d";
const ACCESS_TOKEN_EXPIRY_SECONDS = 900; // 15 minutes

export interface TokenPayload extends JWTPayload {
  userId: string;
  type: "access" | "refresh";
  // F020: Global admin flag (cached for performance, verified against Redis revocation list)
  isGlobalAdmin?: boolean;
}

export type TokenResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: Error };

export async function generateAccessToken(
  userId: string,
  isGlobalAdmin?: boolean,
): Promise<string> {
  return new SignJWT({
    userId,
    type: "access",
    ...(isGlobalAdmin && { isGlobalAdmin }),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(JWT_SECRET);
}

export async function generateRefreshToken(userId: string): Promise<string> {
  return new SignJWT({ userId, type: "refresh" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(REFRESH_TOKEN_EXPIRY)
    .sign(JWT_SECRET);
}

export async function verifyToken(
  token: string,
): Promise<TokenResult<TokenPayload>> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return { ok: true, value: payload as TokenPayload };
  } catch (error) {
    return { ok: false, error: error as Error };
  }
}

export async function generateTokenPair(
  userId: string,
  isGlobalAdmin?: boolean,
): Promise<TokenPair> {
  const [accessToken, refreshToken] = await Promise.all([
    generateAccessToken(userId, isGlobalAdmin),
    generateRefreshToken(userId),
  ]);

  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TOKEN_EXPIRY_SECONDS,
  };
}
