// Authentication service - business logic for auth operations

import { db, users, type UserRecord } from '@commune/db';
import { eq } from 'drizzle-orm';
import type { User, AuthResponse, TokenPair, PresenceStatus } from '@commune/types';
import { nanoid } from 'nanoid';

import { hashPassword, verifyPassword } from '../lib/password';
import { generateTokenPair } from '../lib/jwt';
import { storeSession, deleteSession, getSession } from '../lib/redis';
import { sendVerificationEmail } from '../lib/email';

// Auth error types
export type AuthErrorCode =
  | 'EMAIL_EXISTS'
  | 'USERNAME_EXISTS'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_VERIFIED'
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'VERIFICATION_TOKEN_INVALID';

export interface AuthError {
  code: AuthErrorCode;
  message: string;
}

export type AuthResult<T> = { ok: true; value: T } | { ok: false; error: AuthError };

// Convert database record to public User type (without passwordHash)
function userToPublic(record: UserRecord): User {
  return {
    id: record.id,
    email: record.email,
    username: record.username,
    displayName: record.displayName || record.username,
    avatarUrl: record.avatarUrl,
    status: (record.status || 'offline') as PresenceStatus,
    customStatus: record.customStatus || null,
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
  password: string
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
      error: { code: 'EMAIL_EXISTS', message: 'Email already registered' },
    };
  }

  // Check username uniqueness
  const existingUsername = await db.query.users.findFirst({
    where: eq(users.username, normalizedUsername),
  });
  if (existingUsername) {
    return {
      ok: false,
      error: { code: 'USERNAME_EXISTS', message: 'Username already taken' },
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
    value: { message: 'Verification email sent. Please check your inbox.' },
  };
}

// Verify email with token
export async function verifyEmail(
  token: string
): Promise<AuthResult<AuthResponse>> {
  // Find user by verification token
  const user = await db.query.users.findFirst({
    where: eq(users.verificationToken, token),
  });

  if (!user) {
    return {
      ok: false,
      error: {
        code: 'VERIFICATION_TOKEN_INVALID',
        message: 'Invalid or expired verification token',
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
        code: 'VERIFICATION_TOKEN_INVALID',
        message: 'Failed to verify email',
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
  email: string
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
      value: { message: 'If that email exists, a verification email has been sent.' },
    };
  }

  if (user.emailVerified) {
    return {
      ok: true,
      value: { message: 'Email is already verified. You can log in.' },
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
    value: { message: 'Verification email sent. Please check your inbox.' },
  };
}

// Login user
export async function loginUser(
  email: string,
  password: string
): Promise<AuthResult<AuthResponse>> {
  const normalizedEmail = email.toLowerCase();

  // Find user by email
  const user = await db.query.users.findFirst({
    where: eq(users.email, normalizedEmail),
  });

  if (!user) {
    return {
      ok: false,
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    };
  }

  // Verify password
  const validPassword = await verifyPassword(user.passwordHash, password);
  if (!validPassword) {
    return {
      ok: false,
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    };
  }

  // Check if email is verified
  if (!user.emailVerified) {
    return {
      ok: false,
      error: {
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email before logging in',
      },
    };
  }

  // Generate tokens and create session
  const tokens = await generateTokenPair(user.id);
  await storeSession(tokens.refreshToken, {
    userId: user.id,
    deviceId: nanoid(),
    createdAt: new Date().toISOString(),
  });

  return {
    ok: true,
    value: {
      user: userToPublic(user),
      tokens,
    },
  };
}

// Refresh tokens
export async function refreshTokens(
  refreshToken: string
): Promise<AuthResult<TokenPair>> {
  // Get session from Redis
  const session = await getSession(refreshToken);
  if (!session) {
    return {
      ok: false,
      error: { code: 'TOKEN_INVALID', message: 'Invalid refresh token' },
    };
  }

  // Delete old session (token rotation)
  await deleteSession(refreshToken);

  // Generate new tokens
  const tokens = await generateTokenPair(session.userId);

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
