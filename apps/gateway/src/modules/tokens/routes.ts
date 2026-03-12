// F045b: API Token Routes
// CRUD for API tokens (create, list, revoke)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware } from "../../platform/auth-middleware";
import { generateToken, listTokens, revokeToken } from "./service";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";

const createTokenSchema = z.object({
  name: z.string().min(1).max(64),
  scopes: z.array(z.string()).min(1),
  expiresInDays: z.number().int().positive().optional(),
});

const tokenRoutes = new Hono()
  // All routes require auth
  .use("*", authMiddleware)

  /**
   * Create a new API token with the "cmc_" prefix (F045b). The raw token
   * is returned only once; only a SHA-256 hash is stored. Rate-limited
   * per user to prevent token farming.
   * @param {string} json.name - Human-readable token name (1-64 chars)
   * @param {string[]} json.scopes - Token scopes (e.g. "messages:send", "ws:connect")
   * @param {number} [json.expiresInDays] - Expiration in days (max 365, omit for no expiry)
   * @returns {201} { ok: true, value: ApiTokenCreateResponse } - Includes the raw token (shown once)
   * @throws {400} INVALID_SCOPE - One or more scopes not in the allowed set
   * @throws {400} INVALID_EXPIRY - Expiry in the past or exceeds 365 days
   * @throws {429} RATE_LIMITED - Too many token creation attempts
   */
  .post("/tokens", zValidator("json", createTokenSchema), async (c) => {
    const userId = c.get("userId");

    // Rate limit: prevent token farming
    const rateLimit = await checkRateLimitGeneric(
      userId,
      "tokenCreate",
      RATE_LIMITS.tokenCreate,
    );
    if (!rateLimit.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Too many token creation attempts. Please try again later.",
        },
        429,
      );
    }

    const { name, scopes, expiresInDays } = c.req.valid("json");

    let expiresAt: Date | undefined;
    if (expiresInDays) {
      expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
    }

    const result = await generateToken(userId, name, scopes, expiresAt);

    if (!result.ok) {
      return c.json(result, 400);
    }

    return c.json(result, 201);
  })

  /**
   * List all active (non-revoked) API tokens for the authenticated user.
   * Returns metadata only -- never the raw token value.
   * @returns {200} { ok: true, value: ApiToken[] } - Token metadata (id, name, prefix, scopes, timestamps)
   */
  .get("/tokens", async (c) => {
    const userId = c.get("userId");

    const result = await listTokens(userId);

    if (!result.ok) {
      return c.json(result, 400);
    }

    return c.json(result);
  })

  /**
   * Revoke an API token by ID. Soft-deletes by setting revokedAt timestamp.
   * Only the token's owner can revoke it.
   * @param {string} tokenId - Token ID (path parameter)
   * @returns {200} { ok: true, value: { ok: true } }
   * @throws {404} TOKEN_NOT_FOUND - Token not found or not owned by user
   * @throws {400} TOKEN_ALREADY_REVOKED - Token was already revoked
   */
  .delete("/tokens/:tokenId", async (c) => {
    const userId = c.get("userId");
    const tokenId = c.req.param("tokenId");

    const result = await revokeToken(tokenId, userId);

    if (!result.ok) {
      const status = result.error.code === "TOKEN_NOT_FOUND" ? 404 : 400;
      return c.json(result, status);
    }

    return c.json(result);
  });

export { tokenRoutes };
