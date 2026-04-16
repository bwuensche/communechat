// Admin-specific auth routes
// Authenticates AND verifies global admin status at login

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import {
  db,
  users,
  userCredentials,
  globalAdmins,
  userLoginHistory,
} from "@commune/db";
import { eq, and, isNull } from "drizzle-orm";
import {
  generateTokenPair,
  setAuthCookies,
  clearAuthCookies,
  generateCsrfToken,
  setCsrfCookie,
  storeSession,
  getSession,
  deleteSession,
  checkRateLimit,
  checkRateLimitGeneric,
  getCookie,
  REFRESH_TOKEN_COOKIE,
  ABSOLUTE_SESSION_TTL,
  markPublic,
  hashPassword,
  verifyPassword,
  passwordNeedsRehash,
  getClientIp,
} from "@commune/gateway-shared";
import type { PresenceStatus, VisibilityOption } from "@commune/types";
import { createLogger } from "@commune/utils/logger";
import { nanoid } from "nanoid";
import { authMiddleware } from "../../platform/auth-middleware";

const authLog = createLogger("admin-auth");

// Validation schemas
const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

/**
 * Check if a user is an active global admin
 */
async function isGlobalAdmin(userId: string): Promise<boolean> {
  const admin = await db.query.globalAdmins.findFirst({
    where: and(eq(globalAdmins.userId, userId), isNull(globalAdmins.revokedAt)),
  });
  return !!admin;
}

/**
 * Record a login attempt in the login history table
 */
async function recordLoginAttempt(
  userId: string | null,
  success: boolean,
  failureReason?: string,
  ipAddress?: string,
  userAgent?: string,
): Promise<void> {
  if (!userId) {
    authLog.warn("Login attempt for non-existent user, skipping audit record", {
      success,
      failureReason,
      ipAddress,
    });
    return;
  }

  try {
    await db.insert(userLoginHistory).values({
      userId,
      ipAddress: ipAddress || "0.0.0.0",
      userAgent: userAgent || null,
      success,
      failureReason: failureReason || null,
      createdAt: new Date(),
    });
  } catch (error) {
    authLog.error("Failed to record login attempt", { error, userId, success });
  }
}

const authRoutes = new Hono()
  /**
   * Admin login - validates credentials and verifies global admin status.
   * Non-admins get 403 even with valid credentials.
   * @param {string} json.email - Admin email
   * @param {string} json.password - Password (SHA-256 hash from client)
   * @returns {200} { user, expiresIn, tokens }
   * @throws {401} INVALID_CREDENTIALS
   * @throws {401} ACCOUNT_SUSPENDED
   * @throws {403} NOT_ADMIN - Valid user but not a global admin
   * @throws {429} RATE_LIMITED
   */
  .post("/login", markPublic(), zValidator("json", loginSchema), async (c) => {
    const ip = getClientIp(c);
    if (ip === null) {
      return c.json(
        { code: "RATE_LIMITED", message: "Cannot determine client address" },
        429,
      );
    }
    const userAgent = c.req.header("user-agent");

    // Check rate limit
    const rateLimitResult = await checkRateLimit(ip);
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: `Too many login attempts. Please try again in ${Math.ceil(rateLimitResult.resetIn / 60)} minutes.`,
        },
        429,
      );
    }

    const { email, password } = c.req.valid("json");
    const normalizedEmail = email.toLowerCase();

    // Find user by email (JOIN actors + userCredentials)
    const rows = await db
      .select({
        user: users,
        credential: userCredentials,
      })
      .from(userCredentials)
      .innerJoin(users, eq(users.id, userCredentials.actorId))
      .where(eq(userCredentials.email, normalizedEmail));

    const row = rows[0];

    if (!row) {
      await recordLoginAttempt(null, false, "USER_NOT_FOUND", ip, userAgent);
      return c.json(
        { code: "INVALID_CREDENTIALS", message: "Invalid email or password" },
        401,
      );
    }

    const { user, credential } = row;

    // Check if user is suspended
    if (credential.suspendedAt) {
      await recordLoginAttempt(
        user.id,
        false,
        "ACCOUNT_SUSPENDED",
        ip,
        userAgent,
      );
      return c.json(
        {
          code: "ACCOUNT_SUSPENDED",
          message: "Your account has been suspended",
        },
        401,
      );
    }

    // Verify password (uses shared Argon2id verify with concurrency limiting)
    const validPassword = await verifyPassword(
      credential.passwordHash,
      password,
    );

    if (!validPassword) {
      await recordLoginAttempt(
        user.id,
        false,
        "INVALID_PASSWORD",
        ip,
        userAgent,
      );
      return c.json(
        { code: "INVALID_CREDENTIALS", message: "Invalid email or password" },
        401,
      );
    }

    // Progressive rehash: update hash if argon2 params have changed
    if (passwordNeedsRehash(credential.passwordHash)) {
      hashPassword(password)
        .then(async (newHash) => {
          await db
            .update(userCredentials)
            .set({ passwordHash: newHash })
            .where(eq(userCredentials.actorId, user.id));
          authLog.info("Password rehashed with updated parameters", {
            userId: user.id,
          });
        })
        .catch((e) => {
          authLog.warn("Background password rehash failed", {
            error: e,
            userId: user.id,
          });
        });
    }

    // Check email verification
    if (!credential.emailVerified) {
      await recordLoginAttempt(
        user.id,
        false,
        "EMAIL_NOT_VERIFIED",
        ip,
        userAgent,
      );
      return c.json(
        {
          code: "EMAIL_NOT_VERIFIED",
          message: "Please verify your email before logging in",
        },
        403,
      );
    }

    // Check password reset required
    if (credential.passwordResetRequired) {
      await recordLoginAttempt(
        user.id,
        false,
        "PASSWORD_RESET_REQUIRED",
        ip,
        userAgent,
      );
      return c.json(
        {
          code: "PASSWORD_RESET_REQUIRED",
          message: "You must reset your password before logging in",
        },
        401,
      );
    }

    // ADMIN CHECK: Verify user is a global admin
    const admin = await isGlobalAdmin(user.id);
    if (!admin) {
      await recordLoginAttempt(user.id, false, "NOT_ADMIN", ip, userAgent);
      return c.json(
        {
          code: "NOT_ADMIN",
          message: "This login is restricted to platform administrators",
        },
        403,
      );
    }

    // Generate tokens
    const tokens = await generateTokenPair(user.id);
    await storeSession(tokens.refreshToken, {
      userId: user.id,
      deviceId: nanoid(),
      createdAt: new Date().toISOString(),
    });

    // Record successful login
    await recordLoginAttempt(user.id, true, undefined, ip, userAgent);

    // Set httpOnly cookies
    setAuthCookies(c, tokens.accessToken, tokens.refreshToken);

    // Set CSRF token cookie
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);

    return c.json({
      user: {
        id: user.id,
        email: credential.email,
        username: user.username,
        displayName: user.displayName || user.username,
        avatarUrl: user.avatarUrl,
        status: (user.status || "offline") as PresenceStatus,
        customStatus: user.customStatus || null,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        isGlobalAdmin: true,
      },
      expiresIn: tokens.expiresIn,
    });
  })

  /**
   * Refresh access token. Reads refresh token from cookie or body.
   * Verifies the user is still a global admin before issuing new tokens.
   * @returns {200} { expiresIn, tokens }
   * @throws {400} MISSING_TOKEN
   * @throws {401} TOKEN_INVALID
   * @throws {401} TOKEN_EXPIRED - Absolute session timeout exceeded
   * @throws {403} NOT_ADMIN - User is no longer an admin
   * @throws {429} RATE_LIMITED - Too many refresh attempts from this IP
   */
  .post("/refresh", markPublic(), async (c) => {
    // Rate-limit refresh attempts to prevent token-grinding attacks
    const ip = getClientIp(c);
    if (ip !== null) {
      const rateLimitResult = await checkRateLimitGeneric(ip, "refresh", {
        maxAttempts: 10,
        windowSeconds: 60,
      });
      if (!rateLimitResult.allowed) {
        return c.json(
          {
            code: "RATE_LIMITED",
            message: "Too many refresh attempts",
          },
          429,
        );
      }
    }

    // Try to get refresh token from cookie first, then fallback to body
    let refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE);

    if (!refreshToken) {
      try {
        const body = await c.req.json();
        refreshToken = body.refreshToken;
      } catch {
        // No body provided
      }
    }

    if (!refreshToken) {
      return c.json(
        { code: "MISSING_TOKEN", message: "Refresh token required" },
        400,
      );
    }

    // Get session from Redis
    const session = await getSession(refreshToken);
    if (!session) {
      clearAuthCookies(c);
      return c.json(
        { code: "TOKEN_INVALID", message: "Invalid refresh token" },
        401,
      );
    }

    // Check absolute session timeout (30 days from creation)
    const sessionAge =
      (Date.now() - new Date(session.createdAt).getTime()) / 1000;
    if (sessionAge > ABSOLUTE_SESSION_TTL) {
      await deleteSession(refreshToken, session.userId);
      clearAuthCookies(c);
      return c.json(
        {
          code: "TOKEN_EXPIRED",
          message: "Session expired. Please log in again.",
        },
        401,
      );
    }

    // Delete old session (token rotation)
    await deleteSession(refreshToken, session.userId);

    // Verify user is still a global admin
    const admin = await isGlobalAdmin(session.userId);
    if (!admin) {
      clearAuthCookies(c);
      return c.json(
        {
          code: "NOT_ADMIN",
          message: "Your admin privileges have been revoked",
        },
        403,
      );
    }

    // Generate new tokens
    const tokens = await generateTokenPair(session.userId);

    // Store new session — preserve original creation time for absolute timeout
    await storeSession(tokens.refreshToken, {
      userId: session.userId,
      deviceId: session.deviceId,
      createdAt: session.createdAt,
    });

    // Set new cookies
    setAuthCookies(c, tokens.accessToken, tokens.refreshToken);

    // Refresh CSRF token
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);

    return c.json({
      expiresIn: tokens.expiresIn,
    });
  })

  /**
   * Log out the current admin user. Clears cookies and invalidates session.
   * @returns {200} { success: true }
   */
  .post("/logout", authMiddleware, async (c) => {
    let refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE);
    if (!refreshToken) {
      refreshToken = c.req.header("x-refresh-token");
    }

    // Always clear cookies
    clearAuthCookies(c);

    if (refreshToken) {
      try {
        await deleteSession(refreshToken);
      } catch (error) {
        authLog.error("Logout session deletion failed", { error });
      }
    }

    return c.json({ success: true });
  })

  /**
   * Issue a CSRF token cookie. Public endpoint (no auth required).
   * @returns {200} { csrfToken }
   */
  .get("/csrf-token", markPublic(), async (c) => {
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);
    return c.json({ csrfToken });
  });

export { authRoutes };
