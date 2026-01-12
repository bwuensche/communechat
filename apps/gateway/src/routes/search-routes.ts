// Search API routes (F010)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { searchMessagesQuerySchema } from '@commune/utils';
import * as chatClient from '../lib/chat-client';
import { authMiddleware } from '../middleware/auth-middleware';

const searchRoutes = new Hono();

// All search routes require authentication
searchRoutes.use('*', authMiddleware);

// GET /api/v1/servers/:serverId/search - Search messages in a server
searchRoutes.get(
  '/servers/:serverId/search',
  zValidator('query', searchMessagesQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const query = c.req.valid('query');

    const result = await chatClient.searchMessages(userId, serverId, query);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'PERMISSION_DENIED'
          ? 403
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  }
);

export { searchRoutes };
