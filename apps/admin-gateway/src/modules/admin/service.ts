// F020: Global Admin Service (admin-gateway)
// Business logic for platform-wide administration operations

import {
  db,
  users,
  userCredentials,
  globalAdmins,
  userSuspensions,
  globalActivityLogs,
  userLoginHistory,
  servers,
  channels,
  messages,
} from "@commune/db";
import {
  eq,
  and,
  isNull,
  isNotNull,
  desc,
  gt,
  gte,
  lte,
  count,
  sql,
} from "drizzle-orm";
import type {
  AdminResult as _AdminResultType,
  AdminError as _AdminErrorType,
  AdminErrorCode,
  GlobalAdmin,
  UserSuspension,
  GlobalActivityLog,
  UserLoginHistory as UserLoginHistoryType,
} from "@commune/types/admin";
import { AdminActionType } from "@commune/types/admin";
import {
  type Result,
  ok,
  err,
  redis,
  invalidateAllUserSessions,
} from "@commune/gateway-shared";
import { createHash } from "crypto";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "admin-gateway", "admin-service"]);

// Re-export AdminResult as alias over shared Result, preserving AdminErrorCode
export type AdminResult<T> = Result<T, AdminErrorCode>;

import argon2 from "argon2";

/**
 * Hash a pre-hashed password (SHA-256 hex from client) using Argon2id.
 */
async function hashPassword(clientHash: string): Promise<string> {
  return argon2.hash(clientHash, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });
}

/**
 * Hash a plaintext password using the double-hash architecture:
 * SHA-256 (simulating client-side) then Argon2id (server-side).
 * Used for IaC endpoints and bootstrap where no client-side hashing occurs.
 */
export async function hashPlaintextPassword(
  plaintext: string,
): Promise<string> {
  const clientHash = createHash("sha256").update(plaintext).digest("hex");
  return hashPassword(clientHash);
}

/**
 * Invalidate all sessions for a user (used for suspension/revocation).
 * Delegates to the shared invalidateAllUserSessions which uses the
 * user-sessions:${userId} SET to find and delete all session keys.
 */
async function invalidateUserSessions(userId: string): Promise<void> {
  await invalidateAllUserSessions(userId);

  // Add to revocation list (token cache invalidation)
  await redis.set(`revoked:${userId}`, Date.now(), "EX", 900); // 15 min (max access token lifetime)
}

/**
 * Create an activity log entry
 */
export async function logActivity(
  actorId: string,
  actionType: AdminActionType,
  targetType: string | null,
  targetId: string | null,
  metadata: Record<string, unknown> = {},
  changes: Record<string, unknown> = {},
  ipAddress: string | null = null,
  userAgent: string | null = null,
): Promise<void> {
  await db.insert(globalActivityLogs).values({
    actorId,
    actionType,
    targetType,
    targetId,
    metadata,
    changes,
    ipAddress,
    userAgent,
    createdAt: new Date(),
  });
}

// ============================================================================
// User Management Functions
// ============================================================================

/**
 * Create a new user with immediate email verification (skip email verification flow)
 */
export async function createUserWithVerification(
  adminId: string,
  email: string,
  username: string,
  password: string,
  grantGlobalAdmin: boolean = false,
  ipAddress: string | null = null,
): Promise<AdminResult<{ userId: string; email: string; username: string }>> {
  const normalizedEmail = email.toLowerCase();
  const normalizedUsername = username.toLowerCase();

  // Check email uniqueness (email lives in userCredentials)
  const existingEmail = await db.query.userCredentials.findFirst({
    where: eq(userCredentials.email, normalizedEmail),
  });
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

  try {
    const passwordHash = await hashPlaintextPassword(password);

    // Create actor + credentials in transaction
    const now = new Date();
    const newUser = await db.transaction(async (tx) => {
      const result = await tx
        .insert(users)
        .values({
          username: normalizedUsername,
          displayName: username,
          actorType: "human",
          createdAt: now,
          updatedAt: now,
        })
        .returning({
          id: users.id,
          username: users.username,
        });

      await tx.insert(userCredentials).values({
        actorId: result[0]!.id,
        email: normalizedEmail,
        passwordHash,
        emailVerified: true,
        emailVerifiedManually: true,
        verificationToken: null,
        createdAt: now,
        updatedAt: now,
      });

      return result;
    });

    const userId = newUser[0]!.id;

    // Grant global admin if requested
    if (grantGlobalAdmin) {
      await db.insert(globalAdmins).values({
        userId,
        grantedBy: adminId,
        grantedAt: new Date(),
        reason: "Created with admin privileges",
        createdAt: new Date(),
      });
    }

    // Log activity
    await logActivity(
      adminId,
      AdminActionType.USER_CREATED,
      "user",
      userId,
      { email, username, grantedAdmin: grantGlobalAdmin },
      {},
      ipAddress,
    );

    return ok({ userId, email: normalizedEmail, username: normalizedUsername });
  } catch (error) {
    log.error("Failed to create user", { error });
    return err("INVALID_REQUEST", "Failed to create user");
  }
}

/**
 * Suspend a user (prevent login, invalidate sessions)
 */
export async function suspendUser(
  adminId: string,
  targetUserId: string,
  reason: string,
  expiresAt: Date | null = null,
  ipAddress: string | null = null,
): Promise<AdminResult<UserSuspension>> {
  // Cannot suspend self
  if (adminId === targetUserId) {
    return err("INVALID_REQUEST", "Cannot suspend yourself");
  }

  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return err("USER_NOT_FOUND", `User ${targetUserId} not found`);
  }

  // Check if already suspended
  const existing = await db.query.userSuspensions.findFirst({
    where: and(
      eq(userSuspensions.userId, targetUserId),
      isNull(userSuspensions.liftedAt),
    ),
  });
  if (existing) {
    return err("USER_ALREADY_SUSPENDED", "User is already suspended");
  }

  try {
    // Create suspension record
    const suspension = await db
      .insert(userSuspensions)
      .values({
        userId: targetUserId,
        suspendedBy: adminId,
        reason,
        expiresAt,
        createdAt: new Date(),
      })
      .returning();

    // Update suspension in user_credentials
    const now = new Date();
    await db
      .update(userCredentials)
      .set({
        suspendedAt: now,
        suspendedUntil: expiresAt,
      })
      .where(eq(userCredentials.actorId, targetUserId));

    // Invalidate all sessions
    await invalidateUserSessions(targetUserId);

    // Log activity
    await logActivity(
      adminId,
      AdminActionType.USER_SUSPENDED,
      "user",
      targetUserId,
      { reason, expiresAt: expiresAt?.toISOString() },
      {},
      ipAddress,
    );

    return ok(suspension[0]!);
  } catch (error) {
    log.error("Failed to suspend user", { error, targetUserId });
    return err("INVALID_REQUEST", "Failed to suspend user");
  }
}

/**
 * Lift a user's suspension
 */
export async function unsuspendUser(
  adminId: string,
  targetUserId: string,
  reason: string = "Lifted by admin",
  ipAddress: string | null = null,
): Promise<AdminResult<true>> {
  // Check if user is suspended
  const suspension = await db.query.userSuspensions.findFirst({
    where: and(
      eq(userSuspensions.userId, targetUserId),
      isNull(userSuspensions.liftedAt),
    ),
  });
  if (!suspension) {
    return err("USER_NOT_SUSPENDED", "User is not currently suspended");
  }

  try {
    // Lift suspension
    await db
      .update(userSuspensions)
      .set({
        liftedAt: new Date(),
        liftedBy: adminId,
      })
      .where(eq(userSuspensions.id, suspension.id));

    // Clear suspension from user_credentials
    await db
      .update(userCredentials)
      .set({
        suspendedAt: null,
        suspendedUntil: null,
      })
      .where(eq(userCredentials.actorId, targetUserId));

    // Log activity
    await logActivity(
      adminId,
      AdminActionType.USER_UNSUSPENDED,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return ok(true as const);
  } catch (error) {
    log.error("Failed to unsuspend user", { error, targetUserId });
    return err("INVALID_REQUEST", "Failed to unsuspend user");
  }
}

/**
 * Force a user to reset their password on next login
 */
export async function forcePasswordReset(
  adminId: string,
  targetUserId: string,
  reason: string = "Forced by admin",
  ipAddress: string | null = null,
): Promise<AdminResult<true>> {
  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return err("USER_NOT_FOUND", `User ${targetUserId} not found`);
  }

  try {
    // Set password_reset_required flag in user_credentials
    await db
      .update(userCredentials)
      .set({ passwordResetRequired: true })
      .where(eq(userCredentials.actorId, targetUserId));

    // Invalidate all sessions so user must login again and then reset
    await invalidateUserSessions(targetUserId);

    // Log activity
    await logActivity(
      adminId,
      AdminActionType.USER_PASSWORD_RESET_FORCED,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return ok(true as const);
  } catch (error) {
    log.error("Failed to force password reset", { error, targetUserId });
    return err("INVALID_REQUEST", "Failed to force password reset");
  }
}

// ============================================================================
// Global Admin Management Functions
// ============================================================================

/**
 * Grant global admin privileges to a user
 */
export async function grantGlobalAdmin(
  adminId: string,
  targetUserId: string,
  reason: string = "Granted by admin",
  ipAddress: string | null = null,
): Promise<AdminResult<GlobalAdmin>> {
  // Prevent self-promotion
  if (adminId === targetUserId) {
    return err(
      "PERMISSION_DENIED",
      "Cannot grant admin privileges to yourself",
    );
  }

  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return err("USER_NOT_FOUND", `User ${targetUserId} not found`);
  }

  // Check if already admin
  const existing = await db.query.globalAdmins.findFirst({
    where: and(
      eq(globalAdmins.userId, targetUserId),
      isNull(globalAdmins.revokedAt),
    ),
  });
  if (existing) {
    return err("USER_ALREADY_ADMIN", "User is already a global admin");
  }

  try {
    // Create global admin record
    const admin = await db
      .insert(globalAdmins)
      .values({
        userId: targetUserId,
        grantedBy: adminId,
        reason,
        grantedAt: new Date(),
        createdAt: new Date(),
      })
      .returning();

    // Log activity
    await logActivity(
      adminId,
      AdminActionType.ADMIN_GRANTED,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return ok(admin[0]!);
  } catch (error) {
    log.error("Failed to grant admin", { error, targetUserId });
    return err("INVALID_REQUEST", "Failed to grant admin");
  }
}

/**
 * Revoke global admin privileges from a user
 */
export async function revokeGlobalAdmin(
  adminId: string,
  targetUserId: string,
  reason: string = "Revoked by admin",
  ipAddress: string | null = null,
): Promise<AdminResult<true>> {
  // Check if user is admin
  const admin = await db.query.globalAdmins.findFirst({
    where: and(
      eq(globalAdmins.userId, targetUserId),
      isNull(globalAdmins.revokedAt),
    ),
  });
  if (!admin) {
    return err("USER_NOT_FOUND", "User is not a global admin");
  }

  // Last admin protection: prevent revoking if this is the only admin
  const adminCount = await db
    .select({ count: count() })
    .from(globalAdmins)
    .where(isNull(globalAdmins.revokedAt));

  if (adminCount[0] && adminCount[0].count <= 1) {
    return err(
      "LAST_ADMIN_CANNOT_BE_REVOKED",
      "Cannot revoke the last global admin",
    );
  }

  try {
    // Soft-delete: set revokedAt timestamp
    await db
      .update(globalAdmins)
      .set({ revokedAt: new Date() })
      .where(eq(globalAdmins.userId, targetUserId));

    // Invalidate all sessions
    await invalidateUserSessions(targetUserId);

    // Log activity
    await logActivity(
      adminId,
      AdminActionType.ADMIN_REVOKED,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return ok(true as const);
  } catch (error) {
    log.error("Failed to revoke admin", { error, targetUserId });
    return err("INVALID_REQUEST", "Failed to revoke admin");
  }
}

// ============================================================================
// User Update & Delete Functions
// ============================================================================

/**
 * Delete a user (hard delete — cascades to credentials, memberships, etc.)
 */
export async function deleteUser(
  adminId: string,
  targetUserId: string,
  ipAddress: string | null = null,
): Promise<AdminResult<true>> {
  // Cannot delete self
  if (adminId === targetUserId) {
    return err("INVALID_REQUEST", "Cannot delete yourself");
  }

  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return err("USER_NOT_FOUND", `User ${targetUserId} not found`);
  }

  // Prevent deleting the last admin
  const isAdmin = await db.query.globalAdmins.findFirst({
    where: and(
      eq(globalAdmins.userId, targetUserId),
      isNull(globalAdmins.revokedAt),
    ),
  });
  if (isAdmin) {
    const [adminCount] = await db
      .select({ count: count() })
      .from(globalAdmins)
      .where(isNull(globalAdmins.revokedAt));

    if (adminCount && adminCount.count <= 1) {
      return err(
        "LAST_ADMIN_CANNOT_BE_REVOKED",
        "Cannot delete the last global admin",
      );
    }
  }

  try {
    // Invalidate sessions first
    await invalidateUserSessions(targetUserId);

    // Delete user (cascade handles userCredentials, globalAdmins, members, etc.)
    await db.delete(users).where(eq(users.id, targetUserId));

    await logActivity(
      adminId,
      AdminActionType.USER_DELETED,
      "user",
      targetUserId,
      { username: user.username },
      {},
      ipAddress,
    );

    return ok(true as const);
  } catch (error) {
    log.error("Failed to delete user", { error, targetUserId });
    return err("INVALID_REQUEST", "Failed to delete user");
  }
}

/**
 * Update a user's profile and/or credentials.
 * Password is accepted as plaintext and double-hashed server-side (SHA-256 + Argon2id).
 */
export async function updateUser(
  adminId: string,
  targetUserId: string,
  updates: {
    email?: string;
    username?: string;
    displayName?: string;
    password?: string;
  },
  ipAddress: string | null = null,
): Promise<AdminResult<{ userId: string }>> {
  // Cannot modify self via admin API (use personal account settings instead)
  if (adminId === targetUserId) {
    return err(
      "INVALID_REQUEST",
      "Cannot modify your own account via admin API",
    );
  }

  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return err("USER_NOT_FOUND", `User ${targetUserId} not found`);
  }

  try {
    const changes: Record<string, unknown> = {};

    // Update actors table fields
    if (updates.username || updates.displayName) {
      const actorPatch: Record<string, unknown> = { updatedAt: new Date() };

      if (updates.username) {
        const normalized = updates.username.toLowerCase();
        const existing = await db.query.users.findFirst({
          where: eq(users.username, normalized),
        });
        if (existing && existing.id !== targetUserId) {
          return err("USERNAME_EXISTS", "Username already taken");
        }
        actorPatch.username = normalized;
        changes.username = { from: user.username, to: normalized };
      }

      if (updates.displayName) {
        actorPatch.displayName = updates.displayName;
        changes.displayName = {
          from: user.displayName,
          to: updates.displayName,
        };
      }

      await db.update(users).set(actorPatch).where(eq(users.id, targetUserId));
    }

    // Update credentials fields
    if (updates.email || updates.password) {
      const credPatch: Record<string, unknown> = { updatedAt: new Date() };

      if (updates.email) {
        const normalizedEmail = updates.email.toLowerCase();
        const existing = await db.query.userCredentials.findFirst({
          where: eq(userCredentials.email, normalizedEmail),
        });
        if (existing && existing.actorId !== targetUserId) {
          return err("EMAIL_EXISTS", "Email already registered");
        }
        credPatch.email = normalizedEmail;
        changes.email = { to: normalizedEmail };
      }

      if (updates.password) {
        const passwordHash = await hashPlaintextPassword(updates.password);
        credPatch.passwordHash = passwordHash;
        changes.password = { changed: true };
      }

      await db
        .update(userCredentials)
        .set(credPatch)
        .where(eq(userCredentials.actorId, targetUserId));
    }

    // Invalidate sessions if password changed
    if (updates.password) {
      await invalidateUserSessions(targetUserId);
    }

    await logActivity(
      adminId,
      AdminActionType.USER_UPDATED,
      "user",
      targetUserId,
      {},
      changes,
      ipAddress,
    );

    return ok({ userId: targetUserId });
  } catch (error) {
    log.error("Failed to update user", { error, targetUserId });
    return err("INVALID_REQUEST", "Failed to update user");
  }
}

// ============================================================================
// Activity & Stats Functions
// ============================================================================

/**
 * Get user activity logs (logins, suspensions, admin actions)
 */
export async function getUserActivity(
  userId: string,
  limit: number = 50,
  offset: number = 0,
): Promise<{
  loginHistory: UserLoginHistoryType[];
  suspensionHistory: UserSuspension[];
  total: number;
}> {
  const [logins, suspensions] = await Promise.all([
    db.query.userLoginHistory.findMany({
      where: eq(userLoginHistory.userId, userId),
      orderBy: desc(userLoginHistory.createdAt),
      limit,
      offset,
    }),
    db.query.userSuspensions.findMany({
      where: eq(userSuspensions.userId, userId),
      orderBy: desc(userSuspensions.createdAt),
    }),
  ]);

  const [countResult] = await db
    .select({ count: count() })
    .from(userLoginHistory)
    .where(eq(userLoginHistory.userId, userId));

  return {
    loginHistory: logins,
    suspensionHistory: suspensions,
    total: countResult?.count ?? 0,
  };
}

/**
 * Get platform statistics
 */
export async function getPlatformStats(): Promise<{
  totalUsers: number;
  activeUsers: {
    today: number;
    week: number;
    month: number;
  };
  totalServers: number;
  totalChannels: number;
  totalMessages: number;
  globalAdminCount: number;
  suspendedUserCount: number;
  emailVerifiedCount: number;
  registrationsToday: number;
  newServersToday: number;
}> {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const week = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const month = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    totalUsersResult,
    activeUsersTodayResult,
    activeUsersWeekResult,
    activeUsersMonthResult,
    totalServersResult,
    totalChannelsResult,
    totalMessagesResult,
    adminCountResult,
    suspendedCountResult,
    verifiedCountResult,
    registrationsTodayResult,
    newServersTodayResult,
  ] = await Promise.all([
    db.select({ count: count() }).from(users),
    db
      .select({
        count: sql<number>`COUNT(DISTINCT ${userLoginHistory.userId})`,
      })
      .from(userLoginHistory)
      .where(
        and(
          gt(userLoginHistory.createdAt, today),
          eq(userLoginHistory.success, true),
        ),
      ),
    db
      .select({
        count: sql<number>`COUNT(DISTINCT ${userLoginHistory.userId})`,
      })
      .from(userLoginHistory)
      .where(
        and(
          gt(userLoginHistory.createdAt, week),
          eq(userLoginHistory.success, true),
        ),
      ),
    db
      .select({
        count: sql<number>`COUNT(DISTINCT ${userLoginHistory.userId})`,
      })
      .from(userLoginHistory)
      .where(
        and(
          gt(userLoginHistory.createdAt, month),
          eq(userLoginHistory.success, true),
        ),
      ),
    db.select({ count: count() }).from(servers),
    db.select({ count: count() }).from(channels),
    db.select({ count: count() }).from(messages),
    db
      .select({ count: count() })
      .from(globalAdmins)
      .where(isNull(globalAdmins.revokedAt)),
    db
      .select({ count: count() })
      .from(userCredentials)
      .where(isNotNull(userCredentials.suspendedAt)),
    db
      .select({ count: count() })
      .from(userCredentials)
      .where(eq(userCredentials.emailVerified, true)),
    db.select({ count: count() }).from(users).where(gt(users.createdAt, today)),
    db
      .select({ count: count() })
      .from(servers)
      .where(gt(servers.createdAt, today)),
  ]);

  return {
    totalUsers: totalUsersResult[0]?.count ?? 0,
    activeUsers: {
      today: activeUsersTodayResult[0]?.count ?? 0,
      week: activeUsersWeekResult[0]?.count ?? 0,
      month: activeUsersMonthResult[0]?.count ?? 0,
    },
    totalServers: totalServersResult[0]?.count ?? 0,
    totalChannels: totalChannelsResult[0]?.count ?? 0,
    totalMessages: totalMessagesResult[0]?.count ?? 0,
    globalAdminCount: adminCountResult[0]?.count ?? 0,
    suspendedUserCount: suspendedCountResult[0]?.count ?? 0,
    emailVerifiedCount: verifiedCountResult[0]?.count ?? 0,
    registrationsToday: registrationsTodayResult[0]?.count ?? 0,
    newServersToday: newServersTodayResult[0]?.count ?? 0,
  };
}

/**
 * Get global activity logs with pagination
 */
export async function getGlobalActivityLogs(
  limit: number = 50,
  offset: number = 0,
  actionType?: string,
  dateFrom?: Date,
  dateTo?: Date,
): Promise<{
  logs: GlobalActivityLog[];
  total: number;
}> {
  const conditions = [];
  if (actionType)
    conditions.push(eq(globalActivityLogs.actionType, actionType));
  if (dateFrom) conditions.push(gte(globalActivityLogs.createdAt, dateFrom));
  if (dateTo) conditions.push(lte(globalActivityLogs.createdAt, dateTo));

  const whereCondition = conditions.length > 0 ? and(...conditions) : undefined;

  const [logs, countResult] = await Promise.all([
    db.query.globalActivityLogs.findMany({
      where: whereCondition,
      orderBy: desc(globalActivityLogs.createdAt),
      limit,
      offset,
    }),
    db
      .select({ count: count() })
      .from(globalActivityLogs)
      .where(whereCondition),
  ]);

  return {
    logs,
    total: countResult[0]?.count ?? 0,
  };
}
