// Plugin API routes (F020b)
// Gateway routes that proxy to Plugin Service

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import {
  listPluginsQuerySchema,
  installPluginSchema,
  updateInstalledPluginSchema,
} from '@commune/utils';

import * as pluginClient from '../lib/plugin-client';
import { authMiddleware } from '../middleware/auth-middleware';

const pluginRoutes = new Hono();

// ============ Public routes (no auth required) ============

// GET /api/v1/plugins - List all plugins
pluginRoutes.get(
  '/plugins',
  zValidator('query', listPluginsQuerySchema),
  async (c) => {
    const query = c.req.valid('query');
    const result = await pluginClient.listPlugins(query);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, 400);
    }
    return c.json(result.value);
  }
);

// GET /api/v1/plugins/:pluginId - Get plugin details
pluginRoutes.get('/plugins/:pluginId', async (c) => {
  const pluginId = c.req.param('pluginId');
  const result = await pluginClient.getPlugin(pluginId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status = code === 'PLUGIN_NOT_FOUND' ? 404 : 400;
    return c.json({ code, message }, status);
  }
  return c.json({ plugin: result.value });
});

// ============ Protected routes (auth required) ============

// POST /api/v1/servers/:serverId/plugins/:pluginId/install - Install plugin
pluginRoutes.post(
  '/servers/:serverId/plugins/:pluginId/install',
  authMiddleware,
  zValidator('json', installPluginSchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');
    const { config } = c.req.valid('json');

    const result = await pluginClient.installPlugin(pluginId, serverId, userId, config);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER' ? 403
        : code === 'PERMISSION_DENIED' ? 403
        : code === 'PLUGIN_NOT_FOUND' ? 404
        : code === 'SERVER_NOT_FOUND' ? 404
        : code === 'PLUGIN_ALREADY_INSTALLED' ? 409
        : 400;
      return c.json({ code, message }, status);
    }
    return c.json({ installedPlugin: result.value }, 201);
  }
);

// DELETE /api/v1/servers/:serverId/plugins/:pluginId - Uninstall plugin
pluginRoutes.delete(
  '/servers/:serverId/plugins/:pluginId',
  authMiddleware,
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');

    const result = await pluginClient.uninstallPlugin(pluginId, serverId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER' ? 403
        : code === 'PERMISSION_DENIED' ? 403
        : code === 'PLUGIN_NOT_FOUND' ? 404
        : code === 'PLUGIN_NOT_INSTALLED' ? 404
        : code === 'SERVER_NOT_FOUND' ? 404
        : 400;
      return c.json({ code, message }, status);
    }
    return c.json({ success: true });
  }
);

// PATCH /api/v1/servers/:serverId/plugins/:pluginId - Update plugin config
pluginRoutes.patch(
  '/servers/:serverId/plugins/:pluginId',
  authMiddleware,
  zValidator('json', updateInstalledPluginSchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');
    const updates = c.req.valid('json');

    const result = await pluginClient.updateInstalledPlugin(
      pluginId, serverId, userId, updates
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER' ? 403
        : code === 'PERMISSION_DENIED' ? 403
        : code === 'PLUGIN_NOT_FOUND' ? 404
        : code === 'PLUGIN_NOT_INSTALLED' ? 404
        : code === 'SERVER_NOT_FOUND' ? 404
        : 400;
      return c.json({ code, message }, status);
    }
    return c.json({ installedPlugin: result.value });
  }
);

// GET /api/v1/servers/:serverId/plugins - List installed plugins for server
pluginRoutes.get(
  '/servers/:serverId/plugins',
  authMiddleware,
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');

    const result = await pluginClient.getServerPlugins(serverId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_MEMBER' ? 403
        : code === 'SERVER_NOT_FOUND' ? 404
        : 400;
      return c.json({ code, message }, status);
    }
    return c.json({ plugins: result.value });
  }
);

export { pluginRoutes };
