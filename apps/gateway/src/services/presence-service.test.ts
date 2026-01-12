// Presence service tests (F008)

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as presenceService from './presence-service';
import { db } from '@commune/db';
import { getRedis } from '@commune/utils/redis';

// Mock the database
vi.mock('@commune/db', () => ({
  db: {
    query: {
      users: {
        findFirst: vi.fn(),
      },
      members: {
        findMany: vi.fn(),
      },
    },
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    }),
  },
  users: {
    id: 'id',
    customStatus: 'customStatus',
  },
  members: {
    userId: 'userId',
    serverId: 'serverId',
  },
}));

// Mock Redis
vi.mock('@commune/utils/redis', () => ({
  getRedis: vi.fn(),
}));

describe('Presence Service', () => {
  const mockRedis = {
    hgetall: vi.fn(),
    hget: vi.fn(),
    hset: vi.fn(),
    hdel: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    expire: vi.fn(),
    exists: vi.fn(),
    keys: vi.fn(),
    pipeline: vi.fn(),
  };

  const mockPipeline = {
    hgetall: vi.fn().mockReturnThis(),
    exec: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (getRedis as any).mockReturnValue(mockRedis);
    mockRedis.pipeline.mockReturnValue(mockPipeline);
  });

  describe('setOnline', () => {
    it('should create presence entry with online status', async () => {
      (db.query.users.findFirst as any).mockResolvedValue(null);

      await presenceService.setOnline('user1');

      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        expect.objectContaining({
          status: 'online',
        })
      );
      expect(mockRedis.expire).toHaveBeenCalledWith('presence:user1', 300);
    });

    it('should include existing custom status from database', async () => {
      (db.query.users.findFirst as any).mockResolvedValue({
        customStatus: 'In a meeting',
      });

      await presenceService.setOnline('user1');

      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        expect.objectContaining({
          status: 'online',
          customStatus: 'In a meeting',
        })
      );
    });

    it('should set activity timestamp for idle detection', async () => {
      (db.query.users.findFirst as any).mockResolvedValue(null);

      await presenceService.setOnline('user1');

      expect(mockRedis.set).toHaveBeenCalledWith(
        'activity:user1',
        expect.any(String),
        'EX',
        300
      );
    });
  });

  describe('setOffline', () => {
    it('should update status to offline', async () => {
      await presenceService.setOffline('user1');

      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        expect.objectContaining({
          status: 'offline',
        })
      );
    });

    it('should preserve lastSeen timestamp', async () => {
      await presenceService.setOffline('user1');

      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        expect.objectContaining({
          lastSeen: expect.any(String),
        })
      );
    });

    it('should remove activity key', async () => {
      await presenceService.setOffline('user1');

      expect(mockRedis.del).toHaveBeenCalledWith('activity:user1');
    });

    it('should set short TTL on presence for last seen display', async () => {
      await presenceService.setOffline('user1');

      expect(mockRedis.expire).toHaveBeenCalledWith('presence:user1', 60);
    });
  });

  describe('updateStatus', () => {
    it('should update status successfully', async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: 'dnd',
        lastSeen: Date.now().toString(),
      });

      const result = await presenceService.updateStatus('user1', 'dnd');

      expect(result.ok).toBe(true);
      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        expect.objectContaining({
          status: 'dnd',
        })
      );
    });

    it('should validate custom status length', async () => {
      const longStatus = 'a'.repeat(129);
      const result = await presenceService.updateStatus('user1', 'online', longStatus);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('CUSTOM_STATUS_TOO_LONG');
      }
    });

    it('should handle null custom status (clear)', async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: 'online',
        lastSeen: Date.now().toString(),
      });

      const result = await presenceService.updateStatus('user1', 'online', null);

      expect(result.ok).toBe(true);
      expect(mockRedis.hdel).toHaveBeenCalledWith('presence:user1', 'customStatus');
    });

    it('should persist custom status to database', async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: 'online',
        lastSeen: Date.now().toString(),
      });

      await presenceService.updateStatus('user1', 'online', 'Working from home');

      expect(db.update).toHaveBeenCalled();
    });

    it('should refresh activity when going online', async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: 'online',
        lastSeen: Date.now().toString(),
      });

      await presenceService.updateStatus('user1', 'online');

      expect(mockRedis.set).toHaveBeenCalledWith(
        'activity:user1',
        expect.any(String),
        'EX',
        300
      );
    });
  });

  describe('getPresence', () => {
    it('should return null for unknown user', async () => {
      mockRedis.hgetall.mockResolvedValue({});

      const result = await presenceService.getPresence('unknown-user');

      expect(result).toBeNull();
    });

    it('should return presence data for known user', async () => {
      const now = Date.now();
      mockRedis.hgetall.mockResolvedValue({
        status: 'online',
        customStatus: 'Available',
        lastSeen: now.toString(),
        connectedAt: now.toString(),
      });

      const result = await presenceService.getPresence('user1');

      expect(result).not.toBeNull();
      expect(result?.status).toBe('online');
      expect(result?.customStatus).toBe('Available');
      expect(result?.lastSeen).toBe(now);
    });

    it('should parse activity JSON', async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: 'online',
        lastSeen: Date.now().toString(),
        activity: JSON.stringify({ type: 'voice', details: 'In #general' }),
      });

      const result = await presenceService.getPresence('user1');

      expect(result?.activity).toEqual({ type: 'voice', details: 'In #general' });
    });

    it('should handle invalid activity JSON gracefully', async () => {
      mockRedis.hgetall.mockResolvedValue({
        status: 'online',
        lastSeen: Date.now().toString(),
        activity: 'invalid json',
      });

      const result = await presenceService.getPresence('user1');

      expect(result?.activity).toBeUndefined();
    });
  });

  describe('getUsersPresence', () => {
    it('should return empty map for empty input', async () => {
      const result = await presenceService.getUsersPresence([]);

      expect(result.size).toBe(0);
      expect(mockRedis.pipeline).not.toHaveBeenCalled();
    });

    it('should return presence for multiple users', async () => {
      const now = Date.now();
      mockPipeline.exec.mockResolvedValue([
        [null, { status: 'online', lastSeen: now.toString() }],
        [null, { status: 'idle', lastSeen: now.toString() }],
      ]);

      const result = await presenceService.getUsersPresence(['user1', 'user2']);

      expect(result.size).toBe(2);
      expect(result.get('user1')?.status).toBe('online');
      expect(result.get('user2')?.status).toBe('idle');
    });

    it('should handle missing users gracefully', async () => {
      mockPipeline.exec.mockResolvedValue([
        [null, { status: 'online', lastSeen: Date.now().toString() }],
        [null, {}], // Empty result for user2
        [new Error('Redis error'), null], // Error for user3
      ]);

      const result = await presenceService.getUsersPresence(['user1', 'user2', 'user3']);

      expect(result.size).toBe(1);
      expect(result.has('user1')).toBe(true);
      expect(result.has('user2')).toBe(false);
      expect(result.has('user3')).toBe(false);
    });
  });

  describe('recordActivity', () => {
    it('should refresh activity TTL', async () => {
      mockRedis.hget.mockResolvedValue('online');

      await presenceService.recordActivity('user1');

      expect(mockRedis.set).toHaveBeenCalledWith(
        'activity:user1',
        expect.any(String),
        'EX',
        300
      );
    });

    it('should transition idle user to online', async () => {
      mockRedis.hget.mockResolvedValue('idle');

      await presenceService.recordActivity('user1');

      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        expect.objectContaining({
          status: 'online',
        })
      );
    });

    it('should not change status if already online', async () => {
      mockRedis.hget.mockResolvedValue('online');

      await presenceService.recordActivity('user1');

      // Should only update lastSeen, not status
      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        'lastSeen',
        expect.any(String)
      );
    });
  });

  describe('updateActivity', () => {
    it('should set activity in presence hash', async () => {
      await presenceService.updateActivity('user1', { type: 'voice', details: 'In #general' });

      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        'activity',
        JSON.stringify({ type: 'voice', details: 'In #general' })
      );
    });

    it('should clear activity when null', async () => {
      await presenceService.updateActivity('user1', null);

      expect(mockRedis.hdel).toHaveBeenCalledWith('presence:user1', 'activity');
    });
  });

  describe('checkIdleUsers', () => {
    it('should return users without recent activity', async () => {
      mockRedis.keys.mockResolvedValue(['presence:user1', 'presence:user2']);
      mockRedis.hget.mockImplementation((key: string) => {
        if (key === 'presence:user1') return Promise.resolve('online');
        if (key === 'presence:user2') return Promise.resolve('online');
        return Promise.resolve(null);
      });
      mockRedis.exists.mockImplementation((key: string) => {
        // user1 has no activity (should become idle)
        // user2 has activity (should stay online)
        if (key === 'activity:user1') return Promise.resolve(0);
        if (key === 'activity:user2') return Promise.resolve(1);
        return Promise.resolve(0);
      });

      const result = await presenceService.checkIdleUsers();

      expect(result).toContain('user1');
      expect(result).not.toContain('user2');
    });

    it('should not return users with recent activity', async () => {
      mockRedis.keys.mockResolvedValue(['presence:user1']);
      mockRedis.hget.mockResolvedValue('online');
      mockRedis.exists.mockResolvedValue(1); // Activity exists

      const result = await presenceService.checkIdleUsers();

      expect(result).not.toContain('user1');
    });

    it('should not return already idle users', async () => {
      mockRedis.keys.mockResolvedValue(['presence:user1']);
      mockRedis.hget.mockResolvedValue('idle');

      const result = await presenceService.checkIdleUsers();

      expect(result).toHaveLength(0);
    });

    it('should not return dnd users', async () => {
      mockRedis.keys.mockResolvedValue(['presence:user1']);
      mockRedis.hget.mockResolvedValue('dnd');

      const result = await presenceService.checkIdleUsers();

      expect(result).toHaveLength(0);
    });
  });

  describe('transitionToIdle', () => {
    it('should update status to idle', async () => {
      await presenceService.transitionToIdle('user1');

      expect(mockRedis.hset).toHaveBeenCalledWith(
        'presence:user1',
        expect.objectContaining({
          status: 'idle',
        })
      );
    });

    it('should refresh presence TTL', async () => {
      await presenceService.transitionToIdle('user1');

      expect(mockRedis.expire).toHaveBeenCalledWith('presence:user1', 300);
    });
  });

  describe('getUserServerIds', () => {
    it('should return all server IDs for user', async () => {
      (db.query.members.findMany as any).mockResolvedValue([
        { serverId: 'server1' },
        { serverId: 'server2' },
        { serverId: 'server3' },
      ]);

      const result = await presenceService.getUserServerIds('user1');

      expect(result).toEqual(['server1', 'server2', 'server3']);
    });

    it('should return empty array when user has no servers', async () => {
      (db.query.members.findMany as any).mockResolvedValue([]);

      const result = await presenceService.getUserServerIds('user1');

      expect(result).toEqual([]);
    });
  });

  describe('refreshPresence', () => {
    it('should refresh TTL when presence exists', async () => {
      mockRedis.exists.mockResolvedValue(1);

      await presenceService.refreshPresence('user1');

      expect(mockRedis.expire).toHaveBeenCalledWith('presence:user1', 300);
    });

    it('should not set TTL when presence does not exist', async () => {
      mockRedis.exists.mockResolvedValue(0);

      await presenceService.refreshPresence('user1');

      expect(mockRedis.expire).not.toHaveBeenCalled();
    });
  });
});
