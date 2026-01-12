// Message API routes (F004a)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import {
  createMessageSchema,
  updateMessageSchema,
  getMessagesQuerySchema,
} from '@commune/utils';

import {
  createMessage,
  getMessages,
  getMessage,
  updateMessage,
  deleteMessage,
} from '../services/message-service';
import { authMiddleware } from '../middleware/auth-middleware';

const messageRoutes = new Hono();

// All message routes require authentication
messageRoutes.use('*', authMiddleware);

// ============ Channel-scoped routes ============

// GET /api/v1/channels/:channelId/messages - Get messages for a channel
messageRoutes.get(
  '/channels/:channelId/messages',
  zValidator('query', getMessagesQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const channelId = c.req.param('channelId');
    const { limit, before, after } = c.req.valid('query');

    const result = await getMessages(channelId, userId, { limit, before, after });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'CHANNEL_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  }
);

// POST /api/v1/channels/:channelId/messages - Create a message
messageRoutes.post(
  '/channels/:channelId/messages',
  zValidator('json', createMessageSchema),
  async (c) => {
    const userId = c.get('userId');
    const channelId = c.req.param('channelId');
    const { content, fileIds } = c.req.valid('json');

    const result = await createMessage(channelId, userId, content, fileIds);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'PERMISSION_DENIED'
          ? 403
          : code === 'CHANNEL_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value }, 201);
  }
);

// ============ Message routes ============

// GET /api/v1/messages/:messageId - Get a single message
messageRoutes.get('/messages/:messageId', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('messageId');

  const result = await getMessage(messageId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER'
        ? 403
        : code === 'MESSAGE_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ message: result.value });
});

// PATCH /api/v1/messages/:messageId - Update a message
messageRoutes.patch(
  '/messages/:messageId',
  zValidator('json', updateMessageSchema),
  async (c) => {
    const userId = c.get('userId');
    const messageId = c.req.param('messageId');
    const { content } = c.req.valid('json');

    const result = await updateMessage(messageId, userId, content);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'NOT_AUTHOR'
          ? 403
          : code === 'PERMISSION_DENIED'
          ? 403
          : code === 'MESSAGE_NOT_FOUND'
          ? 404
          : code === 'MESSAGE_DELETED'
          ? 400
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value });
  }
);

// DELETE /api/v1/messages/:messageId - Delete a message (soft delete)
messageRoutes.delete('/messages/:messageId', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('messageId');

  const result = await deleteMessage(messageId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER'
        ? 403
        : code === 'PERMISSION_DENIED'
        ? 403
        : code === 'NOT_AUTHOR'
        ? 403
        : code === 'MESSAGE_NOT_FOUND'
        ? 404
        : code === 'MESSAGE_DELETED'
        ? 400
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

export { messageRoutes };
