// Audit log API routes (F017) — admin-gateway
// Admin-only audit log access (no per-server permission checks)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { getAuditLogs, getAuditLogEntry } from "./audit-service";
import { globalAdminMiddleware } from "../../platform/global-admin-middleware";
import { serviceError, rateLimit } from "@commune/gateway-shared";
import type { AuditActionType, AuditTargetType } from "@commune/types";

/** Query params schema for listing audit logs */
const getAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).optional(),
  before: z.string().uuid().optional(),
  actionType: z.string().optional(),
  actorId: z.string().uuid().optional(),
  targetType: z.string().optional(),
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
    zValidator("query", getAuditLogsQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const serverId = c.req.param("serverId");
      const query = c.req.valid("query");

      // Rate limiting
      const limited = await rateLimit(`admin:audit:${userId}`, 60, 60);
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
  )

  /**
   * Get a single audit log entry by ID. Admin-only.
   */
  .get("/:id", async (c) => {
    const userId = c.get("userId");
    const entryId = c.req.param("id");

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
  });

export { auditRoutes };
