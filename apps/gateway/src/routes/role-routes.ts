// Role and member API routes (F005)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { serializePermissionCatalog } from "@commune/permissions";
import {
  createRoleSchema,
  updateRoleSchema,
  reorderRolesSchema,
  updateMemberRolesSchema,
  updateMemberNicknameSchema,
  getMembersQuerySchema,
  searchMembersQuerySchema,
} from "@commune/utils";

import {
  getServerRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  reorderRoles,
} from "../services/role-service";
import {
  getServerMembers,
  getMember,
  updateMemberRoles,
  updateMemberNickname,
  searchServerMembers,
} from "../services/member-service";
import { authMiddleware } from "../middleware/auth-middleware";
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";
import { serializeRole } from "../lib/serializers";

const roleRoutes = new Hono();

// All role routes require authentication
roleRoutes.use("*", authMiddleware);

// GET /api/v1/permissions/catalog - List canonical permission catalog metadata
roleRoutes.get("/permissions/catalog", async (c) => {
  return c.json({ permissions: serializePermissionCatalog() });
});

// ============ Server-scoped role routes ============

// GET /api/v1/servers/:serverId/roles - List all roles for a server
roleRoutes.get("/servers/:serverId/roles", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");

  const result = await getServerRoles(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === "NOT_MEMBER" ? 403 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ roles: result.value.map(serializeRole) });
});

// POST /api/v1/servers/:serverId/roles - Create a new role
roleRoutes.post(
  "/servers/:serverId/roles",
  zValidator("json", createRoleSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const data = c.req.valid("json");

    const result = await createRole(serverId, userId, {
      name: data.name,
      color: data.color ?? null,
      permissions: data.permissions,
    });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "ROLE_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ role: serializeRole(result.value) }, 201);
  },
);

// PATCH /api/v1/servers/:serverId/roles/positions - Reorder roles
roleRoutes.patch(
  "/servers/:serverId/roles/positions",
  zValidator("json", reorderRolesSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const { roles } = c.req.valid("json");

    const result = await reorderRoles(serverId, userId, roles);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "ROLE_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  },
);

// ============ Individual role routes ============

// GET /api/v1/roles/:roleId - Get a single role
roleRoutes.get("/roles/:roleId", async (c) => {
  const userId = c.get("userId");
  const roleId = c.req.param("roleId");

  const result = await getRole(roleId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "ROLE_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ role: serializeRole(result.value) });
});

// PATCH /api/v1/roles/:roleId - Update a role
roleRoutes.patch(
  "/roles/:roleId",
  zValidator("json", updateRoleSchema),
  async (c) => {
    const userId = c.get("userId");
    const roleId = c.req.param("roleId");
    const updates = c.req.valid("json");

    const result = await updateRole(roleId, userId, {
      name: updates.name,
      color: updates.color,
      permissions: updates.permissions,
    });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "ROLE_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ role: serializeRole(result.value) });
  },
);

// DELETE /api/v1/roles/:roleId - Delete a role
roleRoutes.delete("/roles/:roleId", async (c) => {
  const userId = c.get("userId");
  const roleId = c.req.param("roleId");

  const result = await deleteRole(roleId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER"
        ? 403
        : code === "PERMISSION_DENIED"
          ? 403
          : code === "ROLE_NOT_FOUND"
            ? 404
            : code === "CANNOT_DELETE_DEFAULT"
              ? 400
              : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

// ============ Server-scoped member routes ============

// GET /api/v1/servers/:serverId/members - List all members
roleRoutes.get(
  "/servers/:serverId/members",
  zValidator("query", getMembersQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const { limit, after } = c.req.valid("query");

    const result = await getServerMembers(serverId, userId, { limit, after });

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_MEMBER" ? 403 : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  },
);

// GET /api/v1/servers/:serverId/members/search - Search members for autocomplete (F036)
roleRoutes.get(
  "/servers/:serverId/members/search",
  zValidator("query", searchMembersQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const { q, limit, userType } = c.req.valid("query");

    // Rate limit: 30 searches per minute per user per server (F036)
    const rateLimitResult = await checkRateLimitGeneric(
      `${userId}:${serverId}`,
      "memberSearch",
      RATE_LIMITS.memberSearch,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: `Too many search requests. Try again in ${rateLimitResult.resetIn} seconds.`,
        },
        429,
      );
    }

    const result = await searchServerMembers(serverId, userId, q, limit, {
      userTypeFilter: userType,
    });

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_MEMBER" ? 403 : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ members: result.value });
  },
);

// GET /api/v1/servers/:serverId/members/:userId - Get a single member
roleRoutes.get("/servers/:serverId/members/:targetUserId", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");
  const targetUserId = c.req.param("targetUserId");

  const result = await getMember(serverId, targetUserId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === "NOT_MEMBER" ? 403 : code === "MEMBER_NOT_FOUND" ? 404 : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ member: result.value });
});

// PATCH /api/v1/servers/:serverId/members/:userId/roles - Update member's roles
roleRoutes.patch(
  "/servers/:serverId/members/:targetUserId/roles",
  zValidator("json", updateMemberRolesSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const targetUserId = c.req.param("targetUserId");
    const { roleIds } = c.req.valid("json");

    const result = await updateMemberRoles(
      serverId,
      targetUserId,
      userId,
      roleIds,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "MEMBER_NOT_FOUND"
              ? 404
              : code === "ROLE_NOT_FOUND"
                ? 404
                : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ member: result.value });
  },
);

// PATCH /api/v1/servers/:serverId/members/:userId/nickname - Update member's nickname
roleRoutes.patch(
  "/servers/:serverId/members/:targetUserId/nickname",
  zValidator("json", updateMemberNicknameSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const targetUserId = c.req.param("targetUserId");
    const { nickname } = c.req.valid("json");

    const result = await updateMemberNickname(
      serverId,
      targetUserId,
      userId,
      nickname,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "MEMBER_NOT_FOUND"
              ? 404
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ member: result.value });
  },
);

export { roleRoutes };
