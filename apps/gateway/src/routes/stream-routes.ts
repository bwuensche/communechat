// Live Stream API routes (F014)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { startStreamSchema, streamChatSchema, getStreamChatQuerySchema } from '@commune/utils';

import {
  startStream,
  endStream,
  getStream,
  joinStream,
  leaveStream,
  getStreamViewers,
  sendStreamChat,
  getStreamChat,
} from '../services/stream-service';
import { authMiddleware } from '../middleware/auth-middleware';
import { db, users } from '@commune/db';
import { eq } from 'drizzle-orm';
import { checkRateLimitGeneric, RATE_LIMITS } from '../lib/redis';

const streamRoutes = new Hono();

// All stream routes require authentication
streamRoutes.use('*', authMiddleware);

// POST /api/v1/voice/:channelId/stream/start - Start a live stream
streamRoutes.post(
  '/voice/:channelId/stream/start',
  zValidator('json', startStreamSchema),
  async (c) => {
    const userId = c.get('userId');
    const channelId = c.req.param('channelId');
    const { title, quality } = c.req.valid('json');

    // Check rate limit
    const rateLimit = await checkRateLimitGeneric(userId, 'streamStart', RATE_LIMITS.streamStart);
    if (!rateLimit.allowed) {
      c.header('X-RateLimit-Limit', String(RATE_LIMITS.streamStart.maxAttempts));
      c.header('X-RateLimit-Remaining', String(rateLimit.remaining));
      c.header('Retry-After', String(rateLimit.resetIn));
      return c.json(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many stream start attempts. Try again in ${rateLimit.resetIn} seconds.`,
          resetIn: rateLimit.resetIn,
        },
        429
      );
    }

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json({ code: 'NOT_FOUND', message: 'User not found' }, 404);
    }

    const result = await startStream(
      channelId,
      userId,
      user.displayName || user.username,
      title,
      quality
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'PERMISSION_DENIED' || code === 'NOT_MEMBER'
          ? 403
          : code === 'CHANNEL_NOT_FOUND'
          ? 404
          : code === 'ALREADY_STREAMING' || code === 'STREAM_EXISTS'
          ? 409
          : code === 'NOT_IN_CHANNEL'
          ? 400
          : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ stream: result.value });
  }
);

// POST /api/v1/voice/:channelId/stream/end - End a live stream
streamRoutes.post('/voice/:channelId/stream/end', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await endStream(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NO_STREAM'
        ? 404
        : code === 'NOT_STREAMER'
        ? 403
        : 500;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

// GET /api/v1/voice/:channelId/stream - Get current stream info
streamRoutes.get('/voice/:channelId/stream', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await getStream(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'PERMISSION_DENIED' || code === 'NOT_MEMBER'
        ? 403
        : code === 'CHANNEL_NOT_FOUND'
        ? 404
        : 500;
    return c.json({ code, message }, status);
  }

  return c.json({ stream: result.value });
});

// GET /api/v1/voice/:channelId/stream/viewers - Get stream viewers
streamRoutes.get('/voice/:channelId/stream/viewers', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await getStreamViewers(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'PERMISSION_DENIED' || code === 'NOT_MEMBER'
        ? 403
        : code === 'CHANNEL_NOT_FOUND'
        ? 404
        : code === 'NO_STREAM'
        ? 404
        : 500;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

// POST /api/v1/voice/:channelId/stream/join - Join stream as viewer
streamRoutes.post('/voice/:channelId/stream/join', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  // Check rate limit
  const rateLimit = await checkRateLimitGeneric(userId, 'streamJoin', RATE_LIMITS.streamJoin);
  if (!rateLimit.allowed) {
    c.header('X-RateLimit-Limit', String(RATE_LIMITS.streamJoin.maxAttempts));
    c.header('X-RateLimit-Remaining', String(rateLimit.remaining));
    c.header('Retry-After', String(rateLimit.resetIn));
    return c.json(
      {
        code: 'RATE_LIMIT_EXCEEDED',
        message: `Too many stream join attempts. Try again in ${rateLimit.resetIn} seconds.`,
        resetIn: rateLimit.resetIn,
      },
      429
    );
  }

  // Get user info
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return c.json({ code: 'NOT_FOUND', message: 'User not found' }, 404);
  }

  const result = await joinStream(
    channelId,
    userId,
    user.displayName || user.username,
    user.avatarUrl
  );

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'PERMISSION_DENIED' || code === 'NOT_MEMBER'
        ? 403
        : code === 'CHANNEL_NOT_FOUND' || code === 'NO_STREAM'
        ? 404
        : code === 'ALREADY_VIEWING' || code === 'VIEWER_LIMIT'
        ? 409
        : code === 'NOT_IN_CHANNEL'
        ? 400
        : 500;
    return c.json({ code, message }, status);
  }

  return c.json(result.value);
});

// POST /api/v1/voice/:channelId/stream/leave - Leave stream as viewer
streamRoutes.post('/voice/:channelId/stream/leave', async (c) => {
  const userId = c.get('userId');
  const channelId = c.req.param('channelId');

  const result = await leaveStream(channelId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NO_STREAM'
        ? 404
        : code === 'NOT_VIEWING'
        ? 400
        : 500;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

// POST /api/v1/voice/:channelId/stream/chat - Send stream chat message
streamRoutes.post(
  '/voice/:channelId/stream/chat',
  zValidator('json', streamChatSchema),
  async (c) => {
    const userId = c.get('userId');
    const channelId = c.req.param('channelId');
    const { content } = c.req.valid('json');

    // Check rate limit
    const rateLimit = await checkRateLimitGeneric(userId, 'streamChat', RATE_LIMITS.streamChat);
    if (!rateLimit.allowed) {
      c.header('X-RateLimit-Limit', String(RATE_LIMITS.streamChat.maxAttempts));
      c.header('X-RateLimit-Remaining', String(rateLimit.remaining));
      c.header('Retry-After', String(rateLimit.resetIn));
      return c.json(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Slow down! You are sending messages too fast.',
          resetIn: rateLimit.resetIn,
        },
        429
      );
    }

    // Get user info
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return c.json({ code: 'NOT_FOUND', message: 'User not found' }, 404);
    }

    const result = await sendStreamChat(
      channelId,
      userId,
      user.displayName || user.username,
      user.avatarUrl,
      content
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NO_STREAM'
          ? 404
          : code === 'NOT_VIEWING'
          ? 403
          : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value });
  }
);

// GET /api/v1/voice/:channelId/stream/chat - Get stream chat history
streamRoutes.get(
  '/voice/:channelId/stream/chat',
  zValidator('query', getStreamChatQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const channelId = c.req.param('channelId');
    const { limit } = c.req.valid('query');

    const result = await getStreamChat(channelId, userId, limit);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'PERMISSION_DENIED' || code === 'NOT_MEMBER'
          ? 403
          : code === 'CHANNEL_NOT_FOUND' || code === 'NO_STREAM'
          ? 404
          : 500;
      return c.json({ code, message }, status);
    }

    return c.json({ messages: result.value });
  }
);

export { streamRoutes };
