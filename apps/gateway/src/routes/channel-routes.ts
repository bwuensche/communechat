// Channel and category API routes

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import {
  createCategorySchema,
  updateCategorySchema,
  createChannelSchema,
  updateChannelSchema,
  reorderChannelsSchema,
} from '@commune/utils';

import {
  createCategory,
  updateCategory,
  deleteCategory,
  createChannel,
  updateChannel,
  deleteChannel,
  reorderChannels,
  getServerChannels,
  getChannel,
} from '../services/channel-service';
import { authMiddleware } from '../middleware/auth-middleware';

const channelRoutes = new Hono();

// All channel routes require authentication
channelRoutes.use('*', authMiddleware);

// ============ Server-scoped routes ============

// GET /api/v1/servers/:serverId/channels - List all channels for a server
channelRoutes.get('/servers/:serverId/channels', async (c) => {
  const userId = c.get('userId');
  const serverId = c.req.param('serverId');

  const result = await getServerChannels(serverId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === 'NOT_MEMBER' ? 403 : 400;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

// POST /api/v1/servers/:serverId/categories - Create category
channelRoutes.post(
  '/servers/:serverId/categories',
  zValidator('json', createCategorySchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const { name, position } = c.req.valid('json');

    const result = await createCategory(serverId, userId, name, position);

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

    return c.json({ category: result.value }, 201);
  }
);

// POST /api/v1/servers/:serverId/channels - Create channel
channelRoutes.post(
  '/servers/:serverId/channels',
  zValidator('json', createChannelSchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const data = c.req.valid('json');

    const result = await createChannel(serverId, userId, data);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'PERMISSION_DENIED'
          ? 403
          : code === 'CATEGORY_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ channel: result.value }, 201);
  }
);

// PATCH /api/v1/servers/:serverId/channels/positions - Bulk reorder channels
channelRoutes.patch(
  '/servers/:serverId/channels/positions',
  zValidator('json', reorderChannelsSchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const { channels } = c.req.valid('json');

    const result = await reorderChannels(serverId, userId, channels);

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

    return c.json({ success: true });
  }
);

// ============ Category routes ============

// PATCH /api/v1/categories/:categoryId - Update category
channelRoutes.patch(
  '/categories/:categoryId',
  zValidator('json', updateCategorySchema),
  async (c) => {
    const userId = c.get('userId');
    const categoryId = c.req.param('categoryId');
    const updates = c.req.valid('json');

    const result = await updateCategory(categoryId, userId, updates);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'PERMISSION_DENIED'
          ? 403
          : code === 'CATEGORY_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ category: result.value });
  }
);

// DELETE /api/v1/categories/:categoryId - Delete category
channelRoutes.delete('/categories/:categoryId', async (c) => {
  const userId = c.get('userId');
  const categoryId = c.req.param('categoryId');

  const result = await deleteCategory(categoryId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER'
        ? 403
        : code === 'PERMISSION_DENIED'
        ? 403
        : code === 'CATEGORY_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

// ============ Channel routes ============

// GET /api/v1/channels/:channelId - Get single channel
channelRoutes.get('/channels/:channelId', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await getChannel(channelId, userId);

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

  return c.json({ channel: result.value });
});

// PATCH /api/v1/channels/:channelId - Update channel
channelRoutes.patch(
  '/channels/:channelId',
  zValidator('json', updateChannelSchema),
  async (c) => {
    const userId = c.get('userId');
    const channelId = c.req.param('channelId');
    const updates = c.req.valid('json');

    const result = await updateChannel(channelId, userId, updates);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER'
          ? 403
          : code === 'PERMISSION_DENIED'
          ? 403
          : code === 'CHANNEL_NOT_FOUND'
          ? 404
          : code === 'CATEGORY_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ channel: result.value });
  }
);

// DELETE /api/v1/channels/:channelId - Delete channel
channelRoutes.delete('/channels/:channelId', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await deleteChannel(channelId, userId);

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

  return c.json({ success: true });
});

export { channelRoutes };
