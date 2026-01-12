// Message service tests for Chat Service
// Tests the extracted message handling logic

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as messageService from './message-service';
import { db } from '@commune/db';

// Mock the database
vi.mock('@commune/db', () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      channels: {
        findFirst: vi.fn(),
      },
      messages: {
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
    content: 'content',
    editedAt: 'editedAt',
    deletedAt: 'deletedAt',
    createdAt: 'createdAt',
  },
  channels: {
    id: 'id',
    serverId: 'serverId',
  },
  users: {
    id: 'id',
    username: 'username',
    displayName: 'displayName',
    avatarUrl: 'avatarUrl',
  },
}));

// Mock the permissions module
vi.mock('../lib/permissions', () => ({
  checkMembership: vi.fn(),
  checkSendMessagesPermission: vi.fn(),
  checkManageMessagesPermission: vi.fn(),
}));

// Mock the file client
vi.mock('../lib/file-client', () => ({
  linkFilesToMessage: vi.fn(),
  getAttachmentsForMessages: vi.fn(),
}));

import {
  checkMembership,
  checkSendMessagesPermission,
  checkManageMessagesPermission,
} from '../lib/permissions';
import {
  linkFilesToMessage,
  getAttachmentsForMessages,
} from '../lib/file-client';

describe('Chat Service - Message Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default mock for file service - returns empty
    (getAttachmentsForMessages as any).mockResolvedValue(new Map());
  });

  describe('createMessage', () => {
    it('should return CHANNEL_NOT_FOUND for invalid channel', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await messageService.createMessage(
        'invalid-channel',
        'user1',
        'Hello'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return PERMISSION_DENIED without SEND_MESSAGES permission', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkSendMessagesPermission as any).mockResolvedValue({
        ok: false,
        error: { code: 'PERMISSION_DENIED', message: 'Missing SEND_MESSAGES' },
      });

      const result = await messageService.createMessage(
        'channel1',
        'user1',
        'Hello'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('PERMISSION_DENIED');
      }
    });

    it('should create message successfully with permission', async () => {
      const mockMessage = {
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'user1',
        content: 'Hello world',
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      };

      const mockAuthor = {
        id: 'user1',
        username: 'testuser',
        displayName: 'Test User',
        avatarUrl: null,
      };

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkSendMessagesPermission as any).mockResolvedValue({ ok: true, value: true });
      (db.query.users.findFirst as any).mockResolvedValue(mockAuthor);
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockMessage]),
        }),
      });

      const result = await messageService.createMessage(
        'channel1',
        'user1',
        'Hello world'
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.content).toBe('Hello world');
        expect(result.value.author.username).toBe('testuser');
      }
    });

    it('should link files when fileIds provided', async () => {
      const mockMessage = {
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'user1',
        content: 'Hello with attachment',
        editedAt: null,
        deletedAt: null,
        createdAt: new Date(),
      };

      const mockAuthor = {
        id: 'user1',
        username: 'testuser',
        displayName: 'Test User',
        avatarUrl: null,
      };

      const mockAttachment = {
        id: 'file1',
        filename: 'test.png',
        size: 1024,
        url: 'https://example.com/test.png',
        contentType: 'image/png',
      };

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkSendMessagesPermission as any).mockResolvedValue({ ok: true, value: true });
      (db.query.users.findFirst as any).mockResolvedValue(mockAuthor);
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockMessage]),
        }),
      });
      (linkFilesToMessage as any).mockResolvedValue({
        ok: true,
        value: [mockAttachment],
      });

      const result = await messageService.createMessage(
        'channel1',
        'user1',
        'Hello with attachment',
        ['file1']
      );

      expect(linkFilesToMessage).toHaveBeenCalledWith(['file1'], 'msg1');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.attachments).toHaveLength(1);
        expect(result.value.attachments?.[0]?.filename).toBe('test.png');
      }
    });
  });

  describe('getMessages', () => {
    it('should return CHANNEL_NOT_FOUND for invalid channel', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await messageService.getMessages('invalid-channel', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return NOT_MEMBER for non-members', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: 'NOT_MEMBER', message: 'Not a member' },
      });

      const result = await messageService.getMessages('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_MEMBER');
      }
    });

    it('should return messages with pagination info', async () => {
      const mockMessages = [
        {
          message: {
            id: 'msg1',
            channelId: 'channel1',
            authorId: 'user1',
            content: 'Message 1',
            editedAt: null,
            deletedAt: null,
            createdAt: new Date(),
          },
          author: {
            id: 'user1',
            username: 'user1',
            displayName: 'User 1',
            avatarUrl: null,
          },
        },
      ];

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue(mockMessages),
              }),
            }),
          }),
        }),
      });

      const result = await messageService.getMessages('channel1', 'user1', { limit: 50 });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.messages).toHaveLength(1);
        expect(result.value.hasMore).toBe(false);
      }
    });
  });

  describe('updateMessage', () => {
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

      const result = await messageService.updateMessage('invalid-msg', 'user1', 'New content');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_NOT_FOUND');
      }
    });

    it('should return NOT_AUTHOR when editing others messages', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    authorId: 'other-user',
                    content: 'Original',
                    editedAt: null,
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  author: {
                    id: 'other-user',
                    username: 'other',
                    displayName: 'Other User',
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });

      const result = await messageService.updateMessage('msg1', 'user1', 'New content');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_AUTHOR');
      }
    });

    it('should return MESSAGE_DELETED when editing deleted message', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    authorId: 'user1',
                    content: 'Original',
                    editedAt: null,
                    deletedAt: new Date(),
                    createdAt: new Date(),
                  },
                  author: {
                    id: 'user1',
                    username: 'user1',
                    displayName: 'User 1',
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });

      const result = await messageService.updateMessage('msg1', 'user1', 'New content');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_DELETED');
      }
    });

    it('should update message successfully as author', async () => {
      const updatedMessage = {
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'user1',
        content: 'Updated content',
        editedAt: new Date(),
        deletedAt: null,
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
                    authorId: 'user1',
                    content: 'Original',
                    editedAt: null,
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  author: {
                    id: 'user1',
                    username: 'user1',
                    displayName: 'User 1',
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });

      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([updatedMessage]),
          }),
        }),
      });

      const result = await messageService.updateMessage('msg1', 'user1', 'Updated content');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.content).toBe('Updated content');
        expect(result.value.editedAt).not.toBeNull();
      }
    });
  });

  describe('deleteMessage', () => {
    it('should return MESSAGE_NOT_FOUND for invalid message', async () => {
      (db.query.messages.findFirst as any).mockResolvedValue(null);

      const result = await messageService.deleteMessage('invalid-msg', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_NOT_FOUND');
      }
    });

    it('should return MESSAGE_DELETED for already deleted message', async () => {
      (db.query.messages.findFirst as any).mockResolvedValue({
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'user1',
        content: 'Content',
        deletedAt: new Date(),
        createdAt: new Date(),
      });

      const result = await messageService.deleteMessage('msg1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_DELETED');
      }
    });

    it('should allow author to delete their own message', async () => {
      (db.query.messages.findFirst as any).mockResolvedValue({
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'user1',
        content: 'Content',
        deletedAt: null,
        createdAt: new Date(),
      });
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const result = await messageService.deleteMessage('msg1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.channelId).toBe('channel1');
        expect(result.value.serverId).toBe('server1');
      }
    });

    it('should allow users with MANAGE_MESSAGES to delete others messages', async () => {
      (db.query.messages.findFirst as any).mockResolvedValue({
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'other-user',
        content: 'Content',
        deletedAt: null,
        createdAt: new Date(),
      });
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkManageMessagesPermission as any).mockResolvedValue({ ok: true, value: true });
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      const result = await messageService.deleteMessage('msg1', 'user1');

      expect(result.ok).toBe(true);
      expect(checkManageMessagesPermission).toHaveBeenCalledWith('user1', 'server1');
    });

    it('should deny deletion without permission or authorship', async () => {
      (db.query.messages.findFirst as any).mockResolvedValue({
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'other-user',
        content: 'Content',
        deletedAt: null,
        createdAt: new Date(),
      });
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: false,
        error: { code: 'PERMISSION_DENIED', message: 'Missing permission' },
      });

      const result = await messageService.deleteMessage('msg1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('PERMISSION_DENIED');
      }
    });
  });

  describe('getMessage', () => {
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

      const result = await messageService.getMessage('invalid-msg', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MESSAGE_NOT_FOUND');
      }
    });

    it('should return NOT_MEMBER for non-members', async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    authorId: 'user1',
                    content: 'Content',
                    editedAt: null,
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  author: {
                    id: 'user1',
                    username: 'user1',
                    displayName: 'User 1',
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: { code: 'NOT_MEMBER', message: 'Not a member' },
      });

      const result = await messageService.getMessage('msg1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_MEMBER');
      }
    });

    it('should return message with attachments for members', async () => {
      const mockAttachments = new Map([
        [
          'msg1',
          [
            {
              id: 'file1',
              filename: 'test.png',
              size: 1024,
              url: 'https://example.com/test.png',
              contentType: 'image/png',
            },
          ],
        ],
      ]);

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  message: {
                    id: 'msg1',
                    channelId: 'channel1',
                    authorId: 'user1',
                    content: 'Content',
                    editedAt: null,
                    deletedAt: null,
                    createdAt: new Date(),
                  },
                  author: {
                    id: 'user1',
                    username: 'user1',
                    displayName: 'User 1',
                    avatarUrl: null,
                  },
                },
              ]),
            }),
          }),
        }),
      });
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
      });
      (checkMembership as any).mockResolvedValue({ ok: true, value: true });
      (getAttachmentsForMessages as any).mockResolvedValue(mockAttachments);

      const result = await messageService.getMessage('msg1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.content).toBe('Content');
        expect(result.value.attachments).toHaveLength(1);
        expect(result.value.attachments?.[0]?.filename).toBe('test.png');
      }
    });
  });
});
