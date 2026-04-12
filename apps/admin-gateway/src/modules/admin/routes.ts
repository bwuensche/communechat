// F020: Global Admin Routes (admin-gateway)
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
import {
  serviceError,
  rateLimit,
  escapeLikePattern,
} from "@commune/gateway-shared";
import {
  createUserWithVerification,
  suspendUser,
  unsuspendUser,
  forcePasswordReset,
  deleteUser,
  updateUser,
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
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "admin-gateway", "admin"]);

// Get IP address from context (set by globalAdminMiddleware)
function getIpAddress(c: Context): string | null {
  return (c.get("ipAddress") as string | undefined) ?? null;
}

// Get rate-limit identifier: use per-key rateLimitId for API key auth,
// otherwise fall back to the authenticated userId.
function getRateLimitId(c: Context): string {
  return (
    (c.get("rateLimitId") as string | undefined) ?? (c.get("userId") as string)
  );
}

// ============================================================================
// Validation Schemas
// ============================================================================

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

const createUserSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3).max(32),
  password: z.string().min(8),
  grantGlobalAdmin: z.boolean().optional().default(false),
});

const suspendSchema = z.object({
  reason: z.string().min(1).max(1000),
  expiresAt: z.string().datetime().optional(),
});

const forceResetSchema = z.object({
  reason: z.string().min(1).max(500).optional().default("Forced by admin"),
});

const updateUserSchema = z.object({
  email: z.string().email().optional(),
  username: z.string().min(3).max(32).optional(),
  displayName: z.string().min(1).max(64).optional(),
  password: z.string().min(8).optional(),
});

const userIdParamSchema = z.object({
  id: z.string().uuid(),
});

const serverListSchema = z.object({
  search: z.string().max(200).optional(),
  limit: z.coerce.number().max(100).default(20),
  offset: z.coerce.number().default(0),
});

const activitySchema = z.object({
  actionType: z.string().max(100).optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  limit: z.coerce.number().max(200).default(50),
  offset: z.coerce.number().default(0),
});

// ============================================================================
// Routes
// ============================================================================

const router = new Hono()
  .use("*", globalAdminMiddleware)

  // ============================================================================
  // User Management Endpoints
  // ============================================================================

  .get("/users", zValidator("query", userListSchema), async (c) => {
    const query = c.req.valid("query") as z.infer<typeof userListSchema>;

    const limited = await rateLimit(
      `admin:list_users:${getRateLimitId(c)}`,
      20,
      60,
    );
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const whereConditions: SQL[] = [];
      const credentialsConditions: SQL[] = [];

      if (query.verified !== undefined) {
        credentialsConditions.push(
          eq(userCredentials.emailVerified, query.verified),
        );
      }

      if (query.suspended !== undefined) {
        if (query.suspended) {
          credentialsConditions.push(not(isNull(userCredentials.suspendedAt)));
        } else {
          credentialsConditions.push(isNull(userCredentials.suspendedAt));
        }
      }

      if (query.admin !== undefined) {
        const adminUserIds = await db
          .select({ userId: globalAdmins.userId })
          .from(globalAdmins)
          .where(isNull(globalAdmins.revokedAt));

        const adminIds = adminUserIds.map((a) => a.userId);

        if (query.admin) {
          if (adminIds.length > 0) {
            whereConditions.push(inArray(users.id, adminIds));
          } else {
            return c.json({ users: [], total: 0, hasMore: false });
          }
        } else {
          if (adminIds.length > 0) {
            whereConditions.push(not(inArray(users.id, adminIds)));
          }
        }
      }

      const allConditions = [...whereConditions, ...credentialsConditions];
      if (query.search) {
        const escaped = escapeLikePattern(query.search.toLowerCase());
        const searchPattern = `%${escaped}%`;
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

      const userIds = userList.map((u) => u.id);

      const [loginCounts, serverCounts, adminUserIdsResult, lastLogins] =
        userIds.length > 0
          ? await Promise.all([
              db
                .select({
                  userId: userLoginHistory.userId,
                  count: count(),
                })
                .from(userLoginHistory)
                .where(inArray(userLoginHistory.userId, userIds))
                .groupBy(userLoginHistory.userId),
              db
                .select({ userId: members.userId, count: count() })
                .from(members)
                .where(inArray(members.userId, userIds))
                .groupBy(members.userId),
              db
                .select({ userId: globalAdmins.userId })
                .from(globalAdmins)
                .where(
                  and(
                    inArray(globalAdmins.userId, userIds),
                    isNull(globalAdmins.revokedAt),
                  ),
                ),
              db
                .select({
                  userId: userLoginHistory.userId,
                  lastLogin: userLoginHistory.createdAt,
                })
                .from(userLoginHistory)
                .where(inArray(userLoginHistory.userId, userIds))
                .orderBy(desc(userLoginHistory.createdAt)),
            ])
          : [[], [], [], []];

      const loginCountMap = new Map(
        loginCounts.map((lc) => [lc.userId, lc.count]),
      );
      const serverCountMap = new Map(
        serverCounts.map((sc) => [sc.userId, sc.count]),
      );
      const adminSet = new Set(adminUserIdsResult.map((a) => a.userId));
      const lastLoginMap = new Map<string, Date>();
      for (const login of lastLogins) {
        if (!lastLoginMap.has(login.userId)) {
          lastLoginMap.set(login.userId, login.lastLogin);
        }
      }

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
      log.error("Error listing users", { error });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to list users" },
        500,
      );
    }
  })

  .post("/users", zValidator("json", createUserSchema), async (c) => {
    const body = c.req.valid("json") as z.infer<typeof createUserSchema>;
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    const limited = await rateLimit(
      `admin:create_user:${getRateLimitId(c)}`,
      10,
      60,
    );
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

  .get("/users/:id", zValidator("param", userIdParamSchema), async (c) => {
    const { id: userId } = c.req.valid("param");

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

      const [credentials, activity, [serverCount]] = await Promise.all([
        db.query.userCredentials.findFirst({
          where: eq(userCredentials.actorId, userId),
        }),
        getUserActivity(userId, 20, 0),
        db
          .select({ count: count() })
          .from(members)
          .where(eq(members.userId, userId)),
      ]);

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
      log.error("Error fetching user", { error });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch user" },
        500,
      );
    }
  })

  .patch(
    "/users/:id/suspend",
    zValidator("param", userIdParamSchema),
    zValidator("json", suspendSchema),
    async (c) => {
      const { id: userId } = c.req.valid("param");
      const body = c.req.valid("json") as z.infer<typeof suspendSchema>;
      const adminId = c.get("userId") as string;
      const ipAddress = getIpAddress(c);

      const limited = await rateLimit(
        `admin:user_action:${getRateLimitId(c)}`,
        10,
        60,
      );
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
    },
  )

  .patch(
    "/users/:id/unsuspend",
    zValidator("param", userIdParamSchema),
    async (c) => {
      const { id: userId } = c.req.valid("param");
      const adminId = c.get("userId") as string;
      const ipAddress = getIpAddress(c);

      const limited = await rateLimit(
        `admin:user_action:${getRateLimitId(c)}`,
        10,
        60,
      );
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
    },
  )

  .post(
    "/users/:id/force-reset",
    zValidator("param", userIdParamSchema),
    zValidator("json", forceResetSchema),
    async (c) => {
      const { id: userId } = c.req.valid("param");
      const body = c.req.valid("json") as z.infer<typeof forceResetSchema>;
      const adminId = c.get("userId") as string;
      const ipAddress = getIpAddress(c);

      const limited = await rateLimit(
        `admin:user_action:${getRateLimitId(c)}`,
        10,
        60,
      );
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

  .post(
    "/users/:id/grant-admin",
    zValidator("param", userIdParamSchema),
    async (c) => {
      const { id: userId } = c.req.valid("param");
      const adminId = c.get("userId") as string;
      const ipAddress = getIpAddress(c);

      const limited = await rateLimit(
        `admin:grant_admin:${getRateLimitId(c)}`,
        5,
        300,
      );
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
    },
  )

  .delete(
    "/users/:id/revoke-admin",
    zValidator("param", userIdParamSchema),
    async (c) => {
      const { id: userId } = c.req.valid("param");
      const adminId = c.get("userId") as string;
      const ipAddress = getIpAddress(c);

      const limited = await rateLimit(
        `admin:grant_admin:${getRateLimitId(c)}`,
        5,
        300,
      );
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
    },
  )

  // ============================================================================
  // User Update & Delete Endpoints (for IaC / programmatic access)
  // ============================================================================

  .patch(
    "/users/:id",
    zValidator("param", userIdParamSchema),
    zValidator("json", updateUserSchema),
    async (c) => {
      const { id: userId } = c.req.valid("param");
      const body = c.req.valid("json") as z.infer<typeof updateUserSchema>;
      const adminId = c.get("userId") as string;
      const ipAddress = getIpAddress(c);

      const limited = await rateLimit(
        `admin:user_action:${getRateLimitId(c)}`,
        10,
        60,
      );
      if (limited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many requests" },
          429,
        );
      }

      const result = await updateUser(adminId, userId, body, ipAddress);
      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value);
    },
  )

  .delete("/users/:id", zValidator("param", userIdParamSchema), async (c) => {
    const { id: userId } = c.req.valid("param");
    const adminId = c.get("userId") as string;
    const ipAddress = getIpAddress(c);

    const limited = await rateLimit(
      `admin:user_action:${getRateLimitId(c)}`,
      10,
      60,
    );
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await deleteUser(adminId, userId, ipAddress);
    if (!result.ok) return serviceError(c, result.error);

    return c.json({ success: true });
  })

  // ============================================================================
  // Server Management Endpoints
  // ============================================================================

  .get("/servers", zValidator("query", serverListSchema), async (c) => {
    const query = c.req.valid("query") as z.infer<typeof serverListSchema>;

    const limited = await rateLimit(
      `admin:list_servers:${getRateLimitId(c)}`,
      30,
      60,
    );
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const searchWhere = query.search
        ? like(servers.name, `%${escapeLikePattern(query.search)}%`)
        : undefined;

      const serverList = await db.query.servers.findMany({
        where: searchWhere,
        limit: query.limit,
        offset: query.offset,
        orderBy: desc(servers.createdAt),
      });

      const [countResult] = await db
        .select({ count: count() })
        .from(servers)
        .where(searchWhere);

      const serverIds = serverList.map((s) => s.id);

      const [memberCounts, channelCounts] =
        serverIds.length > 0
          ? await Promise.all([
              db
                .select({
                  serverId: members.serverId,
                  count: count(),
                })
                .from(members)
                .where(inArray(members.serverId, serverIds))
                .groupBy(members.serverId),
              db
                .select({
                  serverId: channels.serverId,
                  count: count(),
                })
                .from(channels)
                .where(inArray(channels.serverId, serverIds))
                .groupBy(channels.serverId),
            ])
          : [[], []];

      const memberCountMap = new Map(
        memberCounts.map((m) => [m.serverId, m.count]),
      );
      const channelCountMap = new Map(
        channelCounts.map((ch) => [ch.serverId, ch.count]),
      );

      const serversWithStats = serverList.map((s) => ({
        id: s.id,
        name: s.name,
        iconUrl: s.iconUrl,
        createdAt: s.createdAt,
        memberCount: memberCountMap.get(s.id) ?? 0,
        channelCount: channelCountMap.get(s.id) ?? 0,
      }));

      return c.json({
        servers: serversWithStats,
        total: countResult?.count ?? 0,
        hasMore: query.offset + query.limit < (countResult?.count ?? 0),
      });
    } catch (error) {
      log.error("Error listing servers", { error });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to list servers" },
        500,
      );
    }
  })

  // ============================================================================
  // Platform Stats & Activity Endpoints
  // ============================================================================

  .get("/stats", async (c) => {
    const limited = await rateLimit(`admin:stats:${getRateLimitId(c)}`, 30, 60);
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
      log.error("Error fetching stats", { error });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch stats" },
        500,
      );
    }
  })

  .get("/activity", zValidator("query", activitySchema), async (c) => {
    const query = c.req.valid("query") as z.infer<typeof activitySchema>;

    const limited = await rateLimit(
      `admin:activity:${getRateLimitId(c)}`,
      30,
      60,
    );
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
        query.dateFrom,
        query.dateTo,
      );
      return c.json({
        logs: result.logs,
        total: result.total,
        hasMore: query.offset + query.limit < result.total,
      });
    } catch (error) {
      log.error("Error fetching activity logs", { error });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch activity logs" },
        500,
      );
    }
  })

  // ============================================================================
  // Platform Settings Endpoints (F053)
  // ============================================================================

  .get("/settings", async (c) => {
    const limited = await rateLimit(
      `admin:settings_read:${getRateLimitId(c)}`,
      30,
      60,
    );
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const settings = await getPlatformSettings();
      const registrationEnvOverride =
        process.env.REGISTRATION_ENABLED === "false";
      return c.json({
        ...settings,
        _overrides: {
          registrationEnabled: registrationEnvOverride
            ? { locked: true, value: false }
            : null,
        },
      });
    } catch (error) {
      log.error("Error fetching platform settings", { error });
      return c.json(
        {
          code: "INTERNAL_ERROR",
          message: "Failed to fetch platform settings",
        },
        500,
      );
    }
  })

  .patch(
    "/settings",
    zValidator(
      "json",
      z.object({
        maxScreenShareQuality: z
          .enum(["720p30", "1080p30", "1080p60", "1440p30", "1440p60"])
          .optional(),
        fileUploadMaxSizeMb: z.number().int().min(1).max(100).optional(),
        registrationEnabled: z.boolean().optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("userId") as string;
      const patch = c.req.valid("json");

      const limited = await rateLimit(
        `admin:settings_write:${getRateLimitId(c)}`,
        10,
        60,
      );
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
        log.error("Error updating platform settings", { error });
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
