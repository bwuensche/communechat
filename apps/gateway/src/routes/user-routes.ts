// User API routes (F013 - for DM discovery)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { userSearchQuerySchema } from "@commune/utils";
import { db, users, globalAdmins } from "@commune/db";
import { like, and, ne, eq, isNull } from "drizzle-orm";
import type { User, PresenceStatus } from "@commune/types";
import { authMiddleware } from "../middleware/auth-middleware";
import { changePassword } from "../services/auth-service";
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";
import {
  getCookie,
  CSRF_TOKEN_COOKIE,
  generateCsrfToken,
  setCsrfCookie,
} from "../lib/cookies";

const userRoutes = new Hono();

// All user routes require authentication
userRoutes.use("*", authMiddleware);

// GET /api/v1/users/search - Search users by username
// Used for starting DMs
userRoutes.get(
  "/search",
  zValidator("query", userSearchQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const { q, limit } = c.req.valid("query");

    try {
      // Search for users by username (case-insensitive)
      const results = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          status: users.status,
        })
        .from(users)
        .where(
          and(
            like(users.username, `%${q}%`),
            ne(users.id, userId), // Exclude the current user
          ),
        )
        .limit(limit);

      return c.json({
        users: results.map((user) => ({
          id: user.id,
          username: user.username,
          displayName: user.displayName || user.username,
          avatarUrl: user.avatarUrl,
          status: user.status || "offline",
        })),
      });
    } catch (error) {
      console.error("User search failed:", error);
      return c.json(
        { code: "SEARCH_FAILED", message: "Failed to search users" },
        500,
      );
    }
  },
);

// Password change schema - expects SHA-256 hex hashes (64 characters)
const changePasswordSchema = z.object({
  currentPassword: z.string().length(64, "Invalid password hash format"),
  newPassword: z.string().length(64, "Invalid password hash format"),
});

// POST /api/v1/users/me/password - Change own password
userRoutes.post(
  "/me/password",
  zValidator("json", changePasswordSchema),
  async (c) => {
    const userId = c.get("userId");
    const { currentPassword, newPassword } = c.req.valid("json");

    // Rate limit password changes
    const rateLimit = await checkRateLimitGeneric(
      userId,
      "passwordChange",
      RATE_LIMITS.passwordChange,
    );
    if (!rateLimit.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: `Too many password change attempts. Please try again in ${Math.ceil(rateLimit.resetIn / 60)} minutes.`,
        },
        429,
      );
    }

    const result = await changePassword(userId, currentPassword, newPassword);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        400,
      );
    }

    return c.json({ success: true });
  },
);

// GET /api/v1/users/@me - Get current user with latest admin status
// F020: Fetch updated user data to get latest admin status on token refresh
userRoutes.get("/@me", async (c) => {
  const userId = c.get("userId");

  try {
    // Fetch user from database
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json({ code: "USER_NOT_FOUND", message: "User not found" }, 404);
    }

    // Check if user is global admin (fresh from DB, not from JWT)
    const adminRecord = await db.query.globalAdmins.findFirst({
      where: and(
        eq(globalAdmins.userId, userId),
        isNull(globalAdmins.revokedAt),
      ),
    });
    const isGlobalAdmin = !!adminRecord;

    // Build response with all User fields
    const userData: User = {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName || user.username,
      avatarUrl: user.avatarUrl,
      status: (user.status || "offline") as PresenceStatus,
      customStatus: user.customStatus || null,
      isGlobalAdmin,
      emailVerified: user.emailVerified,
      passwordResetRequired: user.passwordResetRequired || false,
      suspendedAt: user.suspendedAt || null,
      suspendedUntil: user.suspendedUntil || null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };

    // Issue fresh CSRF token if missing (fixes session restoration without CSRF)
    const existingCsrf = getCookie(c, CSRF_TOKEN_COOKIE);
    if (!existingCsrf) {
      const csrfToken = generateCsrfToken();
      setCsrfCookie(c, csrfToken);
    }

    return c.json({ data: userData });
  } catch (error) {
    console.error("Failed to fetch user data:", error);
    return c.json(
      { code: "INTERNAL_ERROR", message: "Failed to fetch user data" },
      500,
    );
  }
});

export { userRoutes };
