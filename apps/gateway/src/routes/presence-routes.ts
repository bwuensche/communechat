// Presence API routes (F008)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { updatePresenceSchema } from '@commune/utils';
import type { PresenceStatus } from '@commune/types';

import {
  getPresence,
  getUsersPresence,
  updateStatus,
  getUserServerIds,
} from '../services/presence-service';
import { publishPresenceEvent } from '../lib/pubsub';
import { authMiddleware } from '../middleware/auth-middleware';

const presenceRoutes = new Hono();

// All presence routes require authentication
presenceRoutes.use('*', authMiddleware);

// GET /api/v1/users/@me/presence - Get current user's presence
presenceRoutes.get('/users/@me/presence', async (c) => {
  const userId = c.get('userId');

  const presence = await getPresence(userId);

  if (!presence) {
    // User is offline / no presence data
    return c.json({
      status: 'offline' as PresenceStatus,
      customStatus: null,
      lastSeen: null,
    });
  }

  return c.json(presence);
});

// PATCH /api/v1/users/@me/presence - Update current user's presence
presenceRoutes.patch(
  '/users/@me/presence',
  zValidator('json', updatePresenceSchema),
  async (c) => {
    const userId = c.get('userId');
    const { status, customStatus } = c.req.valid('json');

    // At least one field must be provided
    if (status === undefined && customStatus === undefined) {
      return c.json(
        { code: 'INVALID_REQUEST', message: 'At least one field (status or customStatus) must be provided' },
        400
      );
    }

    // Update presence
    const result = await updateStatus(
      userId,
      status ?? 'online', // Default to online if not specified
      customStatus
    );

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, 400);
    }

    // Broadcast presence update to all servers user belongs to
    const serverIds = await getUserServerIds(userId);
    if (serverIds.length > 0) {
      await publishPresenceEvent(serverIds, {
        type: 'presence:update',
        userId,
        status: result.value.status,
        customStatus: result.value.customStatus,
        activity: result.value.activity,
      });
    }

    return c.json(result.value);
  }
);

// GET /api/v1/users/:userId/presence - Get another user's presence
presenceRoutes.get('/users/:userId/presence', async (c) => {
  const requestingUserId = c.get('userId');
  const targetUserId = c.req.param('userId');

  // Get requesting user's servers
  const requestingUserServers = await getUserServerIds(requestingUserId);
  const targetUserServers = await getUserServerIds(targetUserId);

  // Check if they share at least one server
  const sharedServer = requestingUserServers.some((serverId) =>
    targetUserServers.includes(serverId)
  );

  if (!sharedServer) {
    return c.json(
      { code: 'NOT_FOUND', message: 'User not found or no shared servers' },
      404
    );
  }

  const presence = await getPresence(targetUserId);

  if (!presence) {
    return c.json({
      status: 'offline' as PresenceStatus,
      customStatus: null,
      lastSeen: null,
    });
  }

  return c.json(presence);
});

// POST /api/v1/users/presence/batch - Get presence for multiple users
presenceRoutes.post('/users/presence/batch', async (c) => {
  const requestingUserId = c.get('userId');

  let userIds: string[];
  try {
    const body = await c.req.json();
    userIds = body.userIds;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      return c.json(
        { code: 'INVALID_REQUEST', message: 'userIds must be a non-empty array' },
        400
      );
    }
    if (userIds.length > 100) {
      return c.json(
        { code: 'INVALID_REQUEST', message: 'Maximum 100 users per batch' },
        400
      );
    }
  } catch {
    return c.json(
      { code: 'INVALID_REQUEST', message: 'Invalid request body' },
      400
    );
  }

  // Get presence for all requested users
  const presenceMap = await getUsersPresence(userIds);

  // Convert Map to object for JSON response
  const result: Record<string, unknown> = {};
  for (const userId of userIds) {
    const presence = presenceMap.get(userId);
    result[userId] = presence ?? {
      status: 'offline',
      customStatus: null,
      lastSeen: null,
    };
  }

  return c.json(result);
});

export { presenceRoutes };
