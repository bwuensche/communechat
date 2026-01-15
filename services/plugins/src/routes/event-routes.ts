// Event Routes for F020e - Internal debugging endpoints for event routing

import { Hono } from 'hono';
import { getEventRouter } from '../services/event-router';

export const eventRoutes = new Hono();

/**
 * GET /events/stats
 * Get current event routing statistics
 */
eventRoutes.get('/stats', (c) => {
  const router = getEventRouter();
  const stats = router.getStats();

  return c.json({
    ok: true,
    data: stats,
  });
});

/**
 * GET /events/handlers/:installedPluginId
 * Get handlers registered for a specific plugin
 */
eventRoutes.get('/handlers/:installedPluginId', (c) => {
  const { installedPluginId } = c.req.param();
  const router = getEventRouter();
  const handlers = router.getPluginHandlers(installedPluginId);

  if (!handlers) {
    return c.json(
      {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Plugin not registered for events' },
      },
      404
    );
  }

  // Convert Map to serializable object
  const handlersObj: Record<string, string[]> = {};
  for (const [eventType, handlerNames] of handlers) {
    handlersObj[eventType] = handlerNames;
  }

  return c.json({
    ok: true,
    data: {
      installedPluginId,
      handlers: handlersObj,
    },
  });
});

/**
 * POST /events/test/:installedPluginId
 * Trigger a test event for a plugin (for debugging)
 */
eventRoutes.post('/test/:installedPluginId', async (c) => {
  const { installedPluginId } = c.req.param();
  const body = await c.req.json<{ eventType: string; eventData: unknown }>();

  if (!body.eventType || !body.eventData) {
    return c.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'eventType and eventData are required' },
      },
      400
    );
  }

  const router = getEventRouter();
  const handlers = router.getPluginHandlers(installedPluginId);

  if (!handlers) {
    return c.json(
      {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Plugin not registered for events' },
      },
      404
    );
  }

  const eventHandlers = handlers.get(body.eventType as any);
  if (!eventHandlers || eventHandlers.length === 0) {
    return c.json(
      {
        ok: false,
        error: { code: 'NO_HANDLERS', message: `No handlers registered for ${body.eventType}` },
      },
      400
    );
  }

  // Execute handlers via isolate manager
  const { getIsolateManager } = await import('../lib/sandbox/isolate-manager');
  const manager = getIsolateManager();

  const results: Array<{ handler: string; ok: boolean; error?: string }> = [];

  for (const handlerName of eventHandlers) {
    const result = await manager.executeHandler(installedPluginId, handlerName, [body.eventData]);
    results.push({
      handler: handlerName,
      ok: result.ok,
      error: result.error?.message,
    });
  }

  return c.json({
    ok: true,
    data: {
      eventType: body.eventType,
      handlerCount: eventHandlers.length,
      results,
    },
  });
});
