// Reaction service tests for Chat Service (F012)

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as reactionService from './reaction-service';
import { db } from '@commune/db';

// Mock the database
vi.mock('@commune/db', () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    delete: vi.fn(),
    query: {
      messageReactions: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  messages: {
    id: 'id',
    channelId: 'channelId',
    authorId: 'authorId',
    deletedAt: 'deletedAt',
  },
  messageReactions: {
    id: 'id',
    messageId: 'messageId',
    userId: 'userId',
    emoji: 'emoji',
    createdAt: 'createdAt',
  },
  channels: {
    id: 'id',
    serverId: 'serverId',
  },
  users: {
    id: 'id',
    username: 'username',
  },
}));

// Mock the permissions module
vi.mock('../lib/permissions', () => ({
  checkMembership: vi.fn(),
  checkAddReactionsPermission: vi.fn(),
  checkManageMessagesPermission: vi.fn(),
}));

import {
  checkMembership,
  checkAddReactionsPermission,
  checkManageMessagesPermission,
} from '../lib/permissions';

describe('Chat Service - Reaction Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('addReaction', () => {
    it('should return INVALID_EMOJI for empty emoji', async () => {
      const result = await reactionService.addReaction('msg1', 'user1', '');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_EMOJI');
      }
    });

    it('should return INVALID_EMOJI for emoji longer than 32 chars', async () => {
      const longEmoji = 'x'.repeat(33);
      const result = await reactionService.addReaction('msg1', 'user1', longEmoji);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('INVALID_EMOJI');
      }
    });

    it('should return MESSAGE_NOT_FOUND for invalid message', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await reactionService.addReaction('invalid-msg', 'user1', '👍');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_NOT_FOUND');
      }
    });

    it('should return MESSAGE_NOT_FOUND for deleted message', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: new Date(),
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });

      const result = await reactionService.addReaction('msg1', 'user1', '👍');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_NOT_FOUND');
      }
    });

    it('should return PERMISSION_DENIED without ADD_REACTIONS permission', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: null,
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (checkAddReactionsPermission as any).mockResolvedValue({
        ok: false,
        error: { code: 'PERMISSION_DENIED', message: 'Missing ADD_REACTIONS' },
      });

      const result = await reactionService.addReaction('msg1', 'user1', '👍');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('PERMISSION_DENIED');
      }
    });

    it('should add reaction successfully with permission', async () => {
      const mockReaction = {
        id: 'reaction1',
        messageId: 'msg1',
        userId: 'user1',
        emoji: '👍',
        createdAt: new Date(),
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: null,
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (checkAddReactionsPermission as any).mockResolvedValue({ ok: true, value: true });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: 'user1',
        username: 'testuser',
      });
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([mockReaction]),
          }),
        }),
      });

      const result = await reactionService.addReaction('msg1', 'user1', '👍');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.emoji).toBe('👍');
        expect(result.value.userId).toBe('user1');
        expect(result.value.serverId).toBe('server1');
      }
    });

    it('should be idempotent - return existing reaction if already exists', async () => {
      const existingReaction = {
        id: 'reaction1',
        messageId: 'msg1',
        userId: 'user1',
        emoji: '👍',
        createdAt: new Date(),
      };

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: null,
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (checkAddReactionsPermission as any).mockResolvedValue({ ok: true, value: true });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: 'user1',
        username: 'testuser',
      });
      // Simulate ON CONFLICT DO NOTHING - returns empty array
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      // Should fetch existing reaction
      (db.query.messageReactions.findFirst as any).mockResolvedValue(existingReaction);

      const result = await reactionService.addReaction('msg1', 'user1', '👍');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe('reaction1');
        expect(result.value.emoji).toBe('👍');
      }
    });
  });

  describe('removeReaction', () => {
    it('should return MESSAGE_NOT_FOUND for invalid message', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await reactionService.removeReaction('invalid-msg', 'user1', '👍');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_NOT_FOUND');
      }
    });

    it('should allow user to remove their own reaction', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: null,
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: 'reaction1',
              messageId: 'msg1',
              userId: 'user1',
              emoji: '👍',
            },
          ]),
        }),
      });

      const result = await reactionService.removeReaction('msg1', 'user1', '👍');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.emoji).toBe('👍');
        expect(result.value.userId).toBe('user1');
      }
    });

    it('should return PERMISSION_DENIED when removing others reaction without permission', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: null,
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: false,
        error: { code: 'PERMISSION_DENIED', message: 'Missing MANAGE_MESSAGES' },
      });

      const result = await reactionService.removeReaction('msg1', 'user1', '👍', 'other-user');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('PERMISSION_DENIED');
      }
    });

    it('should allow removing others reaction with MANAGE_MESSAGES permission', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: null,
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (checkManageMessagesPermission as any).mockResolvedValue({ ok: true, value: true });
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: 'reaction1',
              messageId: 'msg1',
              userId: 'other-user',
              emoji: '👍',
            },
          ]),
        }),
      });

      const result = await reactionService.removeReaction('msg1', 'user1', '👍', 'other-user');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.userId).toBe('other-user');
      }
    });

    it('should return REACTION_NOT_FOUND when reaction does not exist', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    deletedAt: null,
                  },
                  channel: {
                    id: 'channel1',
                    serverId: 'server1',
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      });

      const result = await reactionService.removeReaction('msg1', 'user1', '👍');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('REACTION_NOT_FOUND');
      }
    });
  });

  describe('getMessageReactions', () => {
    it('should return MESSAGE_NOT_FOUND for invalid message', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const result = await reactionService.getMessageReactions('invalid-msg', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_NOT_FOUND');
      }
    });

    it('should return NOT_MEMBER for non-members', async () => {
      // First call for message lookup
      (db.select as any)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    message: {
                      id: 'msg1',
                      channelId: 'channel1',
                      deletedAt: null,
                    },
                    channel: {
                      id: 'channel1',
                      serverId: 'server1',
                    },
                  },
                ]),
              }),
            }),
          }),
        });
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: 'NOT_MEMBER', message: 'Not a member' },
      });

      const result = await reactionService.getMessageReactions('msg1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_MEMBER');
      }
    });

    it('should return aggregated reactions with hasReacted flag', async () => {
      const mockReactions = [
        { messageId: 'msg1', emoji: '👍', userId: 'user1' },
        { messageId: 'msg1', emoji: '👍', userId: 'user2' },
        { messageId: 'msg1', emoji: '❤️', userId: 'user2' },
      ];

      // First call for message lookup
      (db.select as any)
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    message: {
                      id: 'msg1',
                      channelId: 'channel1',
                      deletedAt: null,
                    },
                    channel: {
                      id: 'channel1',
                      serverId: 'server1',
                    },
                  },
                ]),
              }),
            }),
          }),
        })
        // Second call for reactions
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(mockReactions),
          }),
        });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });

      const result = await reactionService.getMessageReactions('msg1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);

        const thumbsUp = result.value.find((r) => r.emoji === '👍');
        expect(thumbsUp).toBeDefined();
        expect(thumbsUp?.count).toBe(2);
        expect(thumbsUp?.hasReacted).toBe(true); // user1 reacted

        const heart = result.value.find((r) => r.emoji === '❤️');
        expect(heart).toBeDefined();
        expect(heart?.count).toBe(1);
        expect(heart?.hasReacted).toBe(false); // user1 did not react
      }
    });
  });

  describe('getReactionsForMessages', () => {
    it('should return empty map for empty message IDs', async () => {
      const result = await reactionService.getReactionsForMessages([], 'user1');

      expect(result.size).toBe(0);
    });

    it('should batch load reactions for multiple messages', async () => {
      const mockReactions = [
        { messageId: 'msg1', emoji: '👍', userId: 'user1' },
        { messageId: 'msg1', emoji: '👍', userId: 'user2' },
        { messageId: 'msg2', emoji: '❤️', userId: 'user1' },
      ];

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(mockReactions),
        }),
      });

      const result = await reactionService.getReactionsForMessages(['msg1', 'msg2'], 'user1');

      expect(result.size).toBe(2);

      const msg1Reactions = result.get('msg1');
      expect(msg1Reactions).toHaveLength(1);
      expect(msg1Reactions?.[0]?.emoji).toBe('👍');
      expect(msg1Reactions?.[0]?.count).toBe(2);
      expect(msg1Reactions?.[0]?.hasReacted).toBe(true);

      const msg2Reactions = result.get('msg2');
      expect(msg2Reactions).toHaveLength(1);
      expect(msg2Reactions?.[0]?.emoji).toBe('❤️');
      expect(msg2Reactions?.[0]?.count).toBe(1);
      expect(msg2Reactions?.[0]?.hasReacted).toBe(true);
    });
  });
});
