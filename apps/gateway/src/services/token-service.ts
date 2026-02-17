// F045b: API Token Service
// Generates, verifies, lists, and revokes API tokens (cmc_ prefix)

import { db, apiTokens } from "@commune/db";
import { eq, and, isNull } from "drizzle-orm";
import { randomBytes, createHash, timingSafeEqual } from "crypto";
import type {
  ApiToken,
  ApiTokenCreateResponse,
  ApiTokenScope,
} from "@commune/types";

type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

const TOKEN_PREFIX = "cmc_";
const VALID_SCOPES: ApiTokenScope[] = [
  "agent:status",
  "agent:artifacts",
  "messages:send",
  "messages:read",
  "channels:read",
  "ws:connect",
];
const MAX_EXPIRY_DAYS = 365;

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export async function generateToken(
  userId: string,
  name: string,
  scopes: string[],
  expiresAt?: Date,
): Promise<Result<ApiTokenCreateResponse>> {
  // Validate scopes
  for (const scope of scopes) {
    if (!VALID_SCOPES.includes(scope as ApiTokenScope)) {
      return {
        ok: false,
        error: { code: "INVALID_SCOPE", message: `Invalid scope: ${scope}` },
      };
    }
  }

  if (scopes.length === 0) {
    return {
      ok: false,
      error: { code: "INVALID_SCOPE", message: "At least one scope required" },
    };
  }

  // Validate expiry
  if (expiresAt) {
    const now = new Date();
    if (expiresAt <= now) {
      return {
        ok: false,
        error: {
          code: "INVALID_EXPIRY",
          message: "Expiry must be in the future",
        },
      };
    }
    const maxExpiry = new Date(
      now.getTime() + MAX_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
    );
    if (expiresAt > maxExpiry) {
      return {
        ok: false,
        error: {
          code: "INVALID_EXPIRY",
          message: `Expiry cannot exceed ${MAX_EXPIRY_DAYS} days`,
        },
      };
    }
  }

  // Generate token
  const body = randomBytes(48).toString("base64url");
  const fullToken = `${TOKEN_PREFIX}${body}`;
  const prefix = body.slice(0, 8);
  const hash = hashToken(fullToken);

  // Insert into DB
  const rows = await db
    .insert(apiTokens)
    .values({
      userId,
      name,
      tokenPrefix: prefix,
      tokenHash: hash,
      scopes: scopes as ApiTokenScope[],
      expiresAt: expiresAt ?? null,
    })
    .returning();

  const row = rows[0]!;

  return {
    ok: true,
    value: {
      token: fullToken,
      id: row.id,
      name: row.name,
      prefix: row.tokenPrefix,
      scopes: row.scopes as ApiTokenScope[],
      createdAt: row.createdAt!.toISOString(),
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    },
  };
}

export interface VerifyTokenResult {
  userId: string;
  scopes: string[];
  tokenId: string;
}

export async function verifyToken(
  rawToken: string,
): Promise<Result<VerifyTokenResult>> {
  if (!rawToken.startsWith(TOKEN_PREFIX)) {
    return {
      ok: false,
      error: { code: "TOKEN_INVALID", message: "Invalid token format" },
    };
  }

  const body = rawToken.slice(TOKEN_PREFIX.length);
  const prefix = body.slice(0, 8);
  const hash = hashToken(rawToken);

  // Query candidates by prefix (non-revoked)
  const candidates = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenPrefix, prefix), isNull(apiTokens.revokedAt)));

  // Find matching token by hash
  const match = candidates.find((row) => {
    if (row.tokenHash.length !== hash.length) return false;
    return timingSafeEqual(
      Buffer.from(row.tokenHash, "hex"),
      Buffer.from(hash, "hex"),
    );
  });
  if (!match) {
    return {
      ok: false,
      error: { code: "TOKEN_INVALID", message: "Invalid token" },
    };
  }

  // Check expiry
  if (match.expiresAt && match.expiresAt < new Date()) {
    return {
      ok: false,
      error: { code: "TOKEN_EXPIRED", message: "Token has expired" },
    };
  }

  // Fire-and-forget: update last_used_at
  db.update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiTokens.id, match.id))
    .catch((err) => console.error("Error updating token last_used_at:", err));

  return {
    ok: true,
    value: {
      userId: match.userId,
      scopes: match.scopes,
      tokenId: match.id,
    },
  };
}

export async function listTokens(userId: string): Promise<Result<ApiToken[]>> {
  const rows = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));

  const tokens: ApiToken[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    prefix: row.tokenPrefix,
    scopes: row.scopes as ApiTokenScope[],
    createdAt: row.createdAt!.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
  }));

  return { ok: true, value: tokens };
}

export async function revokeToken(
  tokenId: string,
  userId: string,
): Promise<Result<{ ok: true }>> {
  const [row] = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)));

  if (!row) {
    return {
      ok: false,
      error: { code: "TOKEN_NOT_FOUND", message: "Token not found" },
    };
  }

  if (row.revokedAt) {
    return {
      ok: false,
      error: {
        code: "TOKEN_ALREADY_REVOKED",
        message: "Token already revoked",
      },
    };
  }

  await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(eq(apiTokens.id, tokenId));

  return { ok: true, value: { ok: true } };
}
