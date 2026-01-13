// DM API routes (F013)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import {
  createDMConversationSchema,
  findOrCreateDMSchema,
  createDMMessageSchema,
  updateDMMessageSchema,
  getDMMessagesQuerySchema,
  getDMConversationsQuerySchema,
  updateDMGroupNameSchema,
  addDMParticipantSchema,
} from '@commune/utils';

import * as dmClient from '../lib/dm-client';
import { authMiddleware } from '../middleware/auth-middleware';

const dmRoutes = new Hono();

// All DM routes require authentication
dmRoutes.use('*', authMiddleware);

// ============ Conversation Routes ============

// GET /api/v1/dm/conversations - List user's DM conversations
dmRoutes.get(
  '/conversations',
  zValidator('query', getDMConversationsQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const { limit, before } = c.req.valid('query');

    const result = await dmClient.getUserConversations(userId, { limit, before });

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, 400);
    }

    return c.json(result.value);
  }
);

// POST /api/v1/dm/conversations - Create new DM/group DM
dmRoutes.post(
  '/conversations',
  zValidator('json', createDMConversationSchema),
  async (c) => {
    const userId = c.get('userId');
    const { participantIds, name } = c.req.valid('json');

    const result = await dmClient.createConversation(userId, participantIds, name);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'USER_NOT_FOUND'
          ? 404
          : code === 'MAX_PARTICIPANTS'
          ? 400
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ conversation: result.value }, 201);
  }
);

// POST /api/v1/dm/conversations/find-or-create - Find or create 1:1 DM
dmRoutes.post(
  '/conversations/find-or-create',
  zValidator('json', findOrCreateDMSchema),
  async (c) => {
    const userId = c.get('userId');
    const { targetUserId } = c.req.valid('json');

    const result = await dmClient.findOrCreateDM(userId, targetUserId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'USER_NOT_FOUND'
          ? 404
          : code === 'INVALID_INPUT'
          ? 400
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ conversation: result.value });
  }
);

// GET /api/v1/dm/conversations/:conversationId - Get conversation details
dmRoutes.get('/conversations/:conversationId', async (c) => {
  const userId = c.get('userId');
  const conversationId = c.req.param('conversationId');

  const result = await dmClient.getConversation(conversationId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_PARTICIPANT'
        ? 403
        : code === 'CONVERSATION_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ conversation: result.value });
});

// PATCH /api/v1/dm/conversations/:conversationId - Update group name
dmRoutes.patch(
  '/conversations/:conversationId',
  zValidator('json', updateDMGroupNameSchema),
  async (c) => {
    const userId = c.get('userId');
    const conversationId = c.req.param('conversationId');
    const { name } = c.req.valid('json');

    const result = await dmClient.updateGroupName(conversationId, userId, name);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_PARTICIPANT'
          ? 403
          : code === 'CONVERSATION_NOT_FOUND'
          ? 404
          : code === 'NOT_GROUP_DM'
          ? 400
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ conversation: result.value });
  }
);

// ============ Message Routes ============

// GET /api/v1/dm/conversations/:conversationId/messages - Get messages
dmRoutes.get(
  '/conversations/:conversationId/messages',
  zValidator('query', getDMMessagesQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const conversationId = c.req.param('conversationId');
    const { limit, before, after } = c.req.valid('query');

    const result = await dmClient.getMessages(conversationId, userId, { limit, before, after });

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_PARTICIPANT'
          ? 403
          : code === 'CONVERSATION_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json(result.value);
  }
);

// POST /api/v1/dm/conversations/:conversationId/messages - Send message
dmRoutes.post(
  '/conversations/:conversationId/messages',
  zValidator('json', createDMMessageSchema),
  async (c) => {
    const userId = c.get('userId');
    const conversationId = c.req.param('conversationId');
    const { content, nonce, fileIds } = c.req.valid('json');

    const result = await dmClient.sendMessage(conversationId, userId, content, nonce, fileIds);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_PARTICIPANT'
          ? 403
          : code === 'USER_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value.message }, 201);
  }
);

// PATCH /api/v1/dm/messages/:messageId - Edit message
dmRoutes.patch(
  '/messages/:messageId',
  zValidator('json', updateDMMessageSchema),
  async (c) => {
    const userId = c.get('userId');
    const messageId = c.req.param('messageId');
    const { content } = c.req.valid('json');

    const result = await dmClient.editMessage(messageId, userId, content);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_PARTICIPANT'
          ? 403
          : code === 'MESSAGE_NOT_FOUND'
          ? 404
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ message: result.value.message });
  }
);

// DELETE /api/v1/dm/messages/:messageId - Delete message
dmRoutes.delete('/messages/:messageId', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('messageId');

  const result = await dmClient.deleteMessage(messageId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_PARTICIPANT'
        ? 403
        : code === 'MESSAGE_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

// ============ Reaction Routes ============

// PUT /api/v1/dm/messages/:messageId/reactions/:emoji - Add reaction
dmRoutes.put('/messages/:messageId/reactions/:emoji', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('messageId');
  const emoji = decodeURIComponent(c.req.param('emoji'));

  const result = await dmClient.addReaction(messageId, userId, emoji);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_PARTICIPANT'
        ? 403
        : code === 'MESSAGE_NOT_FOUND'
        ? 404
        : code === 'INVALID_EMOJI'
        ? 400
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true }, 201);
});

// DELETE /api/v1/dm/messages/:messageId/reactions/:emoji - Remove reaction
dmRoutes.delete('/messages/:messageId/reactions/:emoji', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('messageId');
  const emoji = decodeURIComponent(c.req.param('emoji'));

  const result = await dmClient.removeReaction(messageId, userId, emoji);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_PARTICIPANT'
        ? 403
        : code === 'MESSAGE_NOT_FOUND'
        ? 404
        : code === 'INVALID_EMOJI'
        ? 400
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

// GET /api/v1/dm/messages/:messageId/reactions - Get reactions
dmRoutes.get('/messages/:messageId/reactions', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('messageId');

  const result = await dmClient.getReactions(messageId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_PARTICIPANT'
        ? 403
        : code === 'MESSAGE_NOT_FOUND'
        ? 404
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ reactions: result.value });
});

// ============ Participant Routes ============

// POST /api/v1/dm/conversations/:conversationId/participants - Add participant
dmRoutes.post(
  '/conversations/:conversationId/participants',
  zValidator('json', addDMParticipantSchema),
  async (c) => {
    const userId = c.get('userId');
    const conversationId = c.req.param('conversationId');
    const { userId: userIdToAdd } = c.req.valid('json');

    const result = await dmClient.addParticipant(conversationId, userId, userIdToAdd);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === 'NOT_PARTICIPANT'
          ? 403
          : code === 'CONVERSATION_NOT_FOUND'
          ? 404
          : code === 'USER_NOT_FOUND'
          ? 404
          : code === 'NOT_GROUP_DM'
          ? 400
          : code === 'ALREADY_EXISTS'
          ? 400
          : code === 'MAX_PARTICIPANTS'
          ? 400
          : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ conversation: result.value });
  }
);

// DELETE /api/v1/dm/conversations/:conversationId/participants/:userId - Remove/leave
dmRoutes.delete('/conversations/:conversationId/participants/:userId', async (c) => {
  const userId = c.get('userId');
  const conversationId = c.req.param('conversationId');
  const userIdToRemove = c.req.param('userId');

  const result = await dmClient.removeParticipant(conversationId, userId, userIdToRemove);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_PARTICIPANT'
        ? 403
        : code === 'CONVERSATION_NOT_FOUND'
        ? 404
        : code === 'NOT_GROUP_DM'
        ? 400
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ left: result.value.left });
});

// DELETE /api/v1/dm/conversations/:conversationId/leave - Leave conversation (shorthand)
dmRoutes.delete('/conversations/:conversationId/leave', async (c) => {
  const userId = c.get('userId');
  const conversationId = c.req.param('conversationId');

  const result = await dmClient.removeParticipant(conversationId, userId, userId);

  if (!result.ok) {
    const { code, message } = result.error;
    const status =
      code === 'NOT_PARTICIPANT'
        ? 403
        : code === 'CONVERSATION_NOT_FOUND'
        ? 404
        : code === 'NOT_GROUP_DM'
        ? 400
        : 400;
    return c.json({ code, message }, status);
  }

  return c.json({ success: true });
});

export { dmRoutes };
