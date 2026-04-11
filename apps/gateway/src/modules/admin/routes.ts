// Audit log routes (F017) — server-scoped, requires VIEW_AUDIT_LOG permission

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { getAuditLogs } from "./audit-service";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";
import { rateLimit } from "../../platform/redis";
import type { AuditActionType, AuditTargetType } from "@commune/types";

const getAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).optional(),
  before: z.string().uuid().optional(),
  actionType: z.string().optional(),
  actorId: z.string().uuid().optional(),
  targetType: z.string().optional(),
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

      const options: {
        limit?: number;
        before?: string;
        actionType?: AuditActionType;
        actorId?: string;
        targetType?: AuditTargetType;
        targetId?: string;
      } = {};
      if (query.limit) options.limit = query.limit;
      if (query.before) options.before = query.before;
      if (query.actionType)
        options.actionType = query.actionType as AuditActionType;
      if (query.actorId) options.actorId = query.actorId;
      if (query.targetType)
        options.targetType = query.targetType as AuditTargetType;
      if (query.targetId) options.targetId = query.targetId;

      const result = await getAuditLogs(serverId, userId, options);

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
