// Pin API routes (F016)
// Exposes pinned messages endpoint to the frontend

import { Hono } from 'hono';
import * as chatClient from '../lib/chat-client';
import { authMiddleware } from '../middleware/auth-middleware';

const pinRoutes = new Hono();

// All pin routes require authentication
pinRoutes.use('*', authMiddleware);

// GET /api/v1/pins/channel/:channelId - Get all pinned messages for a channel
pinRoutes.get('/pins/channel/:channelId', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await chatClient.getPinnedMessages(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER'
        ? 403
        : code === 'INVALID_INPUT'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ ok: true, value: result.value });
});

export { pinRoutes };
