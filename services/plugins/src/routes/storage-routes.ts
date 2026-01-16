// Plugin storage routes for the Plugins Service (F021c)
// Internal routes - Gateway handles authentication

import { Hono } from 'hono';
import * as storageService from '../services/storage-service';

const storageRoutes = new Hono();

// GET /installed/:installedPluginId/storage - List storage keys
storageRoutes.get('/:installedPluginId/storage', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const userId = c.req.query('userId');
  const prefix = c.req.query('prefix');

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId query parameter is required' },
      },
      400
    );
  }

  const result = await storageService.listStorageKeys(
    installedPluginId,
    userId,
    prefix || undefined
  );

  if (!result.ok) {
    const status = getStatusCode(result.error.code);
    return c.json(result, status);
  }
  return c.json(result);
});

// GET /installed/:installedPluginId/storage/usage - Get storage usage
storageRoutes.get('/:installedPluginId/storage/usage', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');

  const result = await storageService.getStorageUsage(installedPluginId);

  if (!result.ok) {
    const status = getStatusCode(result.error.code);
    return c.json(result, status);
  }
  return c.json(result);
});

// GET /installed/:installedPluginId/storage/all - Get all storage entries
storageRoutes.get('/:installedPluginId/storage/all', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const userId = c.req.query('userId');

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId query parameter is required' },
      },
      400
    );
  }

  const result = await storageService.getAllStorageEntries(installedPluginId, userId);

  if (!result.ok) {
    const status = getStatusCode(result.error.code);
    return c.json(result, status);
  }
  return c.json(result);
});

// GET /installed/:installedPluginId/storage/:key - Get storage value
storageRoutes.get('/:installedPluginId/storage/:key', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const key = c.req.param('key');
  const userId = c.req.query('userId');

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId query parameter is required' },
      },
      400
    );
  }

  const result = await storageService.getStorageValue(installedPluginId, userId, key);

  if (!result.ok) {
    const status = getStatusCode(result.error.code);
    return c.json(result, status);
  }
  return c.json(result);
});

// PUT /installed/:installedPluginId/storage/:key - Set storage value
storageRoutes.put('/:installedPluginId/storage/:key', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const key = c.req.param('key');
  const body = await c.req.json();
  const { userId, value } = body;

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId is required' },
      },
      400
    );
  }

  if (value === undefined) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'value is required' },
      },
      400
    );
  }

  const result = await storageService.setStorageValue(
    installedPluginId,
    userId,
    key,
    value
  );

  if (!result.ok) {
    const status = getStatusCode(result.error.code);
    return c.json(result, status);
  }
  return c.json(result, 201);
});

// DELETE /installed/:installedPluginId/storage/:key - Delete storage value
storageRoutes.delete('/:installedPluginId/storage/:key', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const key = c.req.param('key');
  const body = await c.req.json();
  const { userId } = body;

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'userId is required' },
      },
      400
    );
  }

  const result = await storageService.deleteStorageValue(installedPluginId, userId, key);

  if (!result.ok) {
    const status = getStatusCode(result.error.code);
    return c.json(result, status);
  }
  return c.json(result);
});

/**
 * Map error codes to HTTP status codes
 */
function getStatusCode(code: string): 400 | 403 | 404 | 507 {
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
    default:
      return 400;
  }
}

export { storageRoutes };
