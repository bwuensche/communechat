// Authentication routes

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  registerSchema,
  loginSchema,
  refreshSchema,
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
} from "../services/auth-service";
import {
  checkRateLimit,
  resetRateLimit,
  checkRateLimitGeneric,
  RATE_LIMITS,
} from "../lib/redis";
import { authMiddleware } from "../middleware/auth-middleware";
import {
  setAuthCookies,
  clearAuthCookies,
  getCookie,
  REFRESH_TOKEN_COOKIE,
  generateCsrfToken,
  setCsrfCookie,
} from "../lib/cookies";

const authRoutes = new Hono();

// Validate IP address format (IPv4 or IPv6)
// eslint-disable-next-line security/detect-unsafe-regex -- IP addresses have fixed max length (15 chars IPv4, 39 chars IPv6)
const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
// eslint-disable-next-line security/detect-unsafe-regex -- IP addresses have fixed max length (15 chars IPv4, 39 chars IPv6)
const IPV6_REGEX =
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

// POST /api/v1/auth/register
authRoutes.post("/register", zValidator("json", registerSchema), async (c) => {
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
        message: error instanceof Error ? error.message : "Registration failed",
      },
      500,
    );
  }
});

// POST /api/v1/auth/verify-email
authRoutes.post(
  "/verify-email",
  zValidator("json", verifyEmailSchema),
  async (c) => {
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
  },
);

// POST /api/v1/auth/resend-verification
authRoutes.post(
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
);

// POST /api/v1/auth/login
authRoutes.post("/login", zValidator("json", loginSchema), async (c) => {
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
});

// POST /api/v1/auth/refresh
authRoutes.post("/refresh", async (c) => {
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
});

// POST /api/v1/auth/logout
authRoutes.post("/logout", authMiddleware, async (c) => {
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
