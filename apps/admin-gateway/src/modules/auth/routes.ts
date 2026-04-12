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
import argon2 from "argon2";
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
  resetRateLimit,
  getCookie,
  REFRESH_TOKEN_COOKIE,
  markPublic,
} from "@commune/gateway-shared";
import type { PresenceStatus, VisibilityOption } from "@commune/types";
import { createLogger } from "@commune/utils/logger";
import { nanoid } from "nanoid";
import { authMiddleware } from "../../platform/auth-middleware";

const authLog = createLogger("admin-auth");

// Validation schemas
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Validate IP address format
const IPV4_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const IPV6_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:[a-fA-F0-9]{1,4}:){7}[a-fA-F0-9]{1,4}$|^::(?:[a-fA-F0-9]{1,4}:){0,6}[a-fA-F0-9]{1,4}$|^(?:[a-fA-F0-9]{1,4}:){1,6}::$/;

function isValidIp(ip: string): boolean {
  return IPV4_REGEX.test(ip) || IPV6_REGEX.test(ip);
}

// Prefer x-real-ip (set by the closest reverse proxy, e.g. nginx/Traefik)
// over x-forwarded-for (which can be appended to by upstream clients).
// Note: proper proxy trust configuration should be handled at the infrastructure level.
function getClientIp(c: {
  req: { header: (name: string) => string | undefined };
}): string {
  const realIp = c.req.header("x-real-ip");
  if (realIp && isValidIp(realIp)) {
    return realIp;
  }
  const forwardedFor = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFor && isValidIp(forwardedFor)) {
    return forwardedFor;
  }
  return "unknown";
}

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
  // userLoginHistory.userId is NOT NULL with FK to actors — skip recording
  // for non-existent users (e.g., login attempt with unknown email)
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

    // Verify password
    let validPassword: boolean;
    try {
      validPassword = await argon2.verify(credential.passwordHash, password);
    } catch (error) {
      authLog.error("Password verification failed", { error });
      validPassword = false;
    }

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

    // Reset rate limit on successful login
    await resetRateLimit(ip);

    // Generate tokens with admin flag
    const tokens = await generateTokenPair(user.id, true);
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
   * @throws {403} NOT_ADMIN - User is no longer an admin
   */
  .post("/refresh", markPublic(), async (c) => {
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

    // Delete old session (token rotation)
    await deleteSession(refreshToken);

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

    // Generate new tokens with admin flag
    const tokens = await generateTokenPair(session.userId, true);

    // Store new session
    await storeSession(tokens.refreshToken, {
      userId: session.userId,
      deviceId: session.deviceId,
      createdAt: new Date().toISOString(),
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
