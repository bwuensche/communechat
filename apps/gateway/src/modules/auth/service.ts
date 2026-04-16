// Authentication service - business logic for auth operations

import {
  db,
  users,
  userCredentials,
  type UserRecord,
  globalAdmins,
  userLoginHistory,
} from "@commune/db";
import { eq, and, isNull } from "drizzle-orm";
import type {
  User,
  AuthResponse,
  TokenPair,
  PresenceStatus,
  VisibilityOption,
} from "@commune/types";
import { nanoid } from "nanoid";

import { type Result, ok, err } from "../../platform/result";
import { hashPassword, verifyPassword } from "../../platform/password";
import {
  verifyPasswordConstantTime,
  maybeRehashInBackground,
  checkPerAccountLoginRateLimit,
  PasswordHashSaturatedError,
} from "@commune/gateway-shared";
import { generateTokenPair } from "../../platform/jwt";
import {
  storeSession,
  deleteSession,
  getSession,
  invalidateAllUserSessions,
} from "../../platform/redis";
import { ABSOLUTE_SESSION_TTL } from "@commune/gateway-shared";
import { sendVerificationEmail } from "../../platform/email";
import { getLogger } from "@commune/utils/logger";
import type { MetricsCounter } from "@commune/gateway-shared";

const log = getLogger(["commune", "gateway", "auth"]);

let loginFailuresCounter: MetricsCounter | null = null;
export function setAuthMetricsCounter(c: MetricsCounter) {
  loginFailuresCounter = c;
}

// Auth error types
export type AuthErrorCode =
  | "EMAIL_EXISTS"
  | "USERNAME_EXISTS"
  | "INVALID_CREDENTIALS"
  | "EMAIL_NOT_VERIFIED"
  | "TOKEN_INVALID"
  | "TOKEN_EXPIRED"
  | "VERIFICATION_TOKEN_INVALID"
  | "ACCOUNT_SUSPENDED" // F020: User is suspended
  | "PASSWORD_RESET_REQUIRED" // F020: Admin forced password reset
  | "RATE_LIMITED" // PERF-008: per-account credential-stuffing guard
  | "SERVICE_UNAVAILABLE"; // PERF-002: password-hash saturation

export type AuthResult<T> = Result<T, AuthErrorCode>;

// Convert database record to public User type
// Email now lives in userCredentials, so it must be passed separately
function userToPublic(record: UserRecord, email?: string): User {
  return {
    id: record.id,
    email: email || "",
    username: record.username,
    displayName: record.displayName || record.username,
    avatarUrl: record.avatarUrl,
    status: (record.status || "offline") as PresenceStatus,
    customStatus: record.customStatus || null,
    showActivityStatus: (record.showActivityStatus ||
      "everyone") as VisibilityOption,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

// Generate a secure verification token
function generateVerificationToken(): string {
  return nanoid(64);
}

// Register a new user
export async function registerUser(
  email: string,
  username: string,
  password: string,
): Promise<AuthResult<{ message: string }>> {
  const normalizedEmail = email.toLowerCase();
  const normalizedUsername = username.toLowerCase();

  // Check email uniqueness (email now lives in userCredentials)
  const [existingEmail] = await db
    .select({ actorId: userCredentials.actorId })
    .from(userCredentials)
    .where(eq(userCredentials.email, normalizedEmail));
  if (existingEmail) {
    return err("EMAIL_EXISTS", "Email already registered");
  }

  // Check username uniqueness
  const existingUsername = await db.query.users.findFirst({
    where: eq(users.username, normalizedUsername),
  });
  if (existingUsername) {
    return err("USERNAME_EXISTS", "Username already taken");
  }

  // Hash password and generate verification token
  const passwordHash = await hashPassword(password);
  const verificationToken = generateVerificationToken();

  // Create actor + credentials in transaction
  await db.transaction(async (tx) => {
    const [newUser] = await tx
      .insert(users)
      .values({
        username: normalizedUsername,
        displayName: username, // Preserve original casing for display
      })
      .returning();

    await tx.insert(userCredentials).values({
      actorId: newUser!.id,
      email: normalizedEmail,
      passwordHash,
      verificationToken,
      emailVerified: false,
    });
  });

  // Send verification email
  await sendVerificationEmail(normalizedEmail, verificationToken);

  return ok({ message: "Verification email sent. Please check your inbox." });
}

// Verify email with token
export async function verifyEmail(
  token: string,
): Promise<AuthResult<AuthResponse>> {
  // Find credential by verification token, JOIN actors for user info
  const rows = await db
    .select({
      user: users,
      credential: userCredentials,
    })
    .from(userCredentials)
    .innerJoin(users, eq(users.id, userCredentials.actorId))
    .where(eq(userCredentials.verificationToken, token));

  const row = rows[0];
  if (!row) {
    return err(
      "VERIFICATION_TOKEN_INVALID",
      "Invalid or expired verification token",
    );
  }

  // Mark email as verified and clear token in userCredentials
  const now = new Date();
  await db
    .update(userCredentials)
    .set({
      emailVerified: true,
      verificationToken: null,
      updatedAt: now,
    })
    .where(eq(userCredentials.actorId, row.user.id));

  // Generate tokens and create session
  const tokens = await generateTokenPair(row.user.id);
  await storeSession(tokens.refreshToken, {
    userId: row.user.id,
    deviceId: nanoid(),
    createdAt: new Date().toISOString(),
  });

  return ok({ user: userToPublic(row.user, row.credential.email), tokens });
}

// Resend verification email
export async function resendVerification(
  email: string,
): Promise<AuthResult<{ message: string }>> {
  const normalizedEmail = email.toLowerCase();

  // Find credential by email
  const [credential] = await db
    .select()
    .from(userCredentials)
    .where(eq(userCredentials.email, normalizedEmail));

  if (!credential) {
    // Don't reveal if email exists - return success anyway
    return ok({
      message: "If that email exists, a verification email has been sent.",
    });
  }

  if (credential.emailVerified) {
    return ok({ message: "Email is already verified. You can log in." });
  }

  // Generate new verification token and update userCredentials
  const verificationToken = generateVerificationToken();
  const now = new Date();

  await db
    .update(userCredentials)
    .set({
      verificationToken,
      updatedAt: now,
    })
    .where(eq(userCredentials.actorId, credential.actorId));

  // Send new verification email
  await sendVerificationEmail(normalizedEmail, verificationToken);

  return ok({ message: "Verification email sent. Please check your inbox." });
}

// F020: Helper function to track login attempt
async function recordLoginAttempt(
  userId: string | null,
  success: boolean,
  failureReason?: string,
  ipAddress?: string,
  userAgent?: string,
  email?: string,
): Promise<void> {
  if (!success && failureReason) {
    log.warn("Login failed", { reason: failureReason, email, ipAddress });
    loginFailuresCounter?.inc({ type: failureReason });
  }

  // user_login_history.user_id is NOT NULL — skip the insert when the user
  // doesn't exist (e.g., USER_NOT_FOUND). The structured log + counter above
  // still fire, which is sufficient for alerting on brute-force attempts.
  if (!userId) return;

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
    log.error("Failed to record login attempt", { error });
    // Don't throw - don't let logging errors break auth
  }
}

// F020: Helper function to check if user is global admin
async function getUserIsGlobalAdmin(userId: string): Promise<boolean> {
  const admin = await db.query.globalAdmins.findFirst({
    where: and(eq(globalAdmins.userId, userId), isNull(globalAdmins.revokedAt)),
  });
  return !!admin;
}

// Login user
export async function loginUser(
  email: string,
  password: string,
  ipAddress?: string,
  userAgent?: string,
): Promise<AuthResult<AuthResponse>> {
  const normalizedEmail = email.toLowerCase();

  // PERF-008 / SEC-010: per-account rate limit complements the per-IP limit
  // and blocks credential-stuffing attackers who rotate source IPs against
  // a single email. Keyed on the claimed email so unknown accounts also
  // burn budget, preventing account-existence probing.
  const accountRate = await checkPerAccountLoginRateLimit(normalizedEmail);
  if (!accountRate.allowed) {
    return err(
      "RATE_LIMITED",
      `Too many login attempts for this account. Please try again in ${Math.ceil(accountRate.resetIn / 60)} minutes.`,
    );
  }

  // Find credential by email, JOIN actors for user info
  const rows = await db
    .select({
      user: users,
      credential: userCredentials,
    })
    .from(userCredentials)
    .innerJoin(users, eq(users.id, userCredentials.actorId))
    .where(eq(userCredentials.email, normalizedEmail));

  const row = rows[0];

  // SEC-005 / PERF-013: verify the submitted password BEFORE checking any
  // account state. When the user doesn't exist we still run a full argon2
  // verify against a dummy hash so the observable latency matches the real
  // path — otherwise a timing side-channel leaks whether an email is
  // registered. Also runs password before suspension check so we never
  // reveal account status to an unauthenticated attacker.
  let validPassword: boolean;
  try {
    validPassword = await verifyPasswordConstantTime(
      row?.credential.passwordHash ?? null,
      password,
    );
  } catch (e) {
    if (e instanceof PasswordHashSaturatedError) {
      return err(
        "SERVICE_UNAVAILABLE",
        "Authentication temporarily unavailable, please retry shortly",
      );
    }
    throw e;
  }

  if (!row || !validPassword) {
    await recordLoginAttempt(
      row?.user.id ?? null,
      false,
      row ? "INVALID_PASSWORD" : "USER_NOT_FOUND",
      ipAddress,
      userAgent,
      normalizedEmail,
    );
    return err("INVALID_CREDENTIALS", "Invalid email or password");
  }

  const { user, credential } = row;

  // F020: Only reveal account-status errors (suspended / unverified / reset
  // required) AFTER the password has been verified. Prior to this we'd
  // leak suspension status to unauthenticated probes (SEC-004).
  if (credential.suspendedAt) {
    await recordLoginAttempt(
      user.id,
      false,
      "ACCOUNT_SUSPENDED",
      ipAddress,
      userAgent,
      normalizedEmail,
    );
    return err("ACCOUNT_SUSPENDED", "Your account has been suspended");
  }

  if (!credential.emailVerified) {
    await recordLoginAttempt(
      user.id,
      false,
      "EMAIL_NOT_VERIFIED",
      ipAddress,
      userAgent,
      normalizedEmail,
    );
    return err(
      "EMAIL_NOT_VERIFIED",
      "Please verify your email before logging in",
    );
  }

  if (credential.passwordResetRequired) {
    await recordLoginAttempt(
      user.id,
      false,
      "PASSWORD_RESET_REQUIRED",
      ipAddress,
      userAgent,
      normalizedEmail,
    );
    return err(
      "PASSWORD_RESET_REQUIRED",
      "You must reset your password before logging in",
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

  // PERF-007: isAdmin check and token generation are independent and can
  // run in parallel once password verification has succeeded.
  const [isAdmin, tokens] = await Promise.all([
    getUserIsGlobalAdmin(user.id),
    generateTokenPair(user.id),
  ]);
  await storeSession(tokens.refreshToken, {
    userId: user.id,
    deviceId: nanoid(),
    createdAt: new Date().toISOString(),
  });

  // Record successful login
  await recordLoginAttempt(user.id, true, undefined, ipAddress, userAgent);

  // Enrich user object with admin flag
  const userWithAdmin: User & { isGlobalAdmin?: boolean } = {
    ...userToPublic(user, credential.email),
    isGlobalAdmin: isAdmin,
  };

  return ok({ user: userWithAdmin, tokens });
}

// Refresh tokens
export async function refreshTokens(
  refreshToken: string,
): Promise<AuthResult<TokenPair>> {
  // Get session from Redis
  const session = await getSession(refreshToken);
  if (!session) {
    return err("TOKEN_INVALID", "Invalid refresh token");
  }

  // Check absolute session timeout (30 days from creation)
  const sessionAge =
    (Date.now() - new Date(session.createdAt).getTime()) / 1000;
  if (sessionAge > ABSOLUTE_SESSION_TTL) {
    await deleteSession(refreshToken, session.userId);
    return err("TOKEN_EXPIRED", "Session expired. Please log in again.");
  }

  // Token rotation: generate and persist the NEW session first so a transient
  // failure after deleting the old one can't strand the user without a valid
  // session (SEC-002). Brief overlap where both old and new are valid is
  // acceptable — the window is bounded by ACCESS_TOKEN_EXPIRY and the old
  // session is removed on the same request.
  const tokens = await generateTokenPair(session.userId);
  await storeSession(tokens.refreshToken, {
    userId: session.userId,
    deviceId: session.deviceId,
    createdAt: session.createdAt,
  });

  // Old session deletion is best-effort: the new session is already the source
  // of truth. If this throws, the old refresh token will expire via TTL, and
  // leaving it alive briefly is the lesser evil compared to a dead session.
  try {
    await deleteSession(refreshToken, session.userId);
  } catch (error) {
    log.warn("Failed to delete old session after rotation", {
      error,
      userId: session.userId,
    });
  }

  return ok(tokens);
}

// Logout user
export async function logoutUser(refreshToken: string): Promise<void> {
  await deleteSession(refreshToken);
}

// Get user by ID (for middleware)
export async function getUserById(userId: string): Promise<User | null> {
  // JOIN userCredentials to get email
  const rows = await db
    .select({
      user: users,
      email: userCredentials.email,
    })
    .from(users)
    .leftJoin(userCredentials, eq(users.id, userCredentials.actorId))
    .where(eq(users.id, userId));

  const row = rows[0];
  return row ? userToPublic(row.user, row.email ?? undefined) : null;
}

// F034: Profile update types
export interface ProfileUpdateData {
  displayName?: string;
  customStatus?: string | null;
  avatarUrl?: string | null;
  showActivityStatus?: VisibilityOption;
}

// F034: Update user profile
export async function updateProfile(
  userId: string,
  updates: ProfileUpdateData,
): Promise<AuthResult<User>> {
  try {
    // Build the update object
    const updateData: Partial<UserRecord> = {
      updatedAt: new Date(),
    };

    if (updates.displayName !== undefined) {
      updateData.displayName = updates.displayName;
    }

    if (updates.customStatus !== undefined) {
      updateData.customStatus = updates.customStatus;
    }

    if (updates.avatarUrl !== undefined) {
      updateData.avatarUrl = updates.avatarUrl;
    }

    if (updates.showActivityStatus !== undefined) {
      updateData.showActivityStatus = updates.showActivityStatus;
    }

    // Update actor in database
    const result = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, userId))
      .returning();

    const updatedUser = result[0];
    if (!updatedUser) {
      return err("INVALID_CREDENTIALS", "User not found");
    }

    // Fetch email from credentials for the response
    const [credential] = await db
      .select({ email: userCredentials.email })
      .from(userCredentials)
      .where(eq(userCredentials.actorId, userId));

    return ok(userToPublic(updatedUser, credential?.email));
  } catch (error) {
    log.error("Failed to update profile", { error });
    return err("INVALID_CREDENTIALS", "Failed to update profile");
  }
}

// Change user password
export async function changePassword(
  userId: string,
  currentPasswordHash: string,
  newPasswordHash: string,
  currentRefreshToken?: string,
): Promise<AuthResult<{ success: boolean }>> {
  // Find credential for user
  const [credential] = await db
    .select()
    .from(userCredentials)
    .where(eq(userCredentials.actorId, userId));

  if (!credential) {
    return err("INVALID_CREDENTIALS", "User not found");
  }

  // Verify current password (client sends SHA-256 hash, we verify against Argon2id)
  const validPassword = await verifyPassword(
    credential.passwordHash,
    currentPasswordHash,
  );
  if (!validPassword) {
    return err("INVALID_CREDENTIALS", "Current password is incorrect");
  }

  // Hash new password (server-side Argon2id)
  const newPasswordHashArgon = await hashPassword(newPasswordHash);

  // Update password in userCredentials only
  const now = new Date();
  await db
    .update(userCredentials)
    .set({
      passwordHash: newPasswordHashArgon,
      passwordResetRequired: false, // Clear any forced reset flag
      updatedAt: now,
    })
    .where(eq(userCredentials.actorId, userId));

  // Invalidate all other sessions after password change (F13 fix).
  // If the current refresh token is available, keep that session alive
  // so the user isn't logged out of their current device.
  await invalidateAllUserSessions(userId, currentRefreshToken);

  log.info("Password changed", { userId });

  return ok({ success: true });
}
