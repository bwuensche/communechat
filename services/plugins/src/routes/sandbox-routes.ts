// Sandbox routes for the Plugins Service (F021d)
// Internal routes for sandbox control and execution
// SECURITY: All routes require ADMINISTRATOR permission for the plugin's server

import { Hono } from 'hono';
import { db, installedPlugins } from '@commune/db';
import { eq } from 'drizzle-orm';
import * as sandboxService from '../services/sandbox-service';
import { checkAdministratorPermission } from '../lib/permissions';

/**
 * Get serverId for an installed plugin
 */
async function getServerIdForPlugin(installedPluginId: string): Promise<string | null> {
  const result = await db.query.installedPlugins.findFirst({
    where: eq(installedPlugins.id, installedPluginId),
    columns: { serverId: true },
  });
  return result?.serverId ?? null;
}

/**
 * Authorization check for sandbox operations
 * Requires ADMINISTRATOR permission on the plugin's server
 */
async function checkSandboxAuth(
  installedPluginId: string,
  userId: string | undefined
): Promise<{ ok: true } | { ok: false; error: { code: string; message: string }; status: 401 | 403 | 404 }> {
  if (!userId) {
    return {
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'userId is required' },
      status: 401,
    };
  }

  const serverId = await getServerIdForPlugin(installedPluginId);
  if (!serverId) {
    return {
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Plugin installation not found' },
      status: 404,
    };
  }

  const permResult = await checkAdministratorPermission(userId, serverId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: permResult.error,
      status: permResult.error.code === 'NOT_MEMBER' ? 403 : 403,
    };
  }

  return { ok: true };
}

const sandboxRoutes = new Hono();

// POST /:installedPluginId/init - Initialize sandbox for a plugin
sandboxRoutes.post('/:installedPluginId/init', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const body = await c.req.json().catch(() => ({}));
  const { userId } = body as { userId?: string };

  // Authorization check
  const authResult = await checkSandboxAuth(installedPluginId, userId);
  if (!authResult.ok) {
    return c.json({ ok: false, error: authResult.error }, authResult.status);
  }

  const result = await sandboxService.initializePluginSandbox(installedPluginId);

  if (!result.ok) {
    const status =
      result.error.code === 'PLUGIN_NOT_INSTALLED' ? 404 :
      result.error.code === 'PLUGIN_DISABLED' ? 400 :
      result.error.code === 'LOAD_FAILED' ? 502 :
      result.error.code === 'VALIDATION_FAILED' ? 400 :
      500;
    return c.json(result, status);
  }
  return c.json(result);
});

// POST /:installedPluginId/execute - Execute a handler in the sandbox
sandboxRoutes.post('/:installedPluginId/execute', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const body = await c.req.json();
  const { userId, handlerName, args = [] } = body as { userId?: string; handlerName?: string; args?: unknown[] };

  // Authorization check
  const authResult = await checkSandboxAuth(installedPluginId, userId);
  if (!authResult.ok) {
    return c.json({ ok: false, error: authResult.error }, authResult.status);
  }

  if (!handlerName) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'handlerName is required' },
      },
      400
    );
  }

  const result = await sandboxService.executePluginHandler(installedPluginId, handlerName, args);

  if (!result.ok) {
    const status =
      result.error.code === 'PLUGIN_NOT_INSTALLED' ? 404 :
      result.error.code === 'ISOLATE_NOT_FOUND' ? 404 :
      result.error.code === 'LOAD_FAILED' ? 502 :
      500;
    return c.json(result, status);
  }
  return c.json(result);
});

// NOTE: /eval endpoint removed for security - arbitrary code execution is not allowed
// Use executePluginHandler with registered handlers instead

// POST /:installedPluginId/shutdown - Shutdown sandbox for a plugin
sandboxRoutes.post('/:installedPluginId/shutdown', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const body = await c.req.json().catch(() => ({}));
  const { userId } = body as { userId?: string };

  // Authorization check
  const authResult = await checkSandboxAuth(installedPluginId, userId);
  if (!authResult.ok) {
    return c.json({ ok: false, error: authResult.error }, authResult.status);
  }

  await sandboxService.shutdownPluginSandbox(installedPluginId);

  return c.json({ ok: true, value: { installedPluginId } });
});

// POST /:installedPluginId/restart - Restart sandbox for a plugin
sandboxRoutes.post('/:installedPluginId/restart', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const body = await c.req.json().catch(() => ({}));
  const { userId } = body as { userId?: string };

  // Authorization check
  const authResult = await checkSandboxAuth(installedPluginId, userId);
  if (!authResult.ok) {
    return c.json({ ok: false, error: authResult.error }, authResult.status);
  }

  const result = await sandboxService.restartPluginSandbox(installedPluginId);

  if (!result.ok) {
    const status =
      result.error.code === 'ISOLATE_NOT_FOUND' ? 404 :
      result.error.code === 'EXECUTION_FAILED' ? 500 :
      500;
    return c.json(result, status);
  }
  return c.json(result);
});

// GET /:installedPluginId/status - Get sandbox status for a plugin
sandboxRoutes.get('/:installedPluginId/status', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const userId = c.req.query('userId');

  // Authorization check
  const authResult = await checkSandboxAuth(installedPluginId, userId);
  if (!authResult.ok) {
    return c.json({ ok: false, error: authResult.error }, authResult.status);
  }

  const status = sandboxService.getPluginSandboxStatus(installedPluginId);

  if (!status) {
    return c.json(
      {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Sandbox not found for this plugin' },
      },
      404
    );
  }

  return c.json({ ok: true, value: status });
});

// GET /all - List all active sandboxes (development only)
sandboxRoutes.get('/all', async (c) => {
  // Only available in development mode - no auth for cross-server listing
  if (process.env.NODE_ENV !== 'development') {
    return c.json(
      {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'This endpoint is only available in development mode' },
      },
      403
    );
  }

  const sandboxes = sandboxService.getAllPluginSandboxes();

  return c.json({
    ok: true,
    value: {
      sandboxes,
      count: sandboxes.length,
    },
  });
});

export { sandboxRoutes };
