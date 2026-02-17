// F020: Global Admin Routes
// RESTful API endpoints for platform-wide administration
// All routes are protected by globalAdminMiddleware

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import {
  db,
  users,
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
import { globalAdminMiddleware } from "../middleware/global-admin-middleware";
import { rateLimit } from "../lib/redis";
import {
  createUserWithVerification,
  suspendUser,
  unsuspendUser,
  forcePasswordReset,
  grantGlobalAdmin,
  revokeGlobalAdmin,
  toggleBotStatus,
  getUserActivity,
  getPlatformStats,
  getGlobalActivityLogs,
} from "../services/admin-service";
import type { Context } from "hono";

const router = new Hono();

// Helper to get IP address from context (set by globalAdminMiddleware)
function getIpAddress(c: Context): string | null {
  const xForwardedFor = c.req.header("x-forwarded-for");
  return xForwardedFor
    ? (xForwardedFor.split(",")[0]?.trim() ?? null)
    : (c.req.header("cf-connecting-ip") ?? null);
}

// Apply global admin middleware to all routes
router.use("*", globalAdminMiddleware);

// ============================================================================
// User Management Endpoints
// ============================================================================

// GET /api/v1/admin/users - List/search users
const userListSchema = z.object({
  search: z.string().optional(),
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

router.get("/users", zValidator("query", userListSchema), async (c) => {
  const query = c.req.valid("query") as z.infer<typeof userListSchema>;
  const userId = c.get("userId") as string;

  // Rate limit
  const limited = await rateLimit(`admin:list_users:${userId}`, 20, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
  }

  try {
    const whereConditions: SQL[] = [];

    // Search by username or email
    if (query.search) {
      const searchPattern = `%${query.search.toLowerCase()}%`;
      const searchCondition = or(
        like(users.username, searchPattern),
        like(users.email, searchPattern),
      );
      if (searchCondition) {
        whereConditions.push(searchCondition);
      }
    }

    // Filter by verification status
    if (query.verified !== undefined) {
      whereConditions.push(eq(users.emailVerified, query.verified));
    }

    // Filter by suspension status
    if (query.suspended !== undefined) {
      if (query.suspended) {
        whereConditions.push(not(isNull(users.suspendedAt)));
      } else {
        whereConditions.push(isNull(users.suspendedAt));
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

    // Get users with activity stats
    const userList = await db.query.users.findMany({
      where: whereConditions.length > 0 ? and(...whereConditions) : undefined,
      limit: query.limit,
      offset: query.offset,
      orderBy: desc(users.createdAt),
    });

    const [countResult] = await db
      .select({ count: count() })
      .from(users)
      .where(whereConditions.length > 0 ? and(...whereConditions) : undefined);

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
        userType: u.userType,
      },
      isGlobalAdmin: adminSet.has(u.id),
      userType: u.userType,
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
});

// POST /api/v1/admin/users - Create user with verification
const createUserSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(32),
  password: z.string().min(8),
  grantGlobalAdmin: z.boolean().optional().default(false),
});

router.post("/users", zValidator("json", createUserSchema), async (c) => {
  const body = c.req.valid("json") as z.infer<typeof createUserSchema>;
  const adminId = c.get("userId") as string;
  const ipAddress = getIpAddress(c);

  // Rate limit (stricter for user creation)
  const limited = await rateLimit(`admin:create_user:${adminId}`, 10, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
  }

  const result = await createUserWithVerification(
    adminId,
    body.email,
    body.username,
    body.password,
    body.grantGlobalAdmin,
    ipAddress,
  );

  if (!result.ok) {
    return c.json(
      {
        code: result.error.code,
        message: result.error.message,
        details: result.error.details,
      },
      400,
    );
  }

  return c.json(result.value, 201);
});

// GET /api/v1/admin/users/:id - Get user details with activity
router.get("/users/:id", async (c) => {
  const { id: userId } = c.req.param();

  try {
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json({ code: "USER_NOT_FOUND", message: "User not found" }, 404);
    }

    const activity = await getUserActivity(userId, 20, 0);

    const [serverCount] = await db
      .select({ count: count() })
      .from(members)
      .where(eq(members.userId, userId));

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.displayName,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        emailVerified: user.emailVerified,
        suspendedAt: user.suspendedAt,
        suspendedUntil: user.suspendedUntil,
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
});

// PATCH /api/v1/admin/users/:id/suspend - Suspend user
const suspendSchema = z.object({
  reason: z.string(),
  expiresAt: z.string().datetime().optional(),
});

router.patch(
  "/users/:id/suspend",
  zValidator("json", suspendSchema),
  async (c) => {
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

    if (!result.ok) {
      return c.json(
        {
          code: result.error.code,
          message: result.error.message,
        },
        400,
      );
    }

    return c.json(result.value);
  },
);

// PATCH /api/v1/admin/users/:id/unsuspend - Unsuspend user
router.patch("/users/:id/unsuspend", async (c) => {
  const { id: userId } = c.req.param();
  const adminId = c.get("userId") as string;
  const ipAddress = getIpAddress(c);

  const limited = await rateLimit(`admin:user_action:${adminId}`, 10, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
  }

  const result = await unsuspendUser(
    adminId,
    userId,
    "Lifted by admin",
    ipAddress,
  );

  if (!result.ok) {
    return c.json(
      {
        code: result.error.code,
        message: result.error.message,
      },
      400,
    );
  }

  return c.json({ success: true });
});

// POST /api/v1/admin/users/:id/force-reset - Force password reset
const forceResetSchema = z.object({
  reason: z.string().min(1).max(500).optional().default("Forced by admin"),
});

router.post(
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

    if (!result.ok) {
      return c.json(
        {
          code: result.error.code,
          message: result.error.message,
        },
        400,
      );
    }

    return c.json({ success: true });
  },
);

// PATCH /api/v1/admin/users/:id/toggle-bot - Toggle bot status
const toggleBotSchema = z.object({
  isBot: z.boolean(),
});

router.patch(
  "/users/:id/toggle-bot",
  zValidator("json", toggleBotSchema),
  async (c) => {
    const { id: userId } = c.req.param();
    const body = c.req.valid("json") as z.infer<typeof toggleBotSchema>;
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    const limited = await rateLimit(`admin:user_action:${adminId}`, 10, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await toggleBotStatus(
      adminId,
      userId,
      body.isBot,
      ipAddress,
    );

    if (!result.ok) {
      return c.json(
        {
          code: result.error.code,
          message: result.error.message,
        },
        400,
      );
    }

    return c.json({ success: true });
  },
);

// ============================================================================
// Global Admin Management Endpoints
// ============================================================================

// POST /api/v1/admin/users/:id/grant-admin - Grant global admin
router.post("/users/:id/grant-admin", async (c) => {
  const { id: userId } = c.req.param();
  const adminId = c.get("userId") as string;
  const ipAddress = getIpAddress(c);

  const limited = await rateLimit(`admin:grant_admin:${adminId}`, 5, 300);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
  }

  const result = await grantGlobalAdmin(
    adminId,
    userId,
    "Granted by admin",
    ipAddress,
  );

  if (!result.ok) {
    return c.json(
      {
        code: result.error.code,
        message: result.error.message,
      },
      400,
    );
  }

  return c.json(result.value, 201);
});

// DELETE /api/v1/admin/users/:id/revoke-admin - Revoke global admin
router.delete("/users/:id/revoke-admin", async (c) => {
  const { id: userId } = c.req.param();
  const adminId = c.get("userId") as string;
  const ipAddress = getIpAddress(c);

  const limited = await rateLimit(`admin:grant_admin:${adminId}`, 5, 300);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
  }

  const result = await revokeGlobalAdmin(
    adminId,
    userId,
    "Revoked by admin",
    ipAddress,
  );

  if (!result.ok) {
    return c.json(
      {
        code: result.error.code,
        message: result.error.message,
      },
      400,
    );
  }

  return c.json({ success: true });
});

// ============================================================================
// Server Management Endpoints
// ============================================================================

// GET /api/v1/admin/servers - List all servers
const serverListSchema = z.object({
  search: z.string().optional(),
  limit: z.coerce.number().max(100).default(20),
  offset: z.coerce.number().default(0),
});

router.get("/servers", zValidator("query", serverListSchema), async (c) => {
  const query = c.req.valid("query") as z.infer<typeof serverListSchema>;
  const adminId = c.get("userId");

  const limited = await rateLimit(`admin:list_servers:${adminId}`, 30, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
  }

  try {
    const serverList = await db.query.servers.findMany({
      where: query.search ? like(servers.name, `%${query.search}%`) : undefined,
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
});

// ============================================================================
// Platform Stats & Activity Endpoints
// ============================================================================

// GET /api/v1/admin/stats - Get platform statistics
router.get("/stats", async (c) => {
  const adminId = c.get("userId") as string;

  const limited = await rateLimit(`admin:stats:${adminId}`, 30, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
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
});

// GET /api/v1/admin/activity - Get global activity logs
const activitySchema = z.object({
  actionType: z.string().optional(),
  limit: z.coerce.number().max(200).default(50),
  offset: z.coerce.number().default(0),
});

router.get("/activity", zValidator("query", activitySchema), async (c) => {
  const query = c.req.valid("query") as z.infer<typeof activitySchema>;
  const adminId = c.get("userId");

  const limited = await rateLimit(`admin:activity:${adminId}`, 30, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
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
});

export default router;
