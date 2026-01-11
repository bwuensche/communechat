// JWT utilities using jose library

import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { TokenPair } from '@commune/types';

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'development-secret-change-in-production'
);

const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY = '7d';
const ACCESS_TOKEN_EXPIRY_SECONDS = 900; // 15 minutes

export interface TokenPayload extends JWTPayload {
  userId: string;
  type: 'access' | 'refresh';
}

export type TokenResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: Error };

export async function generateAccessToken(userId: string): Promise<string> {
  return new SignJWT({ userId, type: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(JWT_SECRET);
}

export async function generateRefreshToken(userId: string): Promise<string> {
  return new SignJWT({ userId, type: 'refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(REFRESH_TOKEN_EXPIRY)
    .sign(JWT_SECRET);
}

export async function verifyToken(
  token: string
): Promise<TokenResult<TokenPayload>> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return { ok: true, value: payload as TokenPayload };
  } catch (error) {
    return { ok: false, error: error as Error };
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
