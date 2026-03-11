// Authentication service - business logic for auth operations

import {
  db,
  users,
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

import { hashPassword, verifyPassword } from "../../platform/password";
import { generateTokenPair } from "../../platform/jwt";
import { storeSession, deleteSession, getSession } from "../../platform/redis";
import { sendVerificationEmail } from "../../platform/email";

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
  | "PASSWORD_RESET_REQUIRED"; // F020: Admin forced password reset

export interface AuthError {
  code: AuthErrorCode;
  message: string;
}

export type AuthResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AuthError };

// Convert database record to public User type (without passwordHash)
function userToPublic(record: UserRecord): User {
  return {
    id: record.id,
    email: record.email,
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

  // Check email uniqueness
  const existingEmail = await db.query.users.findFirst({
    where: eq(users.email, normalizedEmail),
  });
  if (existingEmail) {
    return {
      ok: false,
      error: { code: "EMAIL_EXISTS", message: "Email already registered" },
    };
  }

  // Check username uniqueness
  const existingUsername = await db.query.users.findFirst({
    where: eq(users.username, normalizedUsername),
  });
  if (existingUsername) {
    return {
      ok: false,
      error: { code: "USERNAME_EXISTS", message: "Username already taken" },
    };
  }

  // Hash password and generate verification token
  const passwordHash = await hashPassword(password);
  const verificationToken = generateVerificationToken();

  // Create user (not verified yet)
  await db.insert(users).values({
    email: normalizedEmail,
    username: normalizedUsername,
    displayName: username, // Preserve original casing for display
    passwordHash,
    verificationToken,
    emailVerified: false,
  });

  // Send verification email
  await sendVerificationEmail(normalizedEmail, verificationToken);

  return {
    ok: true,
    value: { message: "Verification email sent. Please check your inbox." },
  };
}

// Verify email with token
export async function verifyEmail(
  token: string,
): Promise<AuthResult<AuthResponse>> {
  // Find user by verification token
  const user = await db.query.users.findFirst({
    where: eq(users.verificationToken, token),
  });

  if (!user) {
    return {
      ok: false,
      error: {
        code: "VERIFICATION_TOKEN_INVALID",
        message: "Invalid or expired verification token",
      },
    };
  }

  // Mark email as verified and clear token
  const result = await db
    .update(users)
    .set({
      emailVerified: true,
      verificationToken: null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id))
    .returning();

  const updatedUser = result[0];
  if (!updatedUser) {
    return {
      ok: false,
      error: {
        code: "VERIFICATION_TOKEN_INVALID",
        message: "Failed to verify email",
      },
    };
  }

  // Generate tokens and create session
  const tokens = await generateTokenPair(updatedUser.id);
  await storeSession(tokens.refreshToken, {
    userId: updatedUser.id,
    deviceId: nanoid(),
    createdAt: new Date().toISOString(),
  });

  return {
    ok: true,
    value: {
      user: userToPublic(updatedUser),
      tokens,
    },
  };
}

// Resend verification email
export async function resendVerification(
  email: string,
): Promise<AuthResult<{ message: string }>> {
  const normalizedEmail = email.toLowerCase();

  // Find user by email
  const user = await db.query.users.findFirst({
    where: eq(users.email, normalizedEmail),
  });

  if (!user) {
    // Don't reveal if email exists - return success anyway
    return {
      ok: true,
      value: {
        message: "If that email exists, a verification email has been sent.",
      },
    };
  }

  if (user.emailVerified) {
    return {
      ok: true,
      value: { message: "Email is already verified. You can log in." },
    };
  }

  // Generate new verification token
  const verificationToken = generateVerificationToken();

  await db
    .update(users)
    .set({
      verificationToken,
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id));

  // Send new verification email
  await sendVerificationEmail(normalizedEmail, verificationToken);

  return {
    ok: true,
    value: { message: "Verification email sent. Please check your inbox." },
  };
}

// F020: Helper function to track login attempt
async function recordLoginAttempt(
  userId: string,
  success: boolean,
  failureReason?: string,
  ipAddress?: string,
  userAgent?: string,
): Promise<void> {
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
    console.error("Failed to record login attempt:", error);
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

  // Find user by email
  const user = await db.query.users.findFirst({
    where: eq(users.email, normalizedEmail),
  });

  if (!user) {
    // Record failed login attempt
    await recordLoginAttempt(
      null as any,
      false,
      "USER_NOT_FOUND",
      ipAddress,
      userAgent,
    );
    return {
      ok: false,
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password",
      },
    };
  }

  // F020: Check if user is suspended
  if (user.suspendedAt) {
    await recordLoginAttempt(
      user.id,
      false,
      "ACCOUNT_SUSPENDED",
      ipAddress,
      userAgent,
    );
    return {
      ok: false,
      error: {
        code: "ACCOUNT_SUSPENDED",
        message: "Your account has been suspended",
      },
    };
  }

  // Verify password
  const validPassword = await verifyPassword(user.passwordHash, password);
  if (!validPassword) {
    await recordLoginAttempt(
      user.id,
      false,
      "INVALID_PASSWORD",
      ipAddress,
      userAgent,
    );
    return {
      ok: false,
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password",
      },
    };
  }

  // Check if email is verified
  if (!user.emailVerified) {
    await recordLoginAttempt(
      user.id,
      false,
      "EMAIL_NOT_VERIFIED",
      ipAddress,
      userAgent,
    );
    return {
      ok: false,
      error: {
        code: "EMAIL_NOT_VERIFIED",
        message: "Please verify your email before logging in",
      },
    };
  }

  // F020: Check if password reset is required
  if (user.passwordResetRequired) {
    await recordLoginAttempt(
      user.id,
      false,
      "PASSWORD_RESET_REQUIRED",
      ipAddress,
      userAgent,
    );
    return {
      ok: false,
      error: {
        code: "PASSWORD_RESET_REQUIRED",
        message: "You must reset your password before logging in",
      },
    };
  }

  // F020: Check if user is global admin (for JWT claim)
  const isAdmin = await getUserIsGlobalAdmin(user.id);

  // Generate tokens and create session
  const tokens = await generateTokenPair(user.id, isAdmin);
  await storeSession(tokens.refreshToken, {
    userId: user.id,
    deviceId: nanoid(),
    createdAt: new Date().toISOString(),
  });

  // Record successful login
  await recordLoginAttempt(user.id, true, undefined, ipAddress, userAgent);

  // Enrich user object with admin flag
  const userWithAdmin: User & { isGlobalAdmin?: boolean } = {
    ...userToPublic(user),
    isGlobalAdmin: isAdmin,
  };

  return {
    ok: true,
    value: {
      user: userWithAdmin,
      tokens,
    },
  };
}

// Refresh tokens
export async function refreshTokens(
  refreshToken: string,
): Promise<AuthResult<TokenPair>> {
  // Get session from Redis
  const session = await getSession(refreshToken);
  if (!session) {
    return {
      ok: false,
      error: { code: "TOKEN_INVALID", message: "Invalid refresh token" },
    };
  }

  // Delete old session (token rotation)
  await deleteSession(refreshToken);

  // F020: Check if user is global admin (for JWT claim)
  const isAdmin = await getUserIsGlobalAdmin(session.userId);

  // Generate new tokens with admin flag
  const tokens = await generateTokenPair(session.userId, isAdmin);

  // Store new session
  await storeSession(tokens.refreshToken, {
    userId: session.userId,
    deviceId: session.deviceId,
    createdAt: new Date().toISOString(),
  });

  return { ok: true, value: tokens };
}

// Logout user
export async function logoutUser(refreshToken: string): Promise<void> {
  await deleteSession(refreshToken);
}

// Get user by ID (for middleware)
export async function getUserById(userId: string): Promise<User | null> {
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  return user ? userToPublic(user) : null;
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

    // Update user in database
    const result = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, userId))
      .returning();

    const updatedUser = result[0];
    if (!updatedUser) {
      return {
        ok: false,
        error: { code: "INVALID_CREDENTIALS", message: "User not found" },
      };
    }

    return { ok: true, value: userToPublic(updatedUser) };
  } catch (error) {
    console.error("Failed to update profile:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Failed to update profile",
      },
    };
  }
}

// Change user password
export async function changePassword(
  userId: string,
  currentPasswordHash: string,
  newPasswordHash: string,
): Promise<AuthResult<{ success: boolean }>> {
  // Find user
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return {
      ok: false,
      error: { code: "INVALID_CREDENTIALS", message: "User not found" },
    };
  }

  // Verify current password (client sends SHA-256 hash, we verify against Argon2id)
  const validPassword = await verifyPassword(
    user.passwordHash,
    currentPasswordHash,
  );
  if (!validPassword) {
    return {
      ok: false,
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Current password is incorrect",
      },
    };
  }

  // Hash new password (server-side Argon2id)
  const newPasswordHashArgon = await hashPassword(newPasswordHash);

  // Update password in database
  await db
    .update(users)
    .set({
      passwordHash: newPasswordHashArgon,
      passwordResetRequired: false, // Clear any forced reset flag
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));

  return { ok: true, value: { success: true } };
}
