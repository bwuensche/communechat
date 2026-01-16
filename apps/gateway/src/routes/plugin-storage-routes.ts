// Plugin Storage API routes (F021c)
// Gateway routes that proxy storage requests to Plugin Service

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';

import * as pluginClient from '../lib/plugin-client';
import * as storageClient from '../lib/plugin-storage-client';
import { authMiddleware } from '../middleware/auth-middleware';

const pluginStorageRoutes = new Hono();

// Validation schemas
const storageListQuerySchema = z.object({
  prefix: z.string().max(255).optional(),
});

const storageValueSchema = z.object({
  value: z.unknown(),
});

/**
 * Helper to resolve (serverId, pluginId) -> installedPluginId
 */
async function resolveInstalledPluginId(
  serverId: string,
  pluginId: string,
  userId: string
): Promise<
  | { ok: true; installedPluginId: string }
  | { ok: false; status: 400 | 403 | 404; error: { code: string; message: string } }
> {
  const result = await pluginClient.getInstalledPlugin(serverId, pluginId, userId);
  if (!result.ok) {
    const status =
      result.error.code === 'NOT_MEMBER' ? 403
      : result.error.code === 'SERVER_NOT_FOUND' ? 404
      : result.error.code === 'PLUGIN_NOT_INSTALLED' ? 404
      : 400;
    return { ok: false, status, error: result.error };
  }
  return { ok: true, installedPluginId: result.value.id };
}

// ============ Storage Routes (auth required) ============

// GET /api/v1/servers/:serverId/plugins/:pluginId/storage - List storage keys
pluginStorageRoutes.get(
  '/servers/:serverId/plugins/:pluginId/storage',
  authMiddleware,
  zValidator('query', storageListQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');
    const { prefix } = c.req.valid('query');

    // Resolve to installedPluginId
    const resolved = await resolveInstalledPluginId(serverId, pluginId, userId);
    if (!resolved.ok) {
      return c.json(resolved.error, resolved.status);
    }

    const result = await storageClient.listStorageKeys(
      resolved.installedPluginId,
      userId,
      prefix
    );

    if (!result.ok) {
      const status = getStatusCode(result.error.code);
      return c.json({ code: result.error.code, message: result.error.message }, status);
    }
    return c.json({ keys: result.value });
  }
);

// GET /api/v1/servers/:serverId/plugins/:pluginId/storage/all - Get all storage entries
pluginStorageRoutes.get(
  '/servers/:serverId/plugins/:pluginId/storage/all',
  authMiddleware,
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');

    // Resolve to installedPluginId
    const resolved = await resolveInstalledPluginId(serverId, pluginId, userId);
    if (!resolved.ok) {
      return c.json(resolved.error, resolved.status);
    }

    const result = await storageClient.getAllStorageEntries(
      resolved.installedPluginId,
      userId
    );

    if (!result.ok) {
      const status = getStatusCode(result.error.code);
      return c.json({ code: result.error.code, message: result.error.message }, status);
    }
    return c.json({ entries: result.value });
  }
);

// GET /api/v1/servers/:serverId/plugins/:pluginId/storage/usage - Get storage usage
pluginStorageRoutes.get(
  '/servers/:serverId/plugins/:pluginId/storage/usage',
  authMiddleware,
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');

    // Resolve to installedPluginId
    const resolved = await resolveInstalledPluginId(serverId, pluginId, userId);
    if (!resolved.ok) {
      return c.json(resolved.error, resolved.status);
    }

    const result = await storageClient.getStorageUsage(resolved.installedPluginId);

    if (!result.ok) {
      const status = getStatusCode(result.error.code);
      return c.json({ code: result.error.code, message: result.error.message }, status);
    }
    return c.json({ usage: result.value });
  }
);

// GET /api/v1/servers/:serverId/plugins/:pluginId/storage/:key - Get storage value
pluginStorageRoutes.get(
  '/servers/:serverId/plugins/:pluginId/storage/:key',
  authMiddleware,
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');
    const key = c.req.param('key');

    // Resolve to installedPluginId
    const resolved = await resolveInstalledPluginId(serverId, pluginId, userId);
    if (!resolved.ok) {
      return c.json(resolved.error, resolved.status);
    }

    const result = await storageClient.getStorageValue(
      resolved.installedPluginId,
      userId,
      key
    );

    if (!result.ok) {
      const status = getStatusCode(result.error.code);
      return c.json({ code: result.error.code, message: result.error.message }, status);
    }
    return c.json({ entry: result.value });
  }
);

// PUT /api/v1/servers/:serverId/plugins/:pluginId/storage/:key - Set storage value
pluginStorageRoutes.put(
  '/servers/:serverId/plugins/:pluginId/storage/:key',
  authMiddleware,
  zValidator('json', storageValueSchema),
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');
    const key = c.req.param('key');
    const { value } = c.req.valid('json');

    // Resolve to installedPluginId
    const resolved = await resolveInstalledPluginId(serverId, pluginId, userId);
    if (!resolved.ok) {
      return c.json(resolved.error, resolved.status);
    }

    const result = await storageClient.setStorageValue(
      resolved.installedPluginId,
      userId,
      key,
      value
    );

    if (!result.ok) {
      const status = getStatusCode(result.error.code);
      return c.json({ code: result.error.code, message: result.error.message }, status);
    }
    return c.json({ entry: result.value }, 201);
  }
);

// DELETE /api/v1/servers/:serverId/plugins/:pluginId/storage/:key - Delete storage value
pluginStorageRoutes.delete(
  '/servers/:serverId/plugins/:pluginId/storage/:key',
  authMiddleware,
  async (c) => {
    const userId = c.get('userId');
    const serverId = c.req.param('serverId');
    const pluginId = c.req.param('pluginId');
    const key = c.req.param('key');

    // Resolve to installedPluginId
    const resolved = await resolveInstalledPluginId(serverId, pluginId, userId);
    if (!resolved.ok) {
      return c.json(resolved.error, resolved.status);
    }

    const result = await storageClient.deleteStorageValue(
      resolved.installedPluginId,
      userId,
      key
    );

    if (!result.ok) {
      const status = getStatusCode(result.error.code);
      return c.json({ code: result.error.code, message: result.error.message }, status);
    }
    return c.json({ success: true, key: result.value.key });
  }
);

/**
 * Map error codes to HTTP status codes
 */
function getStatusCode(code: string): 400 | 403 | 404 | 503 | 507 {
  switch (code) {
    case 'NOT_MEMBER':
    case 'PERMISSION_DENIED':
      return 403;
    case 'PLUGIN_NOT_INSTALLED':
    case 'KEY_NOT_FOUND':
      return 404;
    case 'QUOTA_EXCEEDED':
      return 507; // Insufficient Storage
    case 'INVALID_VALUE':
    case 'INVALID_INPUT':
      return 400;
    case 'SERVICE_UNAVAILABLE':
      return 503;
    default:
      return 400;
  }
}

export { pluginStorageRoutes };
