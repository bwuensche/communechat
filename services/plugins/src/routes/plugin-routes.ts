// Plugin routes for the Plugins Service (F021b)
// These are internal routes - Gateway handles authentication
//
// SECURITY NOTE: These routes trust the userId passed by the Gateway.
// This is secure ONLY if:
// 1. The plugins service is not directly accessible from outside the internal network
// 2. The Gateway properly authenticates requests and passes the verified userId
// 3. Service-to-service communication is secured (e.g., via network policies or mTLS)

import { Hono } from 'hono';
import type { PluginCategory } from '@commune/types';
import * as pluginService from '../services/plugin-service';

/**
 * Validate that a userId is a valid UUID format
 * This provides defense-in-depth against malformed or malicious userIds
 */
function isValidUserId(userId: unknown): userId is string {
  if (typeof userId !== 'string') return false;
  // UUID v4 format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(userId);
}

const pluginRoutes = new Hono();

// GET / - List all plugins (public)
pluginRoutes.get('/', async (c) => {
  const category = c.req.query('category') as PluginCategory | undefined;
  const search = c.req.query('search');
  const limit = c.req.query('limit') ? parseInt(c.req.query('limit')!, 10) : undefined;
  const offset = c.req.query('offset') ? parseInt(c.req.query('offset')!, 10) : undefined;

  const result = await pluginService.listPlugins({ category, search, limit, offset });

  if (!result.ok) {
    return c.json(result, 400);
  }
  return c.json(result);
});

// GET /:pluginId - Get plugin details (public)
pluginRoutes.get('/:pluginId', async (c) => {
  const pluginId = c.req.param('pluginId');
  const result = await pluginService.getPlugin(pluginId);

  if (!result.ok) {
    const status = result.error.code === 'PLUGIN_NOT_FOUND' ? 404 : 400;
    return c.json(result, status);
  }
  return c.json(result);
});

// POST /:pluginId/install - Install plugin to server
pluginRoutes.post('/:pluginId/install', async (c) => {
  const pluginId = c.req.param('pluginId');
  const body = await c.req.json();
  const { serverId, userId, config } = body;

  if (!serverId) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'serverId is required' },
      },
      400
    );
  }

  if (!isValidUserId(userId)) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId must be a valid UUID' },
      },
      400
    );
  }

  const result = await pluginService.installPlugin(pluginId, serverId, userId, config);

  if (!result.ok) {
    const status =
      result.error.code === 'PLUGIN_NOT_FOUND' ? 404 :
      result.error.code === 'SERVER_NOT_FOUND' ? 404 :
      result.error.code === 'PLUGIN_ALREADY_INSTALLED' ? 409 :
      result.error.code === 'NOT_MEMBER' ? 403 :
      result.error.code === 'PERMISSION_DENIED' ? 403 :
      400;
    return c.json(result, status);
  }
  return c.json(result, 201);
});

// DELETE /:pluginId/servers/:serverId - Uninstall plugin from server
pluginRoutes.delete('/:pluginId/servers/:serverId', async (c) => {
  const pluginId = c.req.param('pluginId');
  const serverId = c.req.param('serverId');
  const body = await c.req.json();
  const { userId } = body;

  if (!isValidUserId(userId)) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId must be a valid UUID' },
      },
      400
    );
  }

  const result = await pluginService.uninstallPlugin(pluginId, serverId, userId);

  if (!result.ok) {
    const status =
      result.error.code === 'PLUGIN_NOT_INSTALLED' ? 404 :
      result.error.code === 'SERVER_NOT_FOUND' ? 404 :
      result.error.code === 'NOT_MEMBER' ? 403 :
      result.error.code === 'PERMISSION_DENIED' ? 403 :
      400;
    return c.json(result, status);
  }
  return c.json(result);
});

// PATCH /:pluginId/servers/:serverId - Update installed plugin config
pluginRoutes.patch('/:pluginId/servers/:serverId', async (c) => {
  const pluginId = c.req.param('pluginId');
  const serverId = c.req.param('serverId');
  const body = await c.req.json();
  const { userId, enabled, config } = body;

  if (!isValidUserId(userId)) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId must be a valid UUID' },
      },
      400
    );
  }

  const result = await pluginService.updateInstalledPlugin(
    pluginId,
    serverId,
    userId,
    { enabled, config }
  );

  if (!result.ok) {
    const status =
      result.error.code === 'PLUGIN_NOT_FOUND' ? 404 :
      result.error.code === 'PLUGIN_NOT_INSTALLED' ? 404 :
      result.error.code === 'SERVER_NOT_FOUND' ? 404 :
      result.error.code === 'NOT_MEMBER' ? 403 :
      result.error.code === 'PERMISSION_DENIED' ? 403 :
      400;
    return c.json(result, status);
  }
  return c.json(result);
});

// GET /servers/:serverId - List installed plugins for a server
pluginRoutes.get('/servers/:serverId', async (c) => {
  const serverId = c.req.param('serverId');
  const userId = c.req.query('userId');

  if (!isValidUserId(userId)) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId query parameter must be a valid UUID' },
      },
      400
    );
  }

  const result = await pluginService.getServerPlugins(serverId, userId);

  if (!result.ok) {
    const status =
      result.error.code === 'SERVER_NOT_FOUND' ? 404 :
      result.error.code === 'NOT_MEMBER' ? 403 :
      400;
    return c.json(result, status);
  }
  return c.json(result);
});

// GET /servers/:serverId/plugins/:pluginId - Get a specific installed plugin
pluginRoutes.get('/servers/:serverId/plugins/:pluginId', async (c) => {
  const serverId = c.req.param('serverId');
  const pluginId = c.req.param('pluginId');
  const userId = c.req.query('userId');

  if (!isValidUserId(userId)) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId query parameter must be a valid UUID' },
      },
      400
    );
  }

  const result = await pluginService.getInstalledPlugin(serverId, pluginId, userId);

  if (!result.ok) {
    const status =
      result.error.code === 'SERVER_NOT_FOUND' ? 404 :
      result.error.code === 'PLUGIN_NOT_INSTALLED' ? 404 :
      result.error.code === 'NOT_MEMBER' ? 403 :
      400;
    return c.json(result, status);
  }
  return c.json(result);
});

export { pluginRoutes };
