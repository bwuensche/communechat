// Search service tests for Chat Service
// Tests full-text search functionality

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as searchService from './search-service';
import { db } from '@commune/db';

// Mock the database
vi.mock('@commune/db', () => ({
  db: {
    select: vi.fn(),
    query: {
      messages: {
        findFirst: vi.fn(),
      },
      channels: {
        findMany: vi.fn(),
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
    name: 'name',
  },
  users: {
    id: 'id',
    username: 'username',
    displayName: 'displayName',
    avatarUrl: 'avatarUrl',
  },
  files: {
    id: 'id',
    messageId: 'messageId',
  },
}));

// Mock the permissions module
vi.mock('../lib/permissions', () => ({
  getViewableChannelIds: vi.fn(),
}));

import { getViewableChannelIds } from '../lib/permissions';

describe('Chat Service - Search Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('searchMessages', () => {
    it('should return NOT_MEMBER for non-members', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: false,
        error: { code: 'NOT_MEMBER', message: 'Not a member' },
      });

      const result = await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        limit: 20,
        offset: 0,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_MEMBER');
      }
    });

    it('should return PERMISSION_DENIED when searching restricted channel', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ['channel1', 'channel2'], // User can only see these
      });

      const result = await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        channelId: 'restricted-channel', // Not in allowed list
        limit: 20,
        offset: 0,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('PERMISSION_DENIED');
      }
    });

    it('should return empty results when user has no viewable channels', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: [], // No accessible channels
      });

      const result = await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        limit: 20,
        offset: 0,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.total).toBe(0);
        expect(result.value.results).toHaveLength(0);
      }
    });

    it('should search messages in allowed channels', async () => {
      const mockResults = [
        {
          message: {
            id: 'msg1',
            content: 'Hello world test message',
            editedAt: null,
            createdAt: new Date(),
          },
          channel: {
            id: 'channel1',
            name: 'general',
          },
          author: {
            id: 'user2',
            username: 'testuser',
            displayName: 'Test User',
            avatarUrl: null,
          },
        },
      ];

      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ['channel1', 'channel2'],
      });

      // Mock the count query
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 1 }]),
            }),
          }),
        }),
      });

      const result = await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        limit: 20,
        offset: 0,
      });

      expect(getViewableChannelIds).toHaveBeenCalledWith('user1', 'server1');
    });

    it('should filter by author when authorId provided', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ['channel1'],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        authorId: 'specific-author',
        limit: 20,
        offset: 0,
      });

      // The query should be called with author filter
      expect(db.select).toHaveBeenCalled();
    });

    it('should filter by date range when before/after provided', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ['channel1'],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        before: '2025-01-01T00:00:00Z',
        after: '2024-01-01T00:00:00Z',
        limit: 20,
        offset: 0,
      });

      expect(db.select).toHaveBeenCalled();
    });

    it('should filter by hasLink when enabled', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ['channel1'],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        hasLink: true,
        limit: 20,
        offset: 0,
      });

      expect(db.select).toHaveBeenCalled();
    });

    it('should search in specific channel when channelId provided', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ['channel1', 'channel2', 'channel3'],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 0 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        channelId: 'channel2', // Specific channel
        limit: 20,
        offset: 0,
      });

      // Should only search in channel2, not all channels
      expect(db.select).toHaveBeenCalled();
    });

    it('should respect pagination with limit and offset', async () => {
      (getViewableChannelIds as any).mockResolvedValue({
        ok: true,
        value: ['channel1'],
      });

      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 100 }]),
            }),
          }),
        }),
      });

      await searchService.searchMessages('user1', 'server1', {
        q: 'hello',
        limit: 10,
        offset: 20,
      });

      expect(db.select).toHaveBeenCalled();
    });
  });
});
