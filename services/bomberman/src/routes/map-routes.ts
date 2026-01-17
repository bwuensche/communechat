// Map Routes - Public API for browsing game maps

import { Hono } from 'hono';
import { mapLoader } from '../maps/map-loader';

export const mapRoutes = new Hono();

/**
 * GET /maps
 * List available maps for a server
 */
mapRoutes.get('/', async (c) => {
  const serverId = c.req.query('serverId');

  try {
    const maps = await mapLoader.getAvailableMaps(serverId);
    return c.json({ ok: true, maps });
  } catch (error) {
    console.error('Error listing maps:', error);
    return c.json({ ok: false, error: 'Failed to list maps' }, 500);
  }
});

/**
 * GET /maps/:id
 * Get a specific map's details
 */
mapRoutes.get('/:id', async (c) => {
  const mapId = c.req.param('id');

  try {
    const map = await mapLoader.getMap(mapId);

    if (!map) {
      return c.json({ ok: false, error: 'Map not found' }, 404);
    }

    return c.json({ ok: true, map });
  } catch (error) {
    console.error('Error getting map:', error);
    return c.json({ ok: false, error: 'Failed to get map' }, 500);
  }
});
