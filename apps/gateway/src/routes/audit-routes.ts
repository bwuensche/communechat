// Audit log API routes (F017)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';

import { getAuditLogs, getAuditLogEntry } from '../services/audit-service';
import { authMiddleware } from '../middleware/auth-middleware';
import { checkRateLimitGeneric, RATE_LIMITS } from '../lib/redis';
import type { AuditActionType, AuditTargetType } from '@commune/types';

const auditRoutes = new Hono();

// All audit routes require authentication
auditRoutes.use('*', authMiddleware);

// Query params schema for listing audit logs
const getAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).optional(),
  before: z.string().uuid().optional(),
  actionType: z.string().optional(),
  actorId: z.string().uuid().optional(),
  targetType: z.string().optional(),
  targetId: z.string().uuid().optional(),
});

// GET /api/v1/servers/:serverId/audit-logs - List audit logs for a server
auditRoutes.get(
  '/servers/:serverId/audit-logs',
  zValidator('query', getAuditLogsQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const query = c.req.valid('query');

    // Rate limiting
    const rateLimit = await checkRateLimitGeneric(userId, 'auditLogs', RATE_LIMITS.auditLogs);
    if (!rateLimit.allowed) {
      return c.json(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please slow down.',
          resetIn: rateLimit.resetIn,
        },
        429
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
    if (query.actionType) options.actionType = query.actionType as AuditActionType;
    if (query.actorId) options.actorId = query.actorId;
    if (query.targetType) options.targetType = query.targetType as AuditTargetType;
    if (query.targetId) options.targetId = query.targetId;

    const result = await getAuditLogs(serverId, userId, options);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER' ? 403
        : code === 'PERMISSION_DENIED' ? 403
        : 400;
      return c.json({ code, message }, status);
    }

    // Serialize entries (convert Date to ISO string, etc.)
    const serializedEntries = result.value.entries.map((entry) => ({
      ...entry,
      createdAt: entry.createdAt.toISOString(),
    }));

    return c.json({
      entries: serializedEntries,
      hasMore: result.value.hasMore,
    });
  }
);

// GET /api/v1/audit-logs/:id - Get a single audit log entry
auditRoutes.get('/audit-logs/:id', async (c) => {
  const userId = c.get('userId');
  const entryId = c.req.param('id');

  // Rate limiting
  const rateLimit = await checkRateLimitGeneric(userId, 'auditLogs', RATE_LIMITS.auditLogs);
  if (!rateLimit.allowed) {
    return c.json(
      {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please slow down.',
        resetIn: rateLimit.resetIn,
      },
      429
    );
  }

  const result = await getAuditLogEntry(entryId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'AUDIT_LOG_NOT_FOUND' ? 404
      : code === 'NOT_MEMBER' ? 403
      : code === 'PERMISSION_DENIED' ? 403
      : 400;
    return c.json({ code, message }, status);
  }

  return c.json({
    entry: {
      ...result.value,
      createdAt: result.value.createdAt.toISOString(),
    },
  });
});

export { auditRoutes };
