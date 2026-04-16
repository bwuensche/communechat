// Admin-specific auth routes
// Authenticates AND verifies global admin status at login

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { loginSchema } from "@commune/utils";
import { db, users, userCredentials, userLoginHistory } from "@commune/db";
import { eq } from "drizzle-orm";
import { isGlobalAdmin } from "../../platform/global-admin";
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
  verifyPasswordConstantTime,
  maybeRehashInBackground,
  checkPerAccountLoginRateLimit,
  PasswordHashSaturatedError,
  getClientIp,
  AUDIENCES,
} from "@commune/gateway-shared";
import type { PresenceStatus } from "@commune/types";
import { createLogger } from "@commune/utils/logger";
import { nanoid } from "nanoid";
import { authMiddleware } from "../../platform/auth-middleware";

const authLog = createLogger("admin-auth");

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

    // Per-IP rate limit (broad brute-force guard)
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

    // PERF-008 / SEC-010: per-account rate limit blocks credential stuffing
    // across rotating IPs and account-existence probing.
    const accountRate = await checkPerAccountLoginRateLimit(normalizedEmail);
    if (!accountRate.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: `Too many login attempts for this account. Please try again in ${Math.ceil(accountRate.resetIn / 60)} minutes.`,
        },
        429,
      );
    }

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

    // SEC-005 / PERF-013: verify password first with timing equalization —
    // unknown emails run a full argon2 verify against a dummy hash so the
    // response latency doesn't leak account existence. Also runs password
    // BEFORE suspension/admin/verified checks so those account states are
    // never revealed to an unauthenticated attacker (SEC-004).
    let validPassword: boolean;
    try {
      validPassword = await verifyPasswordConstantTime(
        row?.credential.passwordHash ?? null,
        password,
      );
    } catch (e) {
      if (e instanceof PasswordHashSaturatedError) {
        return c.json(
          {
            code: "SERVICE_UNAVAILABLE",
            message:
              "Authentication temporarily unavailable, please retry shortly",
          },
          503,
        );
      }
      throw e;
    }

    if (!row || !validPassword) {
      await recordLoginAttempt(
        row?.user.id ?? null,
        false,
        row ? "INVALID_PASSWORD" : "USER_NOT_FOUND",
        ip,
        userAgent,
      );
      return c.json(
        { code: "INVALID_CREDENTIALS", message: "Invalid email or password" },
        401,
      );
    }

    const { user, credential } = row;

    // Post-password account-status checks (only reachable after a valid password).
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

    // Progressive rehash — opportunistic, gated by semaphore saturation.
    maybeRehashInBackground({
      storedHash: credential.passwordHash,
      password,
      userId: user.id,
      onRehash: async (newHash) => {
        await db
          .update(userCredentials)
          .set({ passwordHash: newHash })
          .where(eq(userCredentials.actorId, user.id));
      },
    });

    // ADMIN CHECK: Verify user is a global admin AFTER password check so
    // admin status is not leaked to an unauthenticated attacker.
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
    const tokens = await generateTokenPair(user.id, {
      audience: AUDIENCES.admin,
    });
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

    // Try to get refresh token from cookie first, then fallback to body.
    // Shape/length-guard the body value (refresh JWTs are ~200-400 chars).
    let refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE);

    if (!refreshToken) {
      try {
        const body = (await c.req.json()) as unknown;
        const candidate =
          body &&
          typeof body === "object" &&
          "refreshToken" in body &&
          typeof (body as { refreshToken: unknown }).refreshToken === "string"
            ? (body as { refreshToken: string }).refreshToken
            : undefined;
        if (candidate && candidate.length > 0 && candidate.length <= 1024) {
          refreshToken = candidate;
        }
      } catch {
        // No body / invalid JSON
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

    // Verify user is still a global admin BEFORE rotating tokens so a
    // revoked admin cannot extend their own session.
    const admin = await isGlobalAdmin(session.userId);
    if (!admin) {
      // Old session is still removed — revoked admin should lose access now.
      await deleteSession(refreshToken, session.userId);
      clearAuthCookies(c);
      return c.json(
        {
          code: "NOT_ADMIN",
          message: "Your admin privileges have been revoked",
        },
        403,
      );
    }

    // SEC-002: generate + store the new session BEFORE deleting the old one
    // so a transient Redis error can never leave the user session-less.
    // Rotated admin tokens keep the admin-scoped audience (SEC-008).
    const tokens = await generateTokenPair(session.userId, {
      audience: AUDIENCES.admin,
    });
    await storeSession(tokens.refreshToken, {
      userId: session.userId,
      deviceId: session.deviceId,
      createdAt: session.createdAt,
    });

    // Best-effort old-session cleanup (TTL will reap it regardless).
    try {
      await deleteSession(refreshToken, session.userId);
    } catch (error) {
      authLog.warn("Failed to delete old admin session after rotation", {
        error,
        userId: session.userId,
      });
    }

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
