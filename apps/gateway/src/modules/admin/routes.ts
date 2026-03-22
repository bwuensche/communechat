// F020: Global Admin Routes
// RESTful API endpoints for platform-wide administration
// All routes are protected by globalAdminMiddleware

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import {
  db,
  users,
  userCredentials,
  servers,
  channels,
  members,
  userLoginHistory,
  globalAdmins,
} from "@commune/db";
import {
  eq,
  and,
  isNull,
  desc,
  like,
  count,
  or,
  not,
  inArray,
  SQL,
} from "drizzle-orm";
import { globalAdminMiddleware } from "../../platform/global-admin-middleware";
import { serviceError } from "../../platform/route-helpers";
import { rateLimit } from "../../platform/redis";
import {
  createUserWithVerification,
  suspendUser,
  unsuspendUser,
  forcePasswordReset,
  grantGlobalAdmin,
  revokeGlobalAdmin,
  getUserActivity,
  getPlatformStats,
  getGlobalActivityLogs,
} from "./service";
import {
  getPlatformSettings,
  updatePlatformSettings,
} from "./settings-service";
import type { Context } from "hono";

// Helper to get IP address from context (set by globalAdminMiddleware)
function getIpAddress(c: Context): string | null {
  const xForwardedFor = c.req.header("x-forwarded-for");
  return xForwardedFor
    ? (xForwardedFor.split(",")[0]?.trim() ?? null)
    : (c.req.header("cf-connecting-ip") ?? null);
}

// ============================================================================
// Validation Schemas
// ============================================================================

/** @internal Schema for GET /admin/users query params */
const userListSchema = z.object({
  search: z.string().max(200).optional(),
  verified: z
    .string()
    .transform((v) => v === "true")
    .optional(),
  suspended: z
    .string()
    .transform((v) => v === "true")
    .optional(),
  admin: z
    .string()
    .transform((v) => v === "true")
    .optional(),
  limit: z.coerce.number().max(100).default(20),
  offset: z.coerce.number().default(0),
});

/** @internal Schema for POST /admin/users body */
const createUserSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(32),
  password: z.string().min(8),
  grantGlobalAdmin: z.boolean().optional().default(false),
});

/** @internal Schema for PATCH /admin/users/:id/suspend body */
const suspendSchema = z.object({
  reason: z.string(),
  expiresAt: z.string().datetime().optional(),
});

/** @internal Schema for POST /admin/users/:id/force-reset body */
const forceResetSchema = z.object({
  reason: z.string().min(1).max(500).optional().default("Forced by admin"),
});

/** @internal Schema for GET /admin/servers query params */
const serverListSchema = z.object({
  search: z.string().max(200).optional(),
  limit: z.coerce.number().max(100).default(20),
  offset: z.coerce.number().default(0),
});

/** @internal Schema for GET /admin/activity query params */
const activitySchema = z.object({
  actionType: z.string().optional(),
  limit: z.coerce.number().max(200).default(50),
  offset: z.coerce.number().default(0),
});

// ============================================================================
// Routes
// ============================================================================

// Apply global admin middleware to all routes
const router = new Hono()
  .use("*", globalAdminMiddleware)

  // ============================================================================
  // User Management Endpoints
  // ============================================================================

  /**
   * List and search platform users with activity stats. Supports filtering by
   * verification, suspension, and admin status. Includes login count, server count,
   * and last login time. Rate-limited to 20 requests per minute.
   * @param {string} [query.search] - Search by username or email (case-insensitive LIKE)
   * @param {string} [query.verified] - Filter by email verification ("true"/"false")
   * @param {string} [query.suspended] - Filter by suspension status ("true"/"false")
   * @param {string} [query.admin] - Filter by global admin status ("true"/"false")
   * @param {number} [query.limit] - Page size (max 100, default 20)
   * @param {number} [query.offset] - Pagination offset (default 0)
   * @returns {200} { users: UserWithActivity[], total: number, hasMore: boolean }
   * @throws {429} RATE_LIMITED
   * @throws {500} INTERNAL_ERROR
   */
  .get("/users", zValidator("query", userListSchema), async (c) => {
    const query = c.req.valid("query") as z.infer<typeof userListSchema>;
    const userId = c.get("userId") as string;

    // Rate limit
    const limited = await rateLimit(`admin:list_users:${userId}`, 20, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const whereConditions: SQL[] = [];

      // Credentials conditions for filters on userCredentials fields
      const credentialsConditions: SQL[] = [];

      // Filter by verification status (emailVerified is on userCredentials)
      if (query.verified !== undefined) {
        credentialsConditions.push(
          eq(userCredentials.emailVerified, query.verified),
        );
      }

      // Filter by suspension status (suspendedAt is on userCredentials)
      if (query.suspended !== undefined) {
        if (query.suspended) {
          credentialsConditions.push(not(isNull(userCredentials.suspendedAt)));
        } else {
          credentialsConditions.push(isNull(userCredentials.suspendedAt));
        }
      }

      // Filter by admin status
      if (query.admin !== undefined) {
        // Get list of active admin user IDs
        const adminUserIds = await db
          .select({ userId: globalAdmins.userId })
          .from(globalAdmins)
          .where(isNull(globalAdmins.revokedAt));

        const adminIds = adminUserIds.map((a) => a.userId);

        if (query.admin) {
          // Show only admins
          if (adminIds.length > 0) {
            whereConditions.push(inArray(users.id, adminIds));
          } else {
            // No admins exist, return empty result
            return c.json({ users: [], total: 0, hasMore: false });
          }
        } else {
          // Show only non-admins
          if (adminIds.length > 0) {
            whereConditions.push(not(inArray(users.id, adminIds)));
          }
          // If no admins, all users are non-admins (no filter needed)
        }
      }

      // Always join with userCredentials to get email, verified, suspended fields
      // Build combined where clause
      const allConditions = [...whereConditions, ...credentialsConditions];
      if (query.search) {
        const searchPattern = `%${query.search.toLowerCase()}%`;
        const searchCondition = or(
          like(users.username, searchPattern),
          like(userCredentials.email, searchPattern),
        );
        if (searchCondition) {
          allConditions.push(searchCondition);
        }
      }
      const combinedWhere =
        allConditions.length > 0 ? and(...allConditions) : undefined;

      // Get users with credentials via left join
      const userList = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          status: users.status,
          customStatus: users.customStatus,
          actorType: users.actorType,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
          email: userCredentials.email,
          emailVerified: userCredentials.emailVerified,
          suspendedAt: userCredentials.suspendedAt,
          suspendedUntil: userCredentials.suspendedUntil,
        })
        .from(users)
        .leftJoin(userCredentials, eq(users.id, userCredentials.actorId))
        .where(combinedWhere)
        .orderBy(desc(users.createdAt))
        .limit(query.limit)
        .offset(query.offset);

      const [countResult] = await db
        .select({ count: count() })
        .from(users)
        .leftJoin(userCredentials, eq(users.id, userCredentials.actorId))
        .where(combinedWhere);

      // Batch fetch login counts and server counts to avoid N+1 queries
      const userIds = userList.map((u) => u.id);

      // Batch fetch login counts
      const loginCounts =
        userIds.length > 0
          ? await db
              .select({ userId: userLoginHistory.userId, count: count() })
              .from(userLoginHistory)
              .where(inArray(userLoginHistory.userId, userIds))
              .groupBy(userLoginHistory.userId)
          : [];

      const loginCountMap = new Map(
        loginCounts.map((lc) => [lc.userId, lc.count]),
      );

      // Batch fetch server counts
      const serverCounts =
        userIds.length > 0
          ? await db
              .select({ userId: members.userId, count: count() })
              .from(members)
              .where(inArray(members.userId, userIds))
              .groupBy(members.userId)
          : [];

      const serverCountMap = new Map(
        serverCounts.map((sc) => [sc.userId, sc.count]),
      );

      // Batch fetch global admin status
      const adminUserIds =
        userIds.length > 0
          ? await db
              .select({ userId: globalAdmins.userId })
              .from(globalAdmins)
              .where(
                and(
                  inArray(globalAdmins.userId, userIds),
                  isNull(globalAdmins.revokedAt),
                ),
              )
          : [];
      const adminSet = new Set(adminUserIds.map((a) => a.userId));

      // Batch fetch last login times
      const lastLogins =
        userIds.length > 0
          ? await db
              .select({
                userId: userLoginHistory.userId,
                lastLogin: userLoginHistory.createdAt,
              })
              .from(userLoginHistory)
              .where(inArray(userLoginHistory.userId, userIds))
              .orderBy(desc(userLoginHistory.createdAt))
          : [];

      // Group by userId and get the most recent login
      const lastLoginMap = new Map<string, Date>();
      for (const login of lastLogins) {
        if (!lastLoginMap.has(login.userId)) {
          lastLoginMap.set(login.userId, login.lastLogin);
        }
      }

      // Build response matching UserWithActivity interface
      const usersWithStats = userList.map((u) => ({
        user: {
          id: u.id,
          email: u.email,
          username: u.username,
          displayName: u.displayName,
          avatarUrl: u.avatarUrl,
          status: u.status,
          customStatus: u.customStatus,
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
          emailVerified: u.emailVerified,
          actorType: u.actorType,
        },
        isGlobalAdmin: adminSet.has(u.id),
        actorType: u.actorType,
        suspendedAt: u.suspendedAt,
        suspendedUntil: u.suspendedUntil,
        lastLoginAt: lastLoginMap.get(u.id) || null,
        loginCount: loginCountMap.get(u.id) || 0,
        serverCount: serverCountMap.get(u.id) || 0,
      }));

      return c.json({
        users: usersWithStats,
        total: countResult?.count ?? 0,
        hasMore: query.offset + query.limit < (countResult?.count ?? 0),
      });
    } catch (error) {
      console.error("Error listing users:", error);
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to list users" },
        500,
      );
    }
  })

  /**
   * Create a new user with immediate email verification (bypasses verification flow).
   * Optionally grant global admin privileges. Rate-limited to 10 per minute.
   * @param {string} json.email - User email address
   * @param {string} json.username - Username (3-32 chars)
   * @param {string} json.password - Password (min 8 chars)
   * @param {boolean} [json.grantGlobalAdmin] - Also make the user a global admin
   * @returns {201} { userId, email, username }
   * @throws {400} EMAIL_EXISTS | USERNAME_EXISTS | INVALID_REQUEST
   * @throws {429} RATE_LIMITED
   */
  .post("/users", zValidator("json", createUserSchema), async (c) => {
    const body = c.req.valid("json") as z.infer<typeof createUserSchema>;
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    // Rate limit (stricter for user creation)
    const limited = await rateLimit(`admin:create_user:${adminId}`, 10, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await createUserWithVerification(
      adminId,
      body.email,
      body.username,
      body.password,
      body.grantGlobalAdmin,
      ipAddress,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value, 201);
  })

  /**
   * Get a user's profile details with activity history (login history,
   * suspension history) and server membership count.
   * @param {string} id - User ID (path)
   * @returns {200} { user, activity: { loginHistory, suspensionHistory, total }, serverCount }
   * @throws {404} USER_NOT_FOUND
   * @throws {500} INTERNAL_ERROR
   */
  .get("/users/:id", async (c) => {
    const { id: userId } = c.req.param();

    try {
      const user = await db.query.users.findFirst({
        where: eq(users.id, userId),
      });

      if (!user) {
        return c.json(
          { code: "USER_NOT_FOUND", message: "User not found" },
          404,
        );
      }

      // Fetch credentials for auth-related fields
      const credentials = await db.query.userCredentials.findFirst({
        where: eq(userCredentials.actorId, userId),
      });

      const activity = await getUserActivity(userId, 20, 0);

      const [serverCount] = await db
        .select({ count: count() })
        .from(members)
        .where(eq(members.userId, userId));

      return c.json({
        user: {
          id: user.id,
          email: credentials?.email ?? null,
          username: user.username,
          displayName: user.displayName,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          emailVerified: credentials?.emailVerified ?? false,
          suspendedAt: credentials?.suspendedAt ?? null,
          suspendedUntil: credentials?.suspendedUntil ?? null,
        },
        activity,
        serverCount: serverCount?.count ?? 0,
      });
    } catch (error) {
      console.error("Error fetching user:", error);
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch user" },
        500,
      );
    }
  })

  /**
   * Suspend a user account. Prevents login and invalidates all active sessions.
   * Admins cannot suspend themselves. Rate-limited to 10 actions per minute.
   * @param {string} id - User ID (path)
   * @param {string} json.reason - Reason for suspension
   * @param {string} [json.expiresAt] - ISO 8601 datetime for auto-unsuspension
   * @returns {200} UserSuspension record
   * @throws {400} INVALID_REQUEST | USER_NOT_FOUND | USER_ALREADY_SUSPENDED
   * @throws {429} RATE_LIMITED
   */
  .patch("/users/:id/suspend", zValidator("json", suspendSchema), async (c) => {
    const { id: userId } = c.req.param();
    const body = c.req.valid("json") as z.infer<typeof suspendSchema>;
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    const limited = await rateLimit(`admin:user_action:${adminId}`, 10, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    const result = await suspendUser(
      adminId,
      userId,
      body.reason,
      expiresAt,
      ipAddress,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

  /**
   * Lift a user's suspension and restore login access.
   * Rate-limited to 10 actions per minute.
   * @param {string} id - User ID (path)
   * @returns {200} { success: true }
   * @throws {400} USER_NOT_SUSPENDED
   * @throws {429} RATE_LIMITED
   */
  .patch("/users/:id/unsuspend", async (c) => {
    const { id: userId } = c.req.param();
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    const limited = await rateLimit(`admin:user_action:${adminId}`, 10, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await unsuspendUser(
      adminId,
      userId,
      "Lifted by admin",
      ipAddress,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ success: true });
  })

  /**
   * Force a user to reset their password on next login. Invalidates all
   * active sessions so the user must re-authenticate. Rate-limited to 10 per minute.
   * @param {string} id - User ID (path)
   * @param {string} [json.reason] - Reason for the forced reset (max 500 chars)
   * @returns {200} { success: true }
   * @throws {400} USER_NOT_FOUND | INVALID_REQUEST
   * @throws {429} RATE_LIMITED
   */
  .post(
    "/users/:id/force-reset",
    zValidator("json", forceResetSchema),
    async (c) => {
      const { id: userId } = c.req.param();
      const body = c.req.valid("json") as z.infer<typeof forceResetSchema>;
      const adminId = c.get("userId") as string;
      const ipAddress = getIpAddress(c);

      const limited = await rateLimit(`admin:user_action:${adminId}`, 10, 60);
      if (limited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many requests" },
          429,
        );
      }

      const result = await forcePasswordReset(
        adminId,
        userId,
        body.reason,
        ipAddress,
      );

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ success: true });
    },
  )

  // ============================================================================
  // Global Admin Management Endpoints
  // ============================================================================

  /**
   * Grant global admin privileges to a user. Admins cannot promote themselves.
   * Rate-limited to 5 requests per 5 minutes.
   * @param {string} id - User ID (path)
   * @returns {201} GlobalAdmin record
   * @throws {400} USER_NOT_FOUND | USER_ALREADY_ADMIN | PERMISSION_DENIED (self-promotion)
   * @throws {429} RATE_LIMITED
   */
  .post("/users/:id/grant-admin", async (c) => {
    const { id: userId } = c.req.param();
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    const limited = await rateLimit(`admin:grant_admin:${adminId}`, 5, 300);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await grantGlobalAdmin(
      adminId,
      userId,
      "Granted by admin",
      ipAddress,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value, 201);
  })

  /**
   * Revoke global admin privileges from a user. Cannot revoke the last remaining
   * global admin. Invalidates all of the target's sessions. Rate-limited to 5 per 5 min.
   * @param {string} id - User ID (path)
   * @returns {200} { success: true }
   * @throws {400} USER_NOT_FOUND | LAST_ADMIN_CANNOT_BE_REVOKED
   * @throws {429} RATE_LIMITED
   */
  .delete("/users/:id/revoke-admin", async (c) => {
    const { id: userId } = c.req.param();
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    const limited = await rateLimit(`admin:grant_admin:${adminId}`, 5, 300);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await revokeGlobalAdmin(
      adminId,
      userId,
      "Revoked by admin",
      ipAddress,
    );

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ success: true });
  })

  // ============================================================================
  // Server Management Endpoints
  // ============================================================================

  /**
   * List all platform servers with member and channel counts. Supports name search
   * and pagination. Rate-limited to 30 per minute.
   * @param {string} [query.search] - Filter servers by name (LIKE match)
   * @param {number} [query.limit] - Page size (max 100, default 20)
   * @param {number} [query.offset] - Pagination offset (default 0)
   * @returns {200} { servers: ServerWithStats[], total: number, hasMore: boolean }
   * @throws {429} RATE_LIMITED
   * @throws {500} INTERNAL_ERROR
   */
  .get("/servers", zValidator("query", serverListSchema), async (c) => {
    const query = c.req.valid("query") as z.infer<typeof serverListSchema>;
    const adminId = c.get("userId");

    const limited = await rateLimit(`admin:list_servers:${adminId}`, 30, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const serverList = await db.query.servers.findMany({
        where: query.search
          ? like(servers.name, `%${query.search}%`)
          : undefined,
        limit: query.limit,
        offset: query.offset,
        orderBy: desc(servers.createdAt),
      });

      const [countResult] = await db
        .select({ count: count() })
        .from(servers)
        .where(
          query.search ? like(servers.name, `%${query.search}%`) : undefined,
        );

      // Add member and channel counts
      const serversWithStats = await Promise.all(
        serverList.map(async (s) => {
          const [memberCount] = await db
            .select({ count: count() })
            .from(members)
            .where(eq(members.serverId, s.id));

          const [channelCount] = await db
            .select({ count: count() })
            .from(channels)
            .where(eq(channels.serverId, s.id));

          return {
            id: s.id,
            name: s.name,
            iconUrl: s.iconUrl,
            createdAt: s.createdAt,
            memberCount: memberCount?.count ?? 0,
            channelCount: channelCount?.count ?? 0,
          };
        }),
      );

      return c.json({
        servers: serversWithStats,
        total: countResult?.count ?? 0,
        hasMore: query.offset + query.limit < (countResult?.count ?? 0),
      });
    } catch (error) {
      console.error("Error listing servers:", error);
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to list servers" },
        500,
      );
    }
  })

  // ============================================================================
  // Platform Stats & Activity Endpoints
  // ============================================================================

  /**
   * Get platform-wide statistics: total users, active users (today/week/month),
   * total servers, channels, messages, admin count, suspended users, verified users,
   * and today's registrations/new servers. Rate-limited to 30 per minute.
   * @returns {200} PlatformStats
   * @throws {429} RATE_LIMITED
   * @throws {500} INTERNAL_ERROR
   */
  .get("/stats", async (c) => {
    const adminId = c.get("userId") as string;

    const limited = await rateLimit(`admin:stats:${adminId}`, 30, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const stats = await getPlatformStats();
      return c.json(stats);
    } catch (error) {
      console.error("Error fetching stats:", error);
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch stats" },
        500,
      );
    }
  })

  /**
   * Get paginated global admin activity logs (user creation, suspensions,
   * admin grants, etc.). Optionally filter by action type. Rate-limited to 30/min.
   * @param {string} [query.actionType] - Filter by action type (e.g. "USER_SUSPENDED")
   * @param {number} [query.limit] - Page size (max 200, default 50)
   * @param {number} [query.offset] - Pagination offset (default 0)
   * @returns {200} { logs: GlobalActivityLog[], total: number, hasMore: boolean }
   * @throws {429} RATE_LIMITED
   * @throws {500} INTERNAL_ERROR
   */
  .get("/activity", zValidator("query", activitySchema), async (c) => {
    const query = c.req.valid("query") as z.infer<typeof activitySchema>;
    const adminId = c.get("userId");

    const limited = await rateLimit(`admin:activity:${adminId}`, 30, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const result = await getGlobalActivityLogs(
        query.limit,
        query.offset,
        query.actionType,
      );
      return c.json({
        logs: result.logs,
        total: result.total,
        hasMore: query.offset + query.limit < result.total,
      });
    } catch (error) {
      console.error("Error fetching activity logs:", error);
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch activity logs" },
        500,
      );
    }
  })

  // ============================================================================
  // Platform Settings Endpoints (F053)
  // ============================================================================

  /**
   * Get current platform settings. Returns merged defaults + stored values.
   * @returns {200} PlatformSettings
   */
  .get("/settings", async (c) => {
    const adminId = c.get("userId") as string;

    // Rate limit: 30 reads per minute
    const limited = await rateLimit(`admin:settings_read:${adminId}`, 30, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const settings = await getPlatformSettings();
      return c.json(settings);
    } catch (error) {
      console.error("Error fetching platform settings:", error);
      return c.json(
        {
          code: "INTERNAL_ERROR",
          message: "Failed to fetch platform settings",
        },
        500,
      );
    }
  })

  /**
   * Update platform settings. Merges provided fields into existing settings.
   * Invalidates Redis cache and logs the change.
   * @param {string} [json.maxScreenShareQuality] - Platform-wide max screen share quality
   * @param {number} [json.fileUploadMaxSizeMb] - Platform-wide max file upload size in MB (1-100)
   * @returns {200} PlatformSettings (merged with defaults)
   * @throws {500} INTERNAL_ERROR
   */
  .patch(
    "/settings",
    zValidator(
      "json",
      z.object({
        maxScreenShareQuality: z
          .enum(["720p30", "1080p30", "1080p60", "1440p30", "1440p60"])
          .optional(),
        fileUploadMaxSizeMb: z.number().int().min(1).max(100).optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("userId") as string;
      const patch = c.req.valid("json");

      // Rate limit: 10 updates per minute
      const limited = await rateLimit(`admin:settings_write:${userId}`, 10, 60);
      if (limited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many requests" },
          429,
        );
      }

      try {
        const result = await updatePlatformSettings(userId, patch);
        if (!result.ok) return serviceError(c, result.error);
        return c.json(result.value);
      } catch (error) {
        console.error("Error updating platform settings:", error);
        return c.json(
          {
            code: "INTERNAL_ERROR",
            message: "Failed to update platform settings",
          },
          500,
        );
      }
    },
  );

export default router;
