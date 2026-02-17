// F020: Global Admin Service
// Business logic for platform-wide administration operations

import {
  db,
  users,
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
  lt,
  count,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import type {
  AdminResult,
  AdminError,
  AdminErrorCode,
  AdminActionType,
  GlobalAdmin,
  UserSuspension,
  GlobalActivityLog,
  UserLoginHistory as UserLoginHistoryType,
} from "@commune/types/admin";
import { hashPassword } from "../lib/password";
import { redis } from "../lib/redis";

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Create an admin error
 */
function adminError(
  code: AdminErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AdminError {
  return { code, message, details };
}

/**
 * Invalidate all sessions for a user (used for suspension/revocation)
 */
async function invalidateUserSessions(userId: string): Promise<void> {
  // Delete all refresh tokens from Redis
  const pattern = `session:${userId}:*`;
  const keys = await redis.keys(pattern);
  if (keys.length > 0) {
    await redis.del(...keys);
  }

  // Add to revocation list (token cache invalidation)
  await redis.set(`revoked:${userId}`, Date.now(), "EX", 900); // 15 min (max access token lifetime)
}

/**
 * Create an activity log entry
 */
async function logActivity(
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

  // Check email uniqueness
  const existingEmail = await db.query.users.findFirst({
    where: eq(users.email, normalizedEmail),
  });
  if (existingEmail) {
    return {
      ok: false,
      error: adminError("EMAIL_EXISTS", "Email already registered"),
    };
  }

  // Check username uniqueness
  const existingUsername = await db.query.users.findFirst({
    where: eq(users.username, normalizedUsername),
  });
  if (existingUsername) {
    return {
      ok: false,
      error: adminError("USERNAME_EXISTS", "Username already taken"),
    };
  }

  try {
    // Hash password (double-hash: SHA-256 from client would come as input here in real scenario)
    const passwordHash = await hashPassword(password);

    // Create user with emailVerified=true (skip verification flow)
    const newUser = await db
      .insert(users)
      .values({
        email: normalizedEmail,
        username: normalizedUsername,
        displayName: username,
        passwordHash,
        emailVerified: true,
        emailVerifiedManually: true, // Mark as manually verified by admin
        verificationToken: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({
        id: users.id,
        email: users.email,
        username: users.username,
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
      "USER_CREATED" as AdminActionType,
      "user",
      userId,
      { email, username, grantedAdmin: grantGlobalAdmin },
      {},
      ipAddress,
    );

    return {
      ok: true,
      value: { userId, email: normalizedEmail, username: normalizedUsername },
    };
  } catch (error) {
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Failed to create user", {
        error: String(error),
      }),
    };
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
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Cannot suspend yourself"),
    };
  }

  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return {
      ok: false,
      error: adminError("USER_NOT_FOUND", `User ${targetUserId} not found`),
    };
  }

  // Check if already suspended
  const existing = await db.query.userSuspensions.findFirst({
    where: and(
      eq(userSuspensions.userId, targetUserId),
      isNull(userSuspensions.liftedAt),
    ),
  });
  if (existing) {
    return {
      ok: false,
      error: adminError("USER_ALREADY_SUSPENDED", "User is already suspended"),
    };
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

    // Update users table with suspension timestamp
    await db
      .update(users)
      .set({
        suspendedAt: new Date(),
        suspendedUntil: expiresAt,
      })
      .where(eq(users.id, targetUserId));

    // Invalidate all sessions
    await invalidateUserSessions(targetUserId);

    // Log activity
    await logActivity(
      adminId,
      "USER_SUSPENDED" as AdminActionType,
      "user",
      targetUserId,
      { reason, expiresAt: expiresAt?.toISOString() },
      {},
      ipAddress,
    );

    return { ok: true, value: suspension[0]! };
  } catch (error) {
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Failed to suspend user", {
        error: String(error),
      }),
    };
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
    return {
      ok: false,
      error: adminError(
        "USER_NOT_SUSPENDED",
        "User is not currently suspended",
      ),
    };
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

    // Clear suspension from users table
    await db
      .update(users)
      .set({
        suspendedAt: null,
        suspendedUntil: null,
      })
      .where(eq(users.id, targetUserId));

    // Log activity
    await logActivity(
      adminId,
      "USER_UNSUSPENDED" as AdminActionType,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return { ok: true, value: true };
  } catch (error) {
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Failed to unsuspend user", {
        error: String(error),
      }),
    };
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
    return {
      ok: false,
      error: adminError("USER_NOT_FOUND", `User ${targetUserId} not found`),
    };
  }

  try {
    // Set password_reset_required flag
    await db
      .update(users)
      .set({ passwordResetRequired: true })
      .where(eq(users.id, targetUserId));

    // Invalidate all sessions so user must login again and then reset
    await invalidateUserSessions(targetUserId);

    // Log activity
    await logActivity(
      adminId,
      "USER_PASSWORD_RESET_FORCED" as AdminActionType,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return { ok: true, value: true };
  } catch (error) {
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Failed to force password reset", {
        error: String(error),
      }),
    };
  }
}

// ============================================================================
// Bot Status Management Functions
// ============================================================================

/**
 * Toggle the bot/agent user type on a user account.
 * This controls whether a user can access agent memory endpoints.
 */
export async function toggleBotStatus(
  adminId: string,
  targetUserId: string,
  makeBotOrAgent: boolean,
  ipAddress: string | null = null,
): Promise<AdminResult<true>> {
  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return {
      ok: false,
      error: adminError("USER_NOT_FOUND", `User ${targetUserId} not found`),
    };
  }

  try {
    const userType = makeBotOrAgent ? "bot" : "human";
    await db.update(users).set({ userType }).where(eq(users.id, targetUserId));

    // Log activity
    await logActivity(
      adminId,
      "USER_BOT_STATUS_CHANGED" as AdminActionType,
      "user",
      targetUserId,
      { userType },
      {
        before: { userType: user.userType },
        after: { userType },
      },
      ipAddress,
    );

    return { ok: true, value: true };
  } catch (error) {
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Failed to update bot status", {
        error: String(error),
      }),
    };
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
    return {
      ok: false,
      error: adminError(
        "PERMISSION_DENIED",
        "Cannot grant admin privileges to yourself",
      ),
    };
  }

  // Verify user exists
  const user = await db.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!user) {
    return {
      ok: false,
      error: adminError("USER_NOT_FOUND", `User ${targetUserId} not found`),
    };
  }

  // Check if already admin
  const existing = await db.query.globalAdmins.findFirst({
    where: and(
      eq(globalAdmins.userId, targetUserId),
      isNull(globalAdmins.revokedAt),
    ),
  });
  if (existing) {
    return {
      ok: false,
      error: adminError("USER_ALREADY_ADMIN", "User is already a global admin"),
    };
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
      "ADMIN_GRANTED" as AdminActionType,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return { ok: true, value: admin[0]! };
  } catch (error) {
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Failed to grant admin", {
        error: String(error),
      }),
    };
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
    return {
      ok: false,
      error: adminError("USER_NOT_FOUND", "User is not a global admin"),
    };
  }

  // Last admin protection: prevent revoking if this is the only admin
  const adminCount = await db
    .select({ count: count() })
    .from(globalAdmins)
    .where(isNull(globalAdmins.revokedAt));

  if (adminCount[0] && adminCount[0].count <= 1) {
    return {
      ok: false,
      error: adminError(
        "LAST_ADMIN_CANNOT_BE_REVOKED",
        "Cannot revoke the last global admin",
      ),
    };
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
      "ADMIN_REVOKED" as AdminActionType,
      "user",
      targetUserId,
      { reason },
      {},
      ipAddress,
    );

    return { ok: true, value: true };
  } catch (error) {
    return {
      ok: false,
      error: adminError("INVALID_REQUEST", "Failed to revoke admin", {
        error: String(error),
      }),
    };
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
      .from(users)
      .where(isNotNull(users.suspendedAt)),
    db
      .select({ count: count() })
      .from(users)
      .where(eq(users.emailVerified, true)),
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
): Promise<{
  logs: GlobalActivityLog[];
  total: number;
}> {
  const whereCondition = actionType
    ? eq(globalActivityLogs.actionType, actionType)
    : undefined;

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
      .where(whereCondition ?? undefined),
  ]);

  return {
    logs,
    total: countResult[0]?.count ?? 0,
  };
}

// ============================================================================
// Export helper for logging activity from auth service
// ============================================================================

export { logActivity };
