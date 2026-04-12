// Audit log routes (F017) — server-scoped, requires VIEW_AUDIT_LOG permission

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { getAuditLogs } from "./audit-service";
import { authMiddleware, requireScope } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";
import { rateLimit } from "../../platform/redis";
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
  "WEBHOOK_CREATE",
  "WEBHOOK_UPDATE",
  "WEBHOOK_DELETE",
  "WEBHOOK_TOKEN_REGENERATE",
  // F060: Agent governance actions
  "AGENT_UPDATE",
  "AGENT_DELETE",
  "AGENT_OWNERSHIP_TRANSFER",
  "AGENT_BINDING_CREATE",
  "AGENT_BINDING_UPDATE",
  "AGENT_BINDING_DELETE",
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
  "webhook",
  "agent",
  "agent_binding",
];

const getAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).optional(),
  before: z.string().uuid().optional(),
  actionType: z.enum(AUDIT_ACTION_TYPES).optional(),
  actorId: z.string().uuid().optional(),
  targetType: z.enum(AUDIT_TARGET_TYPES).optional(),
  targetId: z.string().uuid().optional(),
});

const auditRoutes = new Hono()
  .use("/*", authMiddleware)

  /**
   * List audit log entries for a server.
   * Requires VIEW_AUDIT_LOG permission on the server.
   */
  .get(
    "/servers/:serverId/audit-logs",
    requireScope("audit:read"),
    zValidator("query", getAuditLogsQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const query = c.req.valid("query");

      const limited = await rateLimit(`audit:${userId}:${serverId}`, 60, 60);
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
  );

export { auditRoutes };
