// F045b: API Token Routes
// CRUD for API tokens (create, list, revoke)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware } from "../middleware/auth-middleware";
import {
  generateToken,
  listTokens,
  revokeToken,
} from "../services/token-service";
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";

const tokenRoutes = new Hono();

// All routes require auth
tokenRoutes.use("*", authMiddleware);

const createTokenSchema = z.object({
  name: z.string().min(1).max(64),
  scopes: z.array(z.string()).min(1),
  expiresInDays: z.number().int().positive().optional(),
});

// POST /tokens — Create a new API token
tokenRoutes.post(
  "/tokens",
  zValidator("json", createTokenSchema),
  async (c) => {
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
  },
);

// GET /tokens — List user's active tokens
tokenRoutes.get("/tokens", async (c) => {
  const userId = c.get("userId");

  const result = await listTokens(userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// DELETE /tokens/:tokenId — Revoke a token
tokenRoutes.delete("/tokens/:tokenId", async (c) => {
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
