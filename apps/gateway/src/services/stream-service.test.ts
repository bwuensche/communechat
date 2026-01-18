// Stream service tests (F014)

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as streamService from './stream-service';
import { db } from '@commune/db';
import { Permissions } from '@commune/types';
import * as permissions from '../lib/permissions';
import * as voiceService from './voice-service';

// Mock the database
vi.mock('@commune/db', () => ({
  db: {
    query: {
      channels: {
        findFirst: vi.fn(),
      },
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  channels: {
    id: 'id',
    serverId: 'serverId',
    type: 'type',
  },
}));

// Mock pubsub
vi.mock('../lib/pubsub', () => ({
  publishStreamEvent: vi.fn().mockResolvedValue(undefined),
}));

// Mock permissions
vi.mock('../lib/permissions', () => ({
  getChannelPermissions: vi.fn(),
  hasPermission: vi.fn(),
}));

// Mock voice service
vi.mock('./voice-service', () => ({
  getUserCurrentChannel: vi.fn(),
}));

// Mock fetch for media service calls
global.fetch = vi.fn() as any;

describe('Stream Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('startStream', () => {
    it('should return error when user is not in the channel', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('other-channel');

      const result = await streamService.startStream(
        'channel1',
        'user1',
        'TestUser',
        'My Stream'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_IN_CHANNEL');
      }
    });

    it('should return error when channel not found', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await streamService.startStream(
        'channel1',
        'user1',
        'TestUser',
        'My Stream'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return error when channel is not a voice channel', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'text',
      });

      const result = await streamService.startStream(
        'channel1',
        'user1',
        'TestUser',
        'My Stream'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_VOICE_CHANNEL');
      }
    });

    it('should return error when user lacks SPEAK permission', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });
      vi.mocked(permissions.hasPermission).mockReturnValue(false);

      const result = await streamService.startStream(
        'channel1',
        'user1',
        'TestUser',
        'My Stream'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('PERMISSION_DENIED');
      }
    });

    it('should return error when another user is already streaming', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.SPEAK,
      });
      vi.mocked(permissions.hasPermission).mockReturnValue(true);

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 409,
        json: () => Promise.resolve({ code: 'ALREADY_STREAMING', message: 'Another user is already streaming' }),
      });

      const result = await streamService.startStream(
        'channel1',
        'user1',
        'TestUser',
        'My Stream'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('ALREADY_STREAMING');
      }
    });

    it('should start stream successfully', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.SPEAK,
      });
      vi.mocked(permissions.hasPermission).mockReturnValue(true);

      const mockStream = {
        channelId: 'channel1',
        streamerId: 'user1',
        streamerUsername: 'TestUser',
        title: 'My Stream',
        quality: '1080p30',
        startedAt: new Date().toISOString(),
        viewerCount: 0,
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ stream: mockStream }),
      });

      const result = await streamService.startStream(
        'channel1',
        'user1',
        'TestUser',
        'My Stream',
        '1080p30'
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.channelId).toBe('channel1');
        expect(result.value.streamerId).toBe('user1');
      }
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/rooms/channel1/stream/start'),
        expect.objectContaining({
          method: 'POST',
        })
      );
    });
  });

  describe('endStream', () => {
    it('should return error when user is not in the channel', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('other-channel');

      const result = await streamService.endStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_IN_CHANNEL');
      }
    });

    it('should return error when channel not found', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await streamService.endStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return error when no active stream', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
        json: () => Promise.resolve({ code: 'NO_STREAM', message: 'No active stream in this channel' }),
      });

      const result = await streamService.endStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NO_STREAM');
      }
    });

    it('should end stream successfully', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      const result = await streamService.endStream('channel1', 'user1');

      expect(result.ok).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/rooms/channel1/stream/end'),
        expect.objectContaining({
          method: 'POST',
        })
      );
    });

    it('should NOT publish event when media service call fails (race condition fix)', async () => {
      const { publishStreamEvent } = await import('../lib/pubsub');

      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      // Simulate media service network failure
      (global.fetch as any).mockRejectedValue(new Error('Network error'));

      const result = await streamService.endStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MEDIA_SERVICE_ERROR');
      }
      // Verify event was NOT published (this is the key regression test)
      expect(publishStreamEvent).not.toHaveBeenCalled();
    });

    it('should return error and NOT publish event when media service returns error', async () => {
      const { publishStreamEvent } = await import('../lib/pubsub');

      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      // Simulate media service 500 error
      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ code: 'INTERNAL_ERROR', message: 'Internal server error' }),
      });

      const result = await streamService.endStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('MEDIA_SERVICE_ERROR');
      }
      // Verify event was NOT published
      expect(publishStreamEvent).not.toHaveBeenCalled();
    });
  });

  describe('getStream', () => {
    it('should return error when channel not found', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await streamService.getStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return null when no active stream', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
      });

      const result = await streamService.getStream('channel1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBeNull();
      }
    });

    it('should return stream info when active', async () => {
      const mockStream = {
        channelId: 'channel1',
        streamerId: 'streamer1',
        streamerUsername: 'Streamer',
        title: 'Test Stream',
        quality: '1080p30',
        startedAt: new Date().toISOString(),
        viewerCount: 5,
      };

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ stream: mockStream }),
      });

      const result = await streamService.getStream('channel1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value?.channelId).toBe('channel1');
        expect(result.value?.viewerCount).toBe(5);
      }
    });
  });

  describe('joinStream', () => {
    it('should return error when user is not in the voice channel', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('other-channel');

      const result = await streamService.joinStream(
        'channel1',
        'user1',
        'TestUser',
        null
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_IN_CHANNEL');
      }
    });

    it('should return error when no active stream', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
        json: () => Promise.resolve({ code: 'NO_STREAM', message: 'No active stream in this channel' }),
      });

      const result = await streamService.joinStream(
        'channel1',
        'user1',
        'TestUser',
        null
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NO_STREAM');
      }
    });

    it('should return error when stream is full', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 409,
        json: () => Promise.resolve({ code: 'STREAM_FULL', message: 'Stream is full' }),
      });

      const result = await streamService.joinStream(
        'channel1',
        'user1',
        'TestUser',
        null
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('STREAM_FULL');
      }
    });

    it('should join stream successfully', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      const mockResponse = {
        stream: {
          channelId: 'channel1',
          streamerId: 'streamer1',
          streamerUsername: 'Streamer',
          title: 'Test Stream',
          quality: '1080p30',
          startedAt: new Date().toISOString(),
          viewerCount: 1,
        },
        viewers: [
          {
            userId: 'user1',
            username: 'TestUser',
            avatarUrl: null,
            joinedAt: new Date().toISOString(),
          },
        ],
        chat: [],
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      });

      const result = await streamService.joinStream(
        'channel1',
        'user1',
        'TestUser',
        null
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.stream.channelId).toBe('channel1');
        expect(result.value.viewers).toHaveLength(1);
      }
    });
  });

  describe('leaveStream', () => {
    it('should return error when channel not found', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await streamService.leaveStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return error when user is not a viewer', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
        json: () => Promise.resolve({ code: 'NOT_VIEWER', message: 'User is not a viewer' }),
      });

      const result = await streamService.leaveStream('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_VIEWER');
      }
    });

    it('should leave stream successfully', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      (global.fetch as any)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ success: true }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ count: 5 }),
        });

      const result = await streamService.leaveStream('channel1', 'user1');

      expect(result.ok).toBe(true);
    });
  });

  describe('sendStreamChat', () => {
    it('should return error when user is not in the voice channel', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('other-channel');

      const result = await streamService.sendStreamChat(
        'channel1',
        'user1',
        'TestUser',
        null,
        'Hello'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NOT_IN_CHANNEL');
      }
    });

    it('should return error when no active stream', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
        json: () => Promise.resolve({ code: 'NO_STREAM', message: 'No active stream in this channel' }),
      });

      const result = await streamService.sendStreamChat(
        'channel1',
        'user1',
        'TestUser',
        null,
        'Hello'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('NO_STREAM');
      }
    });

    it('should send chat message successfully', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      const mockMessage = {
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'user1',
        authorUsername: 'TestUser',
        authorAvatarUrl: null,
        content: 'Hello',
        createdAt: new Date().toISOString(),
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ message: mockMessage }),
      });

      const result = await streamService.sendStreamChat(
        'channel1',
        'user1',
        'TestUser',
        null,
        'Hello'
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.content).toBe('Hello');
      }
    });

    it('should sanitize HTML entities in chat content to prevent XSS', async () => {
      vi.mocked(voiceService.getUserCurrentChannel).mockResolvedValue('channel1');
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });

      const mockMessage = {
        id: 'msg1',
        channelId: 'channel1',
        authorId: 'user1',
        authorUsername: 'TestUser',
        content: '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;',
        createdAt: Date.now(),
      };

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ message: mockMessage }),
      });

      const result = await streamService.sendStreamChat(
        'channel1',
        'user1',
        'TestUser',
        null,
        '<script>alert("xss")</script>'
      );

      // Verify the fetch was called with sanitized content
      expect(global.fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: expect.stringContaining('&lt;script&gt;'),
        })
      );
      expect(result.ok).toBe(true);
    });
  });

  describe('getStreamViewers', () => {
    it('should return error when channel not found', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await streamService.getStreamViewers('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return empty viewers when no stream', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
      });

      const result = await streamService.getStreamViewers('channel1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.viewers).toEqual([]);
        expect(result.value.count).toBe(0);
      }
    });

    it('should return viewers list', async () => {
      const mockViewers = [
        {
          userId: 'viewer1',
          username: 'Viewer1',
          avatarUrl: null,
          joinedAt: new Date().toISOString(),
        },
        {
          userId: 'viewer2',
          username: 'Viewer2',
          avatarUrl: 'https://example.com/avatar.png',
          joinedAt: new Date().toISOString(),
        },
      ];

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ viewers: mockViewers, count: 2 }),
      });

      const result = await streamService.getStreamViewers('channel1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.viewers).toHaveLength(2);
        expect(result.value.count).toBe(2);
      }
    });
  });

  describe('getStreamChat', () => {
    it('should return error when channel not found', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const result = await streamService.getStreamChat('channel1', 'user1');

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CHANNEL_NOT_FOUND');
      }
    });

    it('should return empty messages when no stream', async () => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });

      (global.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
      });

      const result = await streamService.getStreamChat('channel1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it('should return chat messages', async () => {
      const mockMessages = [
        {
          id: 'msg1',
          channelId: 'channel1',
          authorId: 'user1',
          authorUsername: 'User1',
          authorAvatarUrl: null,
          content: 'Hello',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'msg2',
          channelId: 'channel1',
          authorId: 'user2',
          authorUsername: 'User2',
          authorAvatarUrl: null,
          content: 'Hi there',
          createdAt: new Date().toISOString(),
        },
      ];

      (db.query.channels.findFirst as any).mockResolvedValue({
        id: 'channel1',
        serverId: 'server1',
        type: 'voice',
      });
      vi.mocked(permissions.getChannelPermissions).mockResolvedValue({
        ok: true,
        value: Permissions.VIEW_CHANNELS,
      });

      (global.fetch as any).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ messages: mockMessages }),
      });

      const result = await streamService.getStreamChat('channel1', 'user1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
        expect(result.value[0]?.content).toBe('Hello');
      }
    });
  });
});
