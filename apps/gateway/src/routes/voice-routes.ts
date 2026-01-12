// Voice channel API routes (F006)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { updateVoiceStateSchema } from '@commune/utils';

import {
  joinVoiceChannel,
  leaveVoiceChannel,
  getVoiceChannelState,
  updateVoiceState,
} from '../services/voice-service';
import { authMiddleware } from '../middleware/auth-middleware';
import { db, users } from '@commune/db';
import { eq } from 'drizzle-orm';

const voiceRoutes = new Hono();

// All voice routes require authentication
voiceRoutes.use('*', authMiddleware);

// POST /api/v1/voice/:channelId/join - Join a voice channel
voiceRoutes.post('/voice/:channelId/join', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  // Get user info for username
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return c.json({ code: 'NOT_FOUND', message: 'User not found' }, 404);
  }

  const result = await joinVoiceChannel(channelId, userId, user.displayName || user.username);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER' || code === 'PERMISSION_DENIED'
        ? 403
        : code === 'CHANNEL_NOT_FOUND'
        ? 404
        : code === 'MEDIA_SERVICE_ERROR'
        ? 502
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

// POST /api/v1/voice/:channelId/leave - Leave a voice channel
voiceRoutes.post('/voice/:channelId/leave', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await leaveVoiceChannel(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    return c.json({ code, message }, 400);
  }

  return c.json({ success: true });
});

// GET /api/v1/voice/:channelId/state - Get voice channel state
voiceRoutes.get('/voice/:channelId/state', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await getVoiceChannelState(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_MEMBER' || code === 'PERMISSION_DENIED'
        ? 403
        : code === 'CHANNEL_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

// PATCH /api/v1/voice/:channelId/state - Update voice state (mute/deafen)
voiceRoutes.patch(
  '/voice/:channelId/state',
  zValidator('json', updateVoiceStateSchema),
  async (c) => {
    const userId = c.get('userId');
    const channelId = c.req.param('channelId');
    const state = c.req.valid('json');

    const result = await updateVoiceState(channelId, userId, state);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_IN_CHANNEL'
          ? 400
          : code === 'CHANNEL_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  }
);

export { voiceRoutes };
