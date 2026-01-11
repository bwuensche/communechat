// Invite API routes

import { Hono } from 'hono';
import { joinServerViaInvite } from '../services/server-service';
import { authMiddleware } from '../middleware/auth-middleware';

const inviteRoutes = new Hono();

// POST /api/v1/invites/:code/join - Join server via invite
inviteRoutes.post('/:code/join', authMiddleware, async (c) => {
  const userId = c.get('userId');
  const code = c.req.param('code');

  const result = await joinServerViaInvite(code, userId);

  if (!result.ok) {
    const { code: errorCode, message } = result.error;
    const status =
      errorCode === 'INVITE_NOT_FOUND'
        ? 404
        : errorCode === 'ALREADY_MEMBER'
        ? 409
        : 400;
    return c.json({ code: errorCode, message }, status);
  }

  return c.json(result.value);
});

export { inviteRoutes };
