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
} from "./service";
import {
  getServerMembers,
  getMember,
  updateMemberRoles,
  updateMemberNickname,
  searchServerMembers,
} from "./member-service";
import { authMiddleware } from "../../platform/auth-middleware";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import { serializeRole } from "../../platform/serializers";

const roleRoutes = new Hono()
  // All role routes require authentication
  .use("*", authMiddleware)

  /**
   * List the canonical permission catalog. Returns all available permission
   * flags with their names, descriptions, and bit positions. No server membership required.
   * @returns {200} { permissions: PermissionCatalogEntry[] }
   */
  .get("/permissions/catalog", async (c) => {
    return c.json({ permissions: serializePermissionCatalog() });
  })

  // ============ Server-scoped role routes ============

  /**
   * List all roles for a server, ordered by position descending.
   * Requires server membership. Permissions are serialized as strings.
   * @param {string} serverId - Server ID (path)
   * @returns {200} { roles: Role[] }
   * @throws {403} NOT_MEMBER
   */
  .get("/servers/:serverId/roles", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    const result = await getServerRoles(serverId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_MEMBER" ? 403 : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ roles: result.value.map(serializeRole) });
  })
  /**
   * Create a new role in a server. Requires MANAGE_ROLES permission.
   * The new role is positioned one below the creator's highest role. Users cannot
   * grant permissions they do not have. Max 50 roles per server.
   * @param {string} serverId - Server ID (path)
   * @param {string} json.name - Role name (must be unique within server)
   * @param {string} [json.color] - Hex color code
   * @param {string} [json.permissions] - Permission bitmap as string
   * @returns {201} { role: Role }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {400} ROLE_LIMIT_EXCEEDED | DUPLICATE_NAME | CANNOT_GRANT_PERMISSIONS
   */
  .post(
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
  )
  /**
   * Bulk reorder roles within a server. Requires MANAGE_ROLES permission.
   * Users cannot move roles to positions equal to or higher than their own highest role.
   * The @everyone role must stay at position 0.
   * @param {string} serverId - Server ID (path)
   * @param {Array} json.roles - Array of { id, position }
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {400} CANNOT_MODIFY_DEFAULT_NAME | CANNOT_MODIFY_HIGHER_ROLE
   * @throws {404} ROLE_NOT_FOUND
   */
  .patch(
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
  )

  // ============ Individual role routes ============

  /**
   * Get a single role by ID. Requires membership in the role's server.
   * Permissions are serialized as a string.
   * @param {string} roleId - Role ID (path)
   * @returns {200} { role: Role }
   * @throws {403} NOT_MEMBER
   * @throws {404} ROLE_NOT_FOUND
   */
  .get("/roles/:roleId", async (c) => {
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
  })
  /**
   * Update a role's name, color, or permissions. Requires MANAGE_ROLES permission.
   * Users cannot modify roles at or above their own highest position, change the
   * @everyone role's name, or grant permissions they do not have.
   * @param {string} roleId - Role ID (path)
   * @param {string} [json.name] - New role name
   * @param {string|null} [json.color] - New hex color
   * @param {string} [json.permissions] - New permission bitmap as string
   * @returns {200} { role: Role }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {400} CANNOT_MODIFY_HIGHER_ROLE | CANNOT_MODIFY_DEFAULT_NAME | DUPLICATE_NAME | CANNOT_GRANT_PERMISSIONS
   * @throws {404} ROLE_NOT_FOUND
   */
  .patch("/roles/:roleId", zValidator("json", updateRoleSchema), async (c) => {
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
  })
  /**
   * Delete a role. Requires MANAGE_ROLES permission. The @everyone role cannot be
   * deleted. Users cannot delete roles at or above their own highest position.
   * Member role assignments are cascade-deleted.
   * @param {string} roleId - Role ID (path)
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {400} CANNOT_DELETE_DEFAULT | CANNOT_MODIFY_HIGHER_ROLE
   * @throws {404} ROLE_NOT_FOUND
   */
  .delete("/roles/:roleId", async (c) => {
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
  })

  // ============ Server-scoped member routes ============

  /**
   * List server members with user info and role assignments. Paginated via cursor.
   * Requires server membership. Returns members ordered by join date descending.
   * @param {string} serverId - Server ID (path)
   * @param {number} [query.limit] - Max members to return (default 50)
   * @param {string} [query.after] - User ID cursor for pagination
   * @returns {200} { members: MemberWithUser[], hasMore: boolean }
   * @throws {403} NOT_MEMBER
   */
  .get(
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
  )
  /**
   * Search server members by username, display name, or nickname for autocomplete (F036).
   * Uses prefix matching (ILIKE 'query%') for performance. Rate-limited to 30 requests
   * per minute per user per server. Requires server membership.
   * @param {string} serverId - Server ID (path)
   * @param {string} query.q - Search query prefix
   * @param {number} [query.limit] - Max results (default 8)
   * @param {string} [query.userType] - Filter by user type (e.g. "agent", "human")
   * @returns {200} { members: MemberSearchResult[] }
   * @throws {403} NOT_MEMBER
   * @throws {429} RATE_LIMITED
   */
  .get(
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
  )
  /**
   * Get a single server member with user info and role assignments.
   * Requires server membership.
   * @param {string} serverId - Server ID (path)
   * @param {string} targetUserId - Target user ID (path)
   * @returns {200} { member: MemberWithUser }
   * @throws {403} NOT_MEMBER
   * @throws {404} MEMBER_NOT_FOUND
   */
  .get("/servers/:serverId/members/:targetUserId", async (c) => {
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
  })
  /**
   * Replace a member's assigned roles. Requires MANAGE_ROLES permission.
   * Users cannot modify roles of members with equal or higher position, and cannot
   * assign roles at or above their own highest position. The @everyone role is implicit.
   * @param {string} serverId - Server ID (path)
   * @param {string} targetUserId - Target user ID (path)
   * @param {string[]} json.roleIds - New set of role IDs to assign
   * @returns {200} { member: MemberWithUser }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED | CANNOT_MODIFY_HIGHER_MEMBER | CANNOT_ASSIGN_HIGHER_ROLE
   * @throws {404} MEMBER_NOT_FOUND | ROLE_NOT_FOUND
   */
  .patch(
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
  )
  /**
   * Update a member's server nickname. Users can update their own nickname freely.
   * Updating another member's nickname requires MANAGE_ROLES permission.
   * @param {string} serverId - Server ID (path)
   * @param {string} targetUserId - Target user ID (path)
   * @param {string|null} json.nickname - New nickname (null to clear)
   * @returns {200} { member: MemberWithUser }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} MEMBER_NOT_FOUND
   */
  .patch(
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
