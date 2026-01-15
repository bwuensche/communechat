// Sandbox routes for the Plugins Service (F020d)
// Internal routes for sandbox control and execution

import { Hono } from 'hono';
import * as sandboxService from '../services/sandbox-service';

const sandboxRoutes = new Hono();

// POST /:installedPluginId/init - Initialize sandbox for a plugin
sandboxRoutes.post('/:installedPluginId/init', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');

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
  const { handlerName, args = [] } = body;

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

// POST /:installedPluginId/eval - Execute arbitrary code in the sandbox (debugging)
sandboxRoutes.post('/:installedPluginId/eval', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');
  const body = await c.req.json();
  const { code } = body;

  if (!code) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'code is required' },
      },
      400
    );
  }

  const result = await sandboxService.executePluginCode(installedPluginId, code);

  if (!result.ok) {
    const status =
      result.error.code === 'PLUGIN_NOT_INSTALLED' ? 404 :
      result.error.code === 'ISOLATE_NOT_FOUND' ? 404 :
      500;
    return c.json(result, status);
  }
  return c.json(result);
});

// POST /:installedPluginId/shutdown - Shutdown sandbox for a plugin
sandboxRoutes.post('/:installedPluginId/shutdown', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');

  await sandboxService.shutdownPluginSandbox(installedPluginId);

  return c.json({ ok: true, value: { installedPluginId } });
});

// POST /:installedPluginId/restart - Restart sandbox for a plugin
sandboxRoutes.post('/:installedPluginId/restart', async (c) => {
  const installedPluginId = c.req.param('installedPluginId');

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

// GET /all - List all active sandboxes
sandboxRoutes.get('/all', async (c) => {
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
