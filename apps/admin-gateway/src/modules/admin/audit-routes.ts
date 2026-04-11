// Audit log API routes (F017) — admin-gateway
// Admin-only audit log access (no per-server permission checks)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { getAuditLogs, getAuditLogEntry } from "./audit-service";
import { globalAdminMiddleware } from "../../platform/global-admin-middleware";
import { serviceError, rateLimit } from "@commune/gateway-shared";
import type { AuditActionType, AuditTargetType } from "@commune/types";

const AUDIT_ACTION_TYPES: [string, ...string[]] = [
  "SERVER_UPDATE",
  "SERVER_DELETE",
  "ROLE_CREATE",
  "ROLE_UPDATE",
  "ROLE_DELETE",
  "ROLES_REORDER",
  "MEMBER_JOIN",
  "MEMBER_LEAVE",
  "MEMBER_KICK",
  "MEMBER_BAN",
  "MEMBER_UNBAN",
  "MEMBER_ROLES_UPDATE",
  "MEMBER_NICKNAME_UPDATE",
  "CHANNEL_CREATE",
  "CHANNEL_UPDATE",
  "CHANNEL_DELETE",
  "CATEGORY_CREATE",
  "CATEGORY_UPDATE",
  "CATEGORY_DELETE",
  "MESSAGE_DELETE_MOD",
  "MESSAGES_BULK_DELETE",
  "MESSAGE_PIN",
  "MESSAGE_UNPIN",
  "INVITE_CREATE",
  "INVITE_DELETE",
  "PERMISSION_OVERRIDE_CREATE",
  "PERMISSION_OVERRIDE_UPDATE",
  "PERMISSION_OVERRIDE_DELETE",
];

const AUDIT_TARGET_TYPES: [string, ...string[]] = [
  "server",
  "role",
  "member",
  "channel",
  "category",
  "message",
  "invite",
  "permission_override",
];

/** Query params schema for listing audit logs */
const getAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).optional(),
  before: z.string().uuid().optional(),
  actionType: z.enum(AUDIT_ACTION_TYPES).optional(),
  actorId: z.string().uuid().optional(),
  targetType: z.enum(AUDIT_TARGET_TYPES).optional(),
  targetId: z.string().uuid().optional(),
});

// All audit routes require global admin auth
const auditRoutes = new Hono()
  .use("*", globalAdminMiddleware)

  /**
   * List audit log entries for a server. Admin-only (no per-server permission check).
   */
  .get(
    "/servers/:serverId/logs",
    zValidator("param", z.object({ serverId: z.string().uuid() })),
    zValidator("query", getAuditLogsQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const { serverId } = c.req.valid("param");
      const query = c.req.valid("query");

      // Rate limiting
      const limited = await rateLimit(`admin:audit:${userId}`, 60, 60);
      if (limited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many requests" },
          429,
        );
      }

      const result = await getAuditLogs(serverId, userId, {
        limit: query.limit,
        before: query.before,
        actionType: query.actionType as AuditActionType | undefined,
        actorId: query.actorId,
        targetType: query.targetType as AuditTargetType | undefined,
        targetId: query.targetId,
      });

      if (!result.ok) return serviceError(c, result.error);

      const serializedEntries = result.value.entries.map((entry) => ({
        ...entry,
        createdAt: entry.createdAt.toISOString(),
      }));

      return c.json({
        entries: serializedEntries,
        hasMore: result.value.hasMore,
      });
    },
  )

  /**
   * Get a single audit log entry by ID. Admin-only.
   */
  .get(
    "/:id",
    zValidator("param", z.object({ id: z.string().uuid() })),
    async (c) => {
      const userId = c.get("userId");
      const { id: entryId } = c.req.valid("param");

      const limited = await rateLimit(`admin:audit:${userId}`, 60, 60);
      if (limited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many requests" },
          429,
        );
      }

      const result = await getAuditLogEntry(entryId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({
        entry: {
          ...result.value,
          createdAt: result.value.createdAt.toISOString(),
        },
      });
    },
  );

export { auditRoutes };
