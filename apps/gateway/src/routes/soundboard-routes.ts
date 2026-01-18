// Soundboard API routes (F027)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from '@commune/utils';
import { SOUNDBOARD_LIMITS } from '@commune/types';

import {
  uploadSound,
  getSounds,
  getSound,
  deleteSound,
  updateSound,
  recordPlayback,
  addFavorite,
  removeFavorite,
  getFavorites,
} from '../services/soundboard-service';
import { authMiddleware } from '../middleware/auth-middleware';

const soundboardRoutes = new Hono();

// All soundboard endpoints require authentication
soundboardRoutes.use('/*', authMiddleware);

// Schema validators
const serverParamsSchema = z.object({
  serverId: z.string().uuid(),
});

const soundParamsSchema = z.object({
  soundId: z.string().uuid(),
});

const uploadBodySchema = z.object({
  name: z.string().min(1).max(SOUNDBOARD_LIMITS.MAX_NAME_LENGTH),
});

const updateBodySchema = z.object({
  name: z.string().min(1).max(SOUNDBOARD_LIMITS.MAX_NAME_LENGTH).optional(),
  volume: z.number().min(0).max(100).optional(),
});

/**
 * Map error codes to HTTP status codes
 */
function getErrorStatus(
  code: string
): 400 | 403 | 404 | 413 | 500 {
  switch (code) {
    case 'NOT_MEMBER':
    case 'PERMISSION_DENIED':
      return 403;
    case 'SERVER_NOT_FOUND':
    case 'SOUND_NOT_FOUND':
      return 404;
    case 'FILE_TOO_LARGE':
      return 413;
    case 'INVALID_TYPE':
    case 'INVALID_AUDIO':
    case 'DURATION_TOO_LONG':
    case 'NAME_EXISTS':
      return 400;
    default:
      return 500;
  }
}

// ============ Sound Management Routes ============

// POST /api/v1/servers/:serverId/sounds - Upload a new sound
soundboardRoutes.post(
  '/servers/:serverId/sounds',
  zValidator('param', serverParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { serverId } = c.req.valid('param');

    // Parse multipart form data
    const formData = await c.req.formData();
    const file = formData.get('file');
    const name = formData.get('name');

    if (!file || !(file instanceof File)) {
      return c.json(
        { code: 'INVALID_INPUT', message: 'No audio file provided' },
        400
      );
    }

    if (!name || typeof name !== 'string') {
      return c.json(
        { code: 'INVALID_INPUT', message: 'Sound name is required' },
        400
      );
    }

    // Validate name length
    if (name.length > SOUNDBOARD_LIMITS.MAX_NAME_LENGTH) {
      return c.json(
        { code: 'INVALID_INPUT', message: `Sound name must be at most ${SOUNDBOARD_LIMITS.MAX_NAME_LENGTH} characters` },
        400
      );
    }

    const result = await uploadSound(serverId, userId, file, name);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ sound: result.value }, 201);
  }
);

// GET /api/v1/servers/:serverId/sounds - List all sounds for a server
soundboardRoutes.get(
  '/servers/:serverId/sounds',
  zValidator('param', serverParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { serverId } = c.req.valid('param');

    const result = await getSounds(serverId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ sounds: result.value });
  }
);

// GET /api/v1/sounds/:soundId - Get a single sound
soundboardRoutes.get(
  '/sounds/:soundId',
  zValidator('param', soundParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { soundId } = c.req.valid('param');

    const result = await getSound(soundId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ sound: result.value });
  }
);

// PATCH /api/v1/sounds/:soundId - Update sound metadata
soundboardRoutes.patch(
  '/sounds/:soundId',
  zValidator('param', soundParamsSchema),
  zValidator('json', updateBodySchema),
  async (c) => {
    const userId = c.get('userId');
    const { soundId } = c.req.valid('param');
    const updates = c.req.valid('json');

    const result = await updateSound(soundId, userId, updates);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ sound: result.value });
  }
);

// DELETE /api/v1/sounds/:soundId - Delete a sound
soundboardRoutes.delete(
  '/sounds/:soundId',
  zValidator('param', soundParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { soundId } = c.req.valid('param');

    const result = await deleteSound(soundId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ success: true });
  }
);

// POST /api/v1/sounds/:soundId/play - Record a playback (increments play count)
soundboardRoutes.post(
  '/sounds/:soundId/play',
  zValidator('param', soundParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { soundId } = c.req.valid('param');

    const result = await recordPlayback(soundId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ success: true });
  }
);

// ============ Favorites Routes ============

// GET /api/v1/servers/:serverId/sounds/favorites - Get user's favorite sounds
soundboardRoutes.get(
  '/servers/:serverId/sounds/favorites',
  zValidator('param', serverParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { serverId } = c.req.valid('param');

    const result = await getFavorites(serverId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ favoriteIds: result.value });
  }
);

// POST /api/v1/sounds/:soundId/favorite - Add sound to favorites
soundboardRoutes.post(
  '/sounds/:soundId/favorite',
  zValidator('param', soundParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { soundId } = c.req.valid('param');

    const result = await addFavorite(soundId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ success: true });
  }
);

// DELETE /api/v1/sounds/:soundId/favorite - Remove sound from favorites
soundboardRoutes.delete(
  '/sounds/:soundId/favorite',
  zValidator('param', soundParamsSchema),
  async (c) => {
    const userId = c.get('userId');
    const { soundId } = c.req.valid('param');

    const result = await removeFavorite(soundId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, getErrorStatus(code));
    }

    return c.json({ success: true });
  }
);

export { soundboardRoutes };
