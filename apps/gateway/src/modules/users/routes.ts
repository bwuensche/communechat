// User API routes (F013 - for DM discovery)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { userSearchQuerySchema } from "@commune/utils";
import { db, actors, userCredentials, globalAdmins } from "@commune/db";
import { like, and, ne, eq, isNull } from "drizzle-orm";
import type { User, PresenceStatus, VisibilityOption } from "@commune/types";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";
import { escapeLikePattern } from "@commune/gateway-shared";
import { changePassword, updateProfile } from "../auth/service";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import {
  uploadUserAvatar,
  deleteUserAvatar,
  validateUserAvatar,
  UploadError,
} from "../../platform/s3";
import { resizeAvatar } from "../../platform/image";
import {
  getCookie,
  CSRF_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  generateCsrfToken,
  setCsrfCookie,
} from "../../platform/cookies";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "users"]);

// Password change schema - expects SHA-256 hex hashes (64 characters)
const changePasswordSchema = z.object({
  currentPassword: z.string().length(64, "Invalid password hash format"),
  newPassword: z.string().length(64, "Invalid password hash format"),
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

const userRoutes = new Hono()
  // All user routes require authentication
  .use("*", authMiddleware)

  /**
   * Search users by username for DM discovery (F013). Performs a
   * case-insensitive partial match and excludes the current user.
   * @param {string} query.q - Search query (matched against username with LIKE)
   * @param {number} query.limit - Maximum number of results
   * @returns {200} { users: Array<{ id, username, displayName, avatarUrl, status }> }
   * @throws {500} SEARCH_FAILED - Database query error
   */
  .get("/search", zValidator("query", userSearchQuerySchema), async (c) => {
    const userId = c.get("userId");
    const { q, limit } = c.req.valid("query");

    // Rate limit user search to prevent enumeration
    const rl = await checkRateLimitGeneric(
      userId,
      "userSearch",
      RATE_LIMITS.userSearch,
    );
    if (!rl.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Too many search requests. Try again shortly.",
        },
        429,
      );
    }

    try {
      // Escape LIKE special characters to prevent pattern injection
      const safeQuery = escapeLikePattern(q);

      // Search for users by username (case-insensitive)
      const results = await db
        .select({
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
          status: actors.status,
        })
        .from(actors)
        .where(
          and(
            like(actors.username, `%${safeQuery}%`),
            ne(actors.id, userId), // Exclude the current user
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
      log.error("User search failed", { error });
      return c.json(
        { code: "SEARCH_FAILED", message: "Failed to search users" },
        500,
      );
    }
  })

  /**
   * Change the authenticated user's password. Expects SHA-256 hex hashes
   * (64 chars) for both current and new passwords. Verifies current password
   * against Argon2id hash in DB. Clears any forced password reset flag on
   * success. Rate-limited per user.
   * @param {string} json.currentPassword - Current password SHA-256 hash (64 chars)
   * @param {string} json.newPassword - New password SHA-256 hash (64 chars)
   * @returns {200} { success: true }
   * @throws {400} INVALID_CREDENTIALS - Current password is incorrect or user not found
   * @throws {429} RATE_LIMITED - Too many password change attempts
   */
  .post("/me/password", zValidator("json", changePasswordSchema), async (c) => {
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

    // Try to read refresh token from cookie to preserve current session.
    // The cookie may not be present (path-restricted to /api/v1/auth),
    // in which case all sessions including the current one are invalidated.
    const refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE);

    const result = await changePassword(
      userId,
      currentPassword,
      newPassword,
      refreshToken,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ success: true });
  })

  /**
   * Get the authenticated user's full profile with fresh admin status from
   * the database (not from JWT). Issues a CSRF cookie if one is missing,
   * fixing session restoration without CSRF (F020).
   * @returns {200} { data: User } - Full user object including isGlobalAdmin, suspendedAt, etc.
   * @throws {404} USER_NOT_FOUND - User ID from token not found in database
   * @throws {500} INTERNAL_ERROR - Database query error
   */
  .get("/@me", async (c) => {
    const userId = c.get("userId");

    try {
      // Fetch actor + credentials from database
      const rows = await db
        .select({ user: actors, credential: userCredentials })
        .from(actors)
        .leftJoin(userCredentials, eq(actors.id, userCredentials.actorId))
        .where(eq(actors.id, userId));

      const row = rows[0];
      if (!row) {
        return c.json(
          { code: "USER_NOT_FOUND", message: "User not found" },
          404,
        );
      }

      const { user, credential } = row;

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
        email: credential?.email || "",
        username: user.username,
        displayName: user.displayName || user.username,
        avatarUrl: user.avatarUrl,
        status: (user.status || "offline") as PresenceStatus,
        customStatus: user.customStatus || null,
        showActivityStatus: (user.showActivityStatus ||
          "everyone") as VisibilityOption,
        isGlobalAdmin,
        emailVerified: credential?.emailVerified || false,
        passwordResetRequired: credential?.passwordResetRequired || false,
        suspendedAt: credential?.suspendedAt || null,
        suspendedUntil: credential?.suspendedUntil || null,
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
      log.error("Failed to fetch user data", { error });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch user data" },
        500,
      );
    }
  })

  /**
   * Update the authenticated user's profile fields (F034). At least one
   * field must be provided.
   * @param {string} [json.displayName] - Display name (1-64 chars)
   * @param {string|null} [json.customStatus] - Custom status text (max 128 chars, null to clear)
   * @param {"everyone"|"friends"|"nobody"} [json.showActivityStatus] - Activity status visibility
   * @returns {200} { data: User } - Updated user object
   * @throws {400} INVALID_REQUEST - No fields provided
   * @throws {400} INVALID_CREDENTIALS - User not found (from service layer)
   */
  .patch("/@me", zValidator("json", updateProfileSchema), async (c) => {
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

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ data: result.value });
  })

  /**
   * Upload a new avatar for the authenticated user (F034). Accepts multipart
   * form data with an "avatar" file field. Validates file type/size, resizes
   * to 256x256 JPEG, uploads to S3, and updates the user's avatarUrl.
   * @param {File} formData.avatar - Image file (validated by validateUserAvatar)
   * @returns {200} { data: { avatarUrl: string } } - New avatar URL
   * @throws {400} INVALID_REQUEST - No avatar file provided
   * @throws {400} FILE_TOO_LARGE | INVALID_FILE_TYPE - File validation errors
   * @throws {400} INVALID_IMAGE - Image processing failed
   * @throws {500} UPLOAD_FAILED - S3 upload or profile update error
   */
  .post("/@me/avatar", async (c) => {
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
      await uploadUserAvatar(resizedBuffer, userId, "image/jpeg");

      // Store the proxy URL in avatarUrl — the avatar proxy route serves the image
      const avatarUrl = `/api/v1/avatars/${userId}`;
      const result = await updateProfile(userId, { avatarUrl });

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ data: { avatarUrl } });
    } catch (error) {
      log.error("Avatar upload failed", { error });
      if (error instanceof UploadError) {
        return c.json({ code: error.code, message: error.message }, 400);
      }
      return c.json(
        { code: "UPLOAD_FAILED", message: "Failed to upload avatar" },
        500,
      );
    }
  })

  /**
   * Remove the authenticated user's avatar (F034). Deletes the file from
   * S3 (best effort) and sets avatarUrl to null in the database.
   * @returns {200} { data: { avatarUrl: null } }
   * @throws {500} DELETE_FAILED - S3 deletion or profile update error
   */
  .delete("/@me/avatar", async (c) => {
    const userId = c.get("userId");

    try {
      // Delete from S3 (best effort)
      await deleteUserAvatar(userId);

      // Update user profile to remove avatar URL
      const result = await updateProfile(userId, { avatarUrl: null });

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ data: { avatarUrl: null } });
    } catch (error) {
      log.error("Avatar delete failed", { error });
      return c.json(
        { code: "DELETE_FAILED", message: "Failed to remove avatar" },
        500,
      );
    }
  });

export { userRoutes };
