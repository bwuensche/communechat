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
import {
  checkRateLimit,
  resetRateLimit,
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

// Validate IP address format (IPv4 or IPv6)
// IP addresses have fixed max length (15 chars IPv4, 39 chars IPv6)
const IPV4_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const IPV6_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:[a-fA-F0-9]{1,4}:){7}[a-fA-F0-9]{1,4}$|^::(?:[a-fA-F0-9]{1,4}:){0,6}[a-fA-F0-9]{1,4}$|^(?:[a-fA-F0-9]{1,4}:){1,6}::$/;

function isValidIp(ip: string): boolean {
  return IPV4_REGEX.test(ip) || IPV6_REGEX.test(ip);
}

// Helper to get client IP with validation
// Note: X-Forwarded-For can be spoofed - only trust when behind a known proxy
function getClientIp(c: {
  req: { header: (name: string) => string | undefined };
}): string {
  const forwardedFor = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFor && isValidIp(forwardedFor)) {
    return forwardedFor;
  }

  const realIp = c.req.header("x-real-ip");
  if (realIp && isValidIp(realIp)) {
    return realIp;
  }

  // Return 'unknown' if no valid IP found - rate limiting will use a fallback
  return "unknown";
}

const authRoutes = new Hono()
  /**
   * Register a new user account. Creates an unverified user and sends a
   * verification email. Rate-limited by client IP.
   * @param {string} json.email - User email (normalized to lowercase)
   * @param {string} json.username - Unique username (normalized to lowercase, display casing preserved)
   * @param {string} json.password - Password (SHA-256 hash from client)
   * @returns {201} { message: string } - Verification email sent confirmation
   * @throws {400} EMAIL_EXISTS - Email already registered
   * @throws {400} USERNAME_EXISTS - Username already taken
   * @throws {429} RATE_LIMITED - Too many registration attempts from this IP
   * @throws {500} REGISTRATION_ERROR - Unexpected server error
   */
  .post("/register", zValidator("json", registerSchema), async (c) => {
    const ip = getClientIp(c);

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

      if (!result.ok) {
        const { code, message } = result.error;
        if (code === "EMAIL_EXISTS" || code === "USERNAME_EXISTS") {
          return c.json({ code, message }, 400);
        }
        return c.json({ code, message }, 400);
      }

      return c.json(result.value, 201);
    } catch (error) {
      console.error("Registration error:", error);
      return c.json(
        {
          code: "REGISTRATION_ERROR",
          message:
            error instanceof Error ? error.message : "Registration failed",
        },
        500,
      );
    }
  })
  /**
   * Verify a user's email address using a one-time token. On success, marks
   * the email as verified, generates auth tokens, and sets httpOnly cookies.
   * @param {string} json.token - Verification token from the email link
   * @returns {200} { user: User, expiresIn: number, tokens: TokenPair } - Authenticated session
   * @throws {400} VERIFICATION_TOKEN_INVALID - Token not found or already used
   */
  .post("/verify-email", zValidator("json", verifyEmailSchema), async (c) => {
    const { token } = c.req.valid("json");

    const result = await verifyEmail(token);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        400,
      );
    }

    // Set httpOnly cookies for tokens
    const { tokens, user } = result.value;
    setAuthCookies(c, tokens.accessToken, tokens.refreshToken);

    // Set CSRF token cookie
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);

    // Return user info (and tokens for backward compatibility)
    return c.json({
      user,
      expiresIn: tokens.expiresIn,
      // TODO: Remove after frontend migration
      tokens,
    });
  })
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
    zValidator("json", resendVerificationSchema),
    async (c) => {
      const ip = getClientIp(c);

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

      if (!result.ok) {
        return c.json(
          { code: result.error.code, message: result.error.message },
          400,
        );
      }

      return c.json(result.value);
    },
  )
  /**
   * Authenticate a user with email and password. On success, generates auth
   * tokens, sets httpOnly cookies, resets the login rate limiter, and records
   * the login attempt in history. Rate-limited by client IP.
   * @param {string} json.email - User email
   * @param {string} json.password - Password (SHA-256 hash from client)
   * @returns {200} { user: User, expiresIn: number, tokens: TokenPair }
   * @throws {401} INVALID_CREDENTIALS - Wrong email or password
   * @throws {403} EMAIL_NOT_VERIFIED - Email not yet verified
   * @throws {401} ACCOUNT_SUSPENDED - User account is suspended (F020)
   * @throws {401} PASSWORD_RESET_REQUIRED - Admin-forced password reset pending (F020)
   * @throws {429} RATE_LIMITED - Too many login attempts from this IP
   */
  .post("/login", zValidator("json", loginSchema), async (c) => {
    const ip = getClientIp(c);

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
    const result = await loginUser(email, password);

    if (!result.ok) {
      const { code, message } = result.error;
      if (code === "INVALID_CREDENTIALS") {
        return c.json({ code, message }, 401);
      }
      if (code === "EMAIL_NOT_VERIFIED") {
        return c.json({ code, message }, 403);
      }
      return c.json({ code, message }, 401);
    }

    // Reset rate limit on successful login
    await resetRateLimit(ip);

    // Set httpOnly cookies for tokens
    const { tokens, user } = result.value;
    setAuthCookies(c, tokens.accessToken, tokens.refreshToken);

    // Set CSRF token cookie
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);

    // Return user info and token expiry (but not the tokens themselves)
    return c.json({
      user,
      expiresIn: tokens.expiresIn,
      // Include tokens for backward compatibility during migration
      // TODO: Remove tokens from response after frontend migration complete
      tokens,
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
   */
  .post("/refresh", async (c) => {
    // Try to get refresh token from cookie first, then fallback to body
    let refreshToken = getCookie(c, REFRESH_TOKEN_COOKIE);

    if (!refreshToken) {
      // Fallback to body for backward compatibility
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

    const result = await refreshTokens(refreshToken);

    if (!result.ok) {
      // Clear cookies on invalid token
      clearAuthCookies(c);
      return c.json(
        { code: result.error.code, message: result.error.message },
        401,
      );
    }

    // Set new cookies
    setAuthCookies(c, result.value.accessToken, result.value.refreshToken);

    // Refresh CSRF token as well
    const csrfToken = generateCsrfToken();
    setCsrfCookie(c, csrfToken);

    // Return expiry info (and tokens for backward compatibility)
    return c.json({
      expiresIn: result.value.expiresIn,
      // TODO: Remove after frontend migration
      tokens: result.value,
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
        console.error("Logout error:", error);
        // Continue anyway - session may already be invalid
      }
    }

    return c.json({ success: true });
  });

export { authRoutes };
