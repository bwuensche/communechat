// Authentication routes

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from "@commune/utils";

import {
  registerUser,
  loginUser,
  refreshTokens,
  logoutUser,
  verifyEmail,
  resendVerification,
} from "./service";
import { serviceError } from "../../platform/route-helpers";
import {
  checkRateLimit,
  checkRateLimitGeneric,
  RATE_LIMITS,
} from "../../platform/redis";
import { authMiddleware } from "../../platform/auth-middleware";
import {
  setAuthCookies,
  clearAuthCookies,
  getCookie,
  REFRESH_TOKEN_COOKIE,
  generateCsrfToken,
  setCsrfCookie,
} from "../../platform/cookies";
import { markPublic } from "../../platform/auth-gate";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "auth"]);

import { getClientIp } from "@commune/gateway-shared";
import { getPlatformSettings } from "../admin/settings-service";

async function isRegistrationEnabled(): Promise<boolean> {
  if (process.env.REGISTRATION_ENABLED === "false") return false;
  const settings = await getPlatformSettings();
  return settings.registrationEnabled ?? true;
}

const authRoutes = new Hono()
  /**
   * Check whether user self-registration is currently enabled.
   * Used by the frontend to conditionally show/hide the register form.
   * @returns {200} { registrationEnabled: boolean }
   */
  .get("/registration-status", markPublic(), async (c) => {
    const registrationEnabled = await isRegistrationEnabled();
    return c.json({ registrationEnabled });
  })
  /**
   * Register a new user account. Creates an unverified user and sends a
   * verification email. Rate-limited by client IP.
   * @param {string} json.email - User email (normalized to lowercase)
   * @param {string} json.username - Unique username (normalized to lowercase, display casing preserved)
   * @param {string} json.password - Password (SHA-256 hash from client)
   * @returns {201} { message: string } - Verification email sent confirmation
   * @throws {400} EMAIL_EXISTS - Email already registered
   * @throws {400} USERNAME_EXISTS - Username already taken
   * @throws {403} REGISTRATION_DISABLED - Registration is currently disabled
   * @throws {429} RATE_LIMITED - Too many registration attempts from this IP
   * @throws {500} REGISTRATION_ERROR - Unexpected server error
   */
  .post(
    "/register",
    markPublic(),
    zValidator("json", registerSchema),
    async (c) => {
      // Check if registration is enabled (env var override + platform settings)
      const registrationEnabled = await isRegistrationEnabled();
      if (!registrationEnabled) {
        return c.json(
          {
            code: "REGISTRATION_DISABLED",
            message: "User registration is currently disabled.",
          },
          403,
        );
      }

      const ip = getClientIp(c);
      if (ip === null) {
        return c.json(
          { code: "RATE_LIMITED", message: "Cannot determine client address" },
          429,
        );
      }

      // Security: Rate limit registrations to prevent spam
      const rateLimit = await checkRateLimitGeneric(
        ip,
        "register",
        RATE_LIMITS.register,
      );
      if (!rateLimit.allowed) {
        return c.json(
          {
            code: "RATE_LIMITED",
            message: `Too many registration attempts. Please try again in ${Math.ceil(rateLimit.resetIn / 60)} minutes.`,
          },
          429,
        );
      }

      try {
        const { email, username, password } = c.req.valid("json");

        const result = await registerUser(email, username, password);

        if (!result.ok) return serviceError(c, result.error);

        return c.json(result.value, 201);
      } catch (error) {
        log.error("Registration error", { error });
        return c.json(
          {
            code: "REGISTRATION_ERROR",
            message:
              error instanceof Error ? error.message : "Registration failed",
          },
          500,
        );
      }
    },
  )
  /**
   * Verify a user's email address using a one-time token. On success, marks
   * the email as verified, generates auth tokens, and sets httpOnly cookies.
   * @param {string} json.token - Verification token from the email link
   * @returns {200} { user: User, expiresIn: number, tokens: TokenPair } - Authenticated session
   * @throws {400} VERIFICATION_TOKEN_INVALID - Token not found or already used
   */
  .post(
    "/verify-email",
    markPublic(),
    zValidator("json", verifyEmailSchema),
    async (c) => {
      const { token } = c.req.valid("json");

      const result = await verifyEmail(token);

      if (!result.ok) return serviceError(c, result.error);

      // Set httpOnly cookies for tokens
      const { tokens, user } = result.value;
      setAuthCookies(c, tokens.accessToken, tokens.refreshToken);

      // Set CSRF token cookie
      const csrfToken = generateCsrfToken();
      setCsrfCookie(c, csrfToken);

      // Return user info (tokens are in httpOnly cookies only)
      return c.json({
        user,
        expiresIn: tokens.expiresIn,
      });
    },
  )
  /**
   * Resend email verification link. Generates a new verification token and
   * sends it to the provided email. Does not reveal whether the email exists
   * (always returns a success-like message). Rate-limited by client IP.
   * @param {string} json.email - Email address to resend verification to
   * @returns {200} { message: string } - Generic success message
   * @throws {429} RATE_LIMITED - Too many resend attempts from this IP
   */
  .post(
    "/resend-verification",
    markPublic(),
    zValidator("json", resendVerificationSchema),
    async (c) => {
      const ip = getClientIp(c);
      if (ip === null) {
        return c.json(
          { code: "RATE_LIMITED", message: "Cannot determine client address" },
          429,
        );
      }

      // Security: Rate limit verification resends to prevent email bombing
      const rateLimit = await checkRateLimitGeneric(
        ip,
        "resendVerification",
        RATE_LIMITS.resendVerification,
      );
      if (!rateLimit.allowed) {
        return c.json(
          {
            code: "RATE_LIMITED",
            message: `Too many verification requests. Please try again in ${Math.ceil(rateLimit.resetIn / 60)} minutes.`,
          },
          429,
        );
      }

      const { email } = c.req.valid("json");

      const result = await resendVerification(email);

      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value);
    },
  )
  /**
   * Authenticate a user with email and password. On success, generates auth
   * tokens, sets httpOnly cookies, and records the login attempt in history.
   * Rate-limited by client IP.
   * @param {string} json.email - User email
   * @param {string} json.password - Password (SHA-256 hash from client)
   * @returns {200} { user: User, expiresIn: number, tokens: TokenPair }
   * @throws {401} INVALID_CREDENTIALS - Wrong email or password
   * @throws {403} EMAIL_NOT_VERIFIED - Email not yet verified
   * @throws {401} ACCOUNT_SUSPENDED - User account is suspended (F020)
   * @throws {401} PASSWORD_RESET_REQUIRED - Admin-forced password reset pending (F020)
   * @throws {429} RATE_LIMITED - Too many login attempts from this IP
   */
  .post("/login", markPublic(), zValidator("json", loginSchema), async (c) => {
    const ip = getClientIp(c);
    if (ip === null) {
      return c.json(
        { code: "RATE_LIMITED", message: "Cannot determine client address" },
        429,
      );
    }

    // Check rate limit
    const rateLimit = await checkRateLimit(ip);
    if (!rateLimit.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: `Too many login attempts. Please try again in ${Math.ceil(rateLimit.resetIn / 60)} minutes.`,
        },
        429,
      );
    }

    const { email, password } = c.req.valid("json");
    const result = await loginUser(
      email,
      password,
      ip,
      c.req.header("user-agent"),
    );

    if (!result.ok) return serviceError(c, result.error);

    // Set httpOnly cookies for tokens
    const { tokens, user } = result.value;
    setAuthCookies(c, tokens.accessToken, tokens.refreshToken);

    // Set CSRF token cookie
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);

    // Return user info and token expiry (tokens are in httpOnly cookies only)
    return c.json({
      user,
      expiresIn: tokens.expiresIn,
    });
  })
  /**
   * Refresh the access token using a refresh token. Reads the refresh token
   * from the httpOnly cookie first, falling back to the request body for
   * backward compatibility. Performs token rotation (old session deleted,
   * new tokens issued). Clears cookies on invalid token.
   * @param {string} [cookie.refreshToken] - Refresh token from httpOnly cookie
   * @param {string} [json.refreshToken] - Refresh token from request body (fallback)
   * @returns {200} { expiresIn: number, tokens: TokenPair }
   * @throws {400} MISSING_TOKEN - No refresh token provided
   * @throws {401} TOKEN_INVALID - Refresh token not found in session store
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
      // Fallback to body for backward compatibility. Validate shape and
      // bound length — a refresh JWT is ~200-400 chars; 1024 is generous.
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
        // No body / invalid JSON — fall through to MISSING_TOKEN below
      }
    }

    if (!refreshToken) {
      return c.json(
        { code: "MISSING_TOKEN", message: "Refresh token required" },
        400,
      );
    }

    const result = await refreshTokens(refreshToken);

    if (!result.ok) {
      // Clear cookies on invalid token
      clearAuthCookies(c);
      return serviceError(c, result.error);
    }

    // Set new cookies
    setAuthCookies(c, result.value.accessToken, result.value.refreshToken);

    // Refresh CSRF token as well
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);

    // Return expiry info (tokens are in httpOnly cookies only)
    return c.json({
      expiresIn: result.value.expiresIn,
    });
  })
  /**
   * Log out the current user. Clears httpOnly auth cookies and invalidates
   * the refresh token session in Redis. Requires authentication. Always
   * clears cookies even if the refresh token is missing or already invalid.
   * @returns {200} { success: true }
   */
  .post("/logout", authMiddleware, async (c) => {
    // Try to get refresh token from cookie first, then header for backward compatibility
    let refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE);
    if (!refreshToken) {
      refreshToken = c.req.header("x-refresh-token");
    }

    // Always clear cookies, even if we can't find the refresh token
    clearAuthCookies(c);

    if (refreshToken) {
      try {
        await logoutUser(refreshToken);
      } catch (error) {
        log.error("Logout error", { error });
        // Continue anyway - session may already be invalid
      }
    }

    return c.json({ success: true });
  });

export { authRoutes };
