// User API routes (F013 - for DM discovery)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { userSearchQuerySchema } from "@commune/utils";
import { db, users, globalAdmins } from "@commune/db";
import { like, and, ne, eq, isNull } from "drizzle-orm";
import type { User, PresenceStatus, VisibilityOption } from "@commune/types";
import { authMiddleware } from "../middleware/auth-middleware";
import { changePassword, updateProfile } from "../services/auth-service";
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";
import {
  uploadUserAvatar,
  deleteUserAvatar,
  validateUserAvatar,
  UploadError,
} from "../lib/s3";
import { resizeAvatar } from "../lib/image";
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
      showActivityStatus: (user.showActivityStatus ||
        "everyone") as VisibilityOption,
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

// F034: Profile update schema
const updateProfileSchema = z.object({
  displayName: z
    .string()
    .min(1, "Display name must be at least 1 character")
    .max(64, "Display name must be at most 64 characters")
    .optional(),
  customStatus: z
    .string()
    .max(128, "Custom status must be at most 128 characters")
    .nullable()
    .optional(),
  showActivityStatus: z.enum(["everyone", "friends", "nobody"]).optional(),
});

// PATCH /api/v1/users/@me - Update current user profile (F034)
userRoutes.patch("/@me", zValidator("json", updateProfileSchema), async (c) => {
  const userId = c.get("userId");
  const updates = c.req.valid("json");

  // Nothing to update
  if (Object.keys(updates).length === 0) {
    return c.json(
      { code: "INVALID_REQUEST", message: "No fields to update" },
      400,
    );
  }

  const result = await updateProfile(userId, updates);

  if (!result.ok) {
    return c.json(
      { code: result.error.code, message: result.error.message },
      400,
    );
  }

  return c.json({ data: result.value });
});

// POST /api/v1/users/@me/avatar - Upload avatar (F034)
userRoutes.post("/@me/avatar", async (c) => {
  const userId = c.get("userId");

  try {
    // Parse multipart form data
    const formData = await c.req.formData();
    const avatarFile = formData.get("avatar");

    if (!avatarFile || !(avatarFile instanceof File)) {
      return c.json(
        { code: "INVALID_REQUEST", message: "No avatar file provided" },
        400,
      );
    }

    // Validate file
    try {
      validateUserAvatar(avatarFile);
    } catch (error) {
      if (error instanceof UploadError) {
        return c.json({ code: error.code, message: error.message }, 400);
      }
      throw error;
    }

    // Convert to buffer
    const buffer = Buffer.from(await avatarFile.arrayBuffer());

    // Resize to 256x256 square JPEG
    const resizedBuffer = await resizeAvatar(buffer, 256);
    if (!resizedBuffer) {
      return c.json(
        { code: "INVALID_IMAGE", message: "Failed to process image" },
        400,
      );
    }

    // Upload to S3
    const { url } = await uploadUserAvatar(resizedBuffer, userId, "image/jpeg");

    // Update user profile with new avatar URL
    const result = await updateProfile(userId, { avatarUrl: url });

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        500,
      );
    }

    return c.json({ data: { avatarUrl: url } });
  } catch (error) {
    console.error("Avatar upload failed:", error);
    if (error instanceof UploadError) {
      return c.json({ code: error.code, message: error.message }, 400);
    }
    return c.json(
      { code: "UPLOAD_FAILED", message: "Failed to upload avatar" },
      500,
    );
  }
});

// DELETE /api/v1/users/@me/avatar - Remove avatar (F034)
userRoutes.delete("/@me/avatar", async (c) => {
  const userId = c.get("userId");

  try {
    // Delete from S3 (best effort)
    await deleteUserAvatar(userId);

    // Update user profile to remove avatar URL
    const result = await updateProfile(userId, { avatarUrl: null });

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        500,
      );
    }

    return c.json({ data: { avatarUrl: null } });
  } catch (error) {
    console.error("Avatar delete failed:", error);
    return c.json(
      { code: "DELETE_FAILED", message: "Failed to remove avatar" },
      500,
    );
  }
});

export { userRoutes };
