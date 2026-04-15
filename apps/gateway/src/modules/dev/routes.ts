// Dev bootstrap routes — env-gated endpoints for local development.
//
// SECURITY: These routes are ONLY usable when DEV_BOOTSTRAP_TOKEN is set in the
// gateway's environment. The router is mounted unconditionally in
// apps/gateway/src/index.ts (so Hono's prefix precedence keeps the
// /api/v1/dev/* paths ahead of the broad /api/v1 catch-alls), but the handler
// itself checks `process.env.DEV_BOOTSTRAP_TOKEN` on EVERY request and returns
// 404 if unset — the route appears to not exist at all. When the env is set,
// requests are authenticated with a constant-time comparison against the same
// env var.

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { timingSafeEqual } from "crypto";
import { getLogger } from "@commune/utils/logger";

import { createDevUser, type DevUserSummary } from "./service";
import {
  generateToken as generateApiToken,
  listTokens as listApiTokens,
  revokeToken as revokeApiToken,
} from "../tokens/service";
import { markPublic } from "../../platform/auth-gate";

const log = getLogger(["commune", "gateway", "dev"]);

// Mirrors registerSchema from @commune/utils (email + 3-32 username + 64-char
// sha256 hex password) with an optional displayName override.
//
// The optional `createApiToken` bag lets a bootstrap caller mint a `cmc_*` API
// token atomically with the user. This is the only reliable way for a pure
// Bearer-auth client (no cookie jar) to get a CSRF-exempt credential in one
// round trip — CSRF middleware exempts `Bearer cmc_*` but not JWT bearers.
const createApiTokenSchema = z.object({
  name: z.string().min(1).max(64),
  scopes: z.array(z.string()).min(1),
  expiresInDays: z.number().int().positive().max(365).optional(),
});

const createDevUserSchema = z.object({
  email: z.string().email("Invalid email format"),
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(32, "Username must be at most 32 characters")
    .regex(
      /^[a-zA-Z0-9_]+$/,
      "Username can only contain letters, numbers, and underscores",
    ),
  password: z
    .string()
    .length(64, "Invalid password format")
    .regex(/^[a-f0-9]{64}$/, "Invalid password format"),
  displayName: z.string().min(1).max(64).optional(),
  createApiToken: createApiTokenSchema.optional(),
});

function unauthorized(reason: string) {
  log.warn("Dev bootstrap auth failed", { reason });
  return {
    code: "AUTH_REQUIRED" as const,
    message: "Valid DEV_BOOTSTRAP_TOKEN bearer required",
  };
}

/**
 * Constant-time bearer token comparison. Returns true iff the request carries
 * `Authorization: Bearer <DEV_BOOTSTRAP_TOKEN>`. The env var is read on every
 * call (not cached) so tests can toggle it.
 *
 * Security: the comparison pads both buffers to the SAME length before calling
 * `timingSafeEqual`, then applies a final length-equality check via a bitwise
 * AND-style combine. This avoids leaking the expected token's length via an
 * early-return timing oracle — `timingSafeEqual` always runs on equal-length
 * inputs.
 */
function isAuthorized(authHeader: string | undefined): boolean {
  const expected = process.env.DEV_BOOTSTRAP_TOKEN;
  if (!expected || expected.length === 0) return false;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const provided = authHeader.slice("Bearer ".length).trim();
  if (provided.length === 0) return false;

  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");

  // Pad both buffers to the same length so timingSafeEqual always runs on
  // equal-length inputs. The final `contentEqual && lengthEqual` AND collapses
  // to false for any length mismatch without an early return.
  const maxLen = Math.max(providedBuf.length, expectedBuf.length);
  const a = Buffer.alloc(maxLen);
  const b = Buffer.alloc(maxLen);
  providedBuf.copy(a);
  expectedBuf.copy(b);
  const contentEqual = timingSafeEqual(a, b);
  const lengthEqual = providedBuf.length === expectedBuf.length;
  return contentEqual && lengthEqual;
}

const devRoutes = new Hono()
  /**
   * Create a pre-verified user for local development / CI bootstrap.
   *
   * This route is ONLY mounted when DEV_BOOTSTRAP_TOKEN is set at gateway
   * startup. Authorization uses a constant-time compare against the same env
   * var — there is no JWT, session, or user context. On success, the response
   * contains only the created user summary (no tokens, no session); the caller
   * is expected to log in via the normal /auth/login flow afterwards.
   *
   * @returns {201} { user: DevUserSummary }
   * @throws {400} validation errors from Zod
   * @throws {401} AUTH_REQUIRED — missing or invalid bearer token
   * @throws {409} EMAIL_EXISTS — with `existing` user summary attached
   * @throws {409} USERNAME_EXISTS
   */
  .post(
    "/users",
    markPublic(),
    // Env-gate: the route is mounted unconditionally so it wins Hono's prefix
    // precedence over /api/v1 catch-alls, but it appears to not exist when
    // DEV_BOOTSTRAP_TOKEN is unset. Check runs BEFORE zValidator so a bad body
    // on a disabled route returns a clean 404 instead of a 400 that would
    // reveal the route's existence.
    async (c, next) => {
      if (!process.env.DEV_BOOTSTRAP_TOKEN) {
        return c.notFound();
      }
      return next();
    },
    zValidator("json", createDevUserSchema),
    async (c) => {
      if (!isAuthorized(c.req.header("authorization"))) {
        return c.json(unauthorized("invalid or missing bearer"), 401);
      }

      const input = c.req.valid("json");
      const { createApiToken, ...userInput } = input;
      const result = await createDevUser(userInput);

      // Path A: pure create (no token requested). Preserve legacy 201/409
      // semantics so callers that just want a user behave as before.
      if (!createApiToken) {
        if (!result.ok) {
          if (result.error.code === "EMAIL_EXISTS") {
            return c.json(
              {
                code: result.error.code,
                message: result.error.message,
                ...(result.existing ? { existing: result.existing } : {}),
              },
              409,
            );
          }
          if (result.error.code === "USERNAME_EXISTS") {
            return c.json(
              { code: result.error.code, message: result.error.message },
              409,
            );
          }
          return c.json(
            { code: result.error.code, message: result.error.message },
            400,
          );
        }
        return c.json({ user: result.value, created: true }, 201);
      }

      // Path B: find-or-create + mint token. This is the bootstrap workflow;
      // an EMAIL_EXISTS conflict falls through to the existing user so that
      // re-running `dev bootstrap` on a provisioned env succeeds. A USERNAME
      // conflict on a different email remains a hard 409.
      let user: DevUserSummary;
      let created: boolean;
      if (result.ok) {
        user = result.value;
        created = true;
      } else if (result.error.code === "EMAIL_EXISTS" && result.existing) {
        user = result.existing;
        created = false;
      } else if (result.error.code === "EMAIL_EXISTS") {
        return c.json(
          { code: "EMAIL_EXISTS", message: result.error.message },
          409,
        );
      } else if (result.error.code === "USERNAME_EXISTS") {
        return c.json(
          { code: "USERNAME_EXISTS", message: result.error.message },
          409,
        );
      } else {
        return c.json(
          { code: result.error.code, message: result.error.message },
          400,
        );
      }

      // Dedup: before minting, revoke any existing non-revoked tokens on this
      // user with the same name. Otherwise re-running `dev bootstrap` in CI
      // accumulates orphaned token rows per invocation and widens the blast
      // radius if any one is leaked.
      const existingTokens = await listApiTokens(user.id);
      if (existingTokens.ok) {
        const stale = existingTokens.value.filter(
          (t) => t.name === createApiToken.name,
        );
        for (const t of stale) {
          const revokeResult = await revokeApiToken(t.id, user.id);
          // Ignore TOKEN_ALREADY_REVOKED and TOKEN_NOT_FOUND — best-effort
          // cleanup. Any other error is unexpected enough to surface.
          if (
            !revokeResult.ok &&
            revokeResult.error.code !== "TOKEN_ALREADY_REVOKED" &&
            revokeResult.error.code !== "TOKEN_NOT_FOUND"
          ) {
            return c.json(
              {
                code: revokeResult.error.code,
                message: `Failed to revoke stale token ${t.id}: ${revokeResult.error.message}`,
              },
              500,
            );
          }
        }
      }

      const expiresAt = createApiToken.expiresInDays
        ? new Date(
            Date.now() + createApiToken.expiresInDays * 24 * 60 * 60 * 1000,
          )
        : undefined;
      const tokenResult = await generateApiToken(
        user.id,
        createApiToken.name,
        createApiToken.scopes,
        expiresAt,
      );
      if (!tokenResult.ok) {
        return c.json(
          { code: tokenResult.error.code, message: tokenResult.error.message },
          400,
        );
      }

      return c.json(
        {
          user,
          created,
          apiToken: {
            id: tokenResult.value.id,
            token: tokenResult.value.token,
            name: tokenResult.value.name,
            scopes: tokenResult.value.scopes,
          },
        },
        created ? 201 : 200,
      );
    },
  );

export { devRoutes };
