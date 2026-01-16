// Event Router tests (F021e)

import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
import type { PluginPermissionKey, PluginEventType } from '@commune/types';

// Mock Redis before importing event-router
vi.mock('@commune/utils/redis', () => ({
  getRedis: vi.fn(() => ({
    duplicate: vi.fn(() => ({
      on: vi.fn(),
      subscribe: vi.fn().mockResolvedValue(undefined),
      unsubscribe: vi.fn().mockResolvedValue(undefined),
      quit: vi.fn().mockResolvedValue(undefined),
    })),
  })),
}));

// Mock the database
vi.mock('@commune/db', () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          where: vi.fn().mockResolvedValue([]),
        })),
      })),
    })),
  },
  installedPlugins: {},
  plugins: {},
}));

// Mock isolate manager
vi.mock('../lib/sandbox/isolate-manager', () => ({
  getIsolateManager: vi.fn(() => ({
    executeHandler: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
  })),
}));

import {
  getEventRouter,
  resetEventRouter,
  registerPluginForEvents,
  unregisterPluginFromEvents,
  registerEventHandler,
  unregisterEventHandler,
} from './event-router';

describe('Event Router - Permission Mapping', () => {
  // Test the permission-to-event type mapping logic

  beforeEach(() => {
    // Reset singleton before each test to ensure clean state
    resetEventRouter();
  });

  afterEach(() => {
    resetEventRouter();
  });

  describe('hasPermissionForEvent', () => {
    it('readMessages permission allows message events', async () => {
      const router = getEventRouter();
      await router.initialize();

      // Register a plugin with readMessages permission
      await router.registerPlugin(
        'test-plugin-1',
        'plugin-id-1',
        'server-1',
        ['readMessages']
      );

      // Should be able to register handlers for message events
      expect(router.registerHandler('test-plugin-1', 'message:new', 'onMessage')).toBe(true);
      expect(router.registerHandler('test-plugin-1', 'message:updated', 'onUpdate')).toBe(true);
      expect(router.registerHandler('test-plugin-1', 'message:deleted', 'onDelete')).toBe(true);

      // Should NOT be able to register handlers for non-message events
      expect(router.registerHandler('test-plugin-1', 'member:join', 'onMemberJoin')).toBe(false);
      expect(router.registerHandler('test-plugin-1', 'voice:join', 'onVoiceJoin')).toBe(false);
    });

    it('readMemberList permission allows member events', async () => {
      const router = getEventRouter();
      await router.initialize();

      await router.registerPlugin(
        'test-plugin-2',
        'plugin-id-2',
        'server-1',
        ['readMemberList']
      );

      expect(router.registerHandler('test-plugin-2', 'member:join', 'onJoin')).toBe(true);
      expect(router.registerHandler('test-plugin-2', 'member:leave', 'onLeave')).toBe(true);

      // Should NOT be able to register for message events
      expect(router.registerHandler('test-plugin-2', 'message:new', 'onMessage')).toBe(false);
    });

    it('joinVoice permission allows voice events', async () => {
      const router = getEventRouter();
      await router.initialize();

      await router.registerPlugin(
        'test-plugin-3',
        'plugin-id-3',
        'server-1',
        ['joinVoice']
      );

      expect(router.registerHandler('test-plugin-3', 'voice:join', 'onVoiceJoin')).toBe(true);
      expect(router.registerHandler('test-plugin-3', 'voice:leave', 'onVoiceLeave')).toBe(true);

      // Should NOT be able to register for message events
      expect(router.registerHandler('test-plugin-3', 'message:new', 'onMessage')).toBe(false);
    });

    it('multiple permissions allow multiple event types', async () => {
      const router = getEventRouter();
      await router.initialize();

      await router.registerPlugin(
        'test-plugin-4',
        'plugin-id-4',
        'server-1',
        ['readMessages', 'readMemberList', 'joinVoice']
      );

      // Should be able to register handlers for all event types
      expect(router.registerHandler('test-plugin-4', 'message:new', 'onMessage')).toBe(true);
      expect(router.registerHandler('test-plugin-4', 'member:join', 'onMemberJoin')).toBe(true);
      expect(router.registerHandler('test-plugin-4', 'voice:join', 'onVoiceJoin')).toBe(true);
    });

    it('no permissions means no event handlers allowed', async () => {
      const router = getEventRouter();
      await router.initialize();

      await router.registerPlugin(
        'test-plugin-5',
        'plugin-id-5',
        'server-1',
        ['useStorage'] // This permission doesn't grant any events
      );

      // Should NOT be able to register any event handlers
      expect(router.registerHandler('test-plugin-5', 'message:new', 'onMessage')).toBe(false);
      expect(router.registerHandler('test-plugin-5', 'member:join', 'onJoin')).toBe(false);
      expect(router.registerHandler('test-plugin-5', 'voice:join', 'onVoice')).toBe(false);
    });
  });
});

describe('Event Router - Plugin Lifecycle', () => {
  beforeEach(() => {
    resetEventRouter();
  });

  afterEach(() => {
    resetEventRouter();
  });

  it('should register a plugin for events', async () => {
    const router = getEventRouter();
    await router.initialize();

    await router.registerPlugin(
      'plugin-install-1',
      'plugin-1',
      'server-1',
      ['readMessages']
    );

    const stats = router.getStats();
    expect(stats.pluginCount).toBe(1);
    expect(stats.serverCount).toBe(1);
  });

  it('should not duplicate plugin registration', async () => {
    const router = getEventRouter();
    await router.initialize();

    await router.registerPlugin(
      'plugin-install-2',
      'plugin-2',
      'server-2',
      ['readMessages']
    );

    await router.registerPlugin(
      'plugin-install-2', // Same ID
      'plugin-2',
      'server-2',
      ['readMessages']
    );

    const stats = router.getStats();
    expect(stats.pluginCount).toBe(1);
  });

  it('should unregister a plugin', async () => {
    const router = getEventRouter();
    await router.initialize();

    await router.registerPlugin(
      'plugin-install-3',
      'plugin-3',
      'server-3',
      ['readMessages']
    );

    await router.unregisterPlugin('plugin-install-3');

    const stats = router.getStats();
    expect(stats.pluginCount).toBe(0);
    expect(stats.serverCount).toBe(0);
  });

  it('should track multiple plugins per server', async () => {
    const router = getEventRouter();
    await router.initialize();

    await router.registerPlugin(
      'plugin-install-4a',
      'plugin-4a',
      'server-4',
      ['readMessages']
    );

    await router.registerPlugin(
      'plugin-install-4b',
      'plugin-4b',
      'server-4', // Same server
      ['readMessages']
    );

    const stats = router.getStats();
    expect(stats.pluginCount).toBe(2);
    expect(stats.serverCount).toBe(1);
    expect(stats.servers[0]!.pluginCount).toBe(2);
  });

  it('should maintain server subscription when one plugin unregistered', async () => {
    const router = getEventRouter();
    await router.initialize();

    await router.registerPlugin(
      'plugin-install-5a',
      'plugin-5a',
      'server-5',
      ['readMessages']
    );

    await router.registerPlugin(
      'plugin-install-5b',
      'plugin-5b',
      'server-5',
      ['readMessages']
    );

    await router.unregisterPlugin('plugin-install-5a');

    const stats = router.getStats();
    expect(stats.serverCount).toBe(1); // Server still subscribed
    expect(stats.pluginCount).toBe(1); // One plugin left
  });
});

describe('Event Router - Handler Registration', () => {
  beforeEach(() => {
    resetEventRouter();
  });

  afterEach(() => {
    resetEventRouter();
  });

  it('should register an event handler', async () => {
    const router = getEventRouter();
    await router.initialize();
    await router.registerPlugin(
      'test-handlers-plugin',
      'plugin-h',
      'server-h',
      ['readMessages', 'readMemberList']
    );

    const result = router.registerHandler('test-handlers-plugin', 'message:new', 'onNewMessage');
    expect(result).toBe(true);

    const handlers = router.getPluginHandlers('test-handlers-plugin');
    expect(handlers).not.toBeNull();
    expect(handlers?.get('message:new')).toContain('onNewMessage');
  });

  it('should register multiple handlers for same event', async () => {
    const router = getEventRouter();
    await router.initialize();
    await router.registerPlugin(
      'test-handlers-plugin',
      'plugin-h',
      'server-h',
      ['readMessages', 'readMemberList']
    );

    router.registerHandler('test-handlers-plugin', 'message:new', 'handler1');
    router.registerHandler('test-handlers-plugin', 'message:new', 'handler2');

    const handlers = router.getPluginHandlers('test-handlers-plugin');
    const messageHandlers = handlers?.get('message:new');
    expect(messageHandlers).toHaveLength(2);
    expect(messageHandlers).toContain('handler1');
    expect(messageHandlers).toContain('handler2');
  });

  it('should not duplicate same handler', async () => {
    const router = getEventRouter();
    await router.initialize();
    await router.registerPlugin(
      'test-handlers-plugin',
      'plugin-h',
      'server-h',
      ['readMessages', 'readMemberList']
    );

    router.registerHandler('test-handlers-plugin', 'message:new', 'sameHandler');
    router.registerHandler('test-handlers-plugin', 'message:new', 'sameHandler');

    const handlers = router.getPluginHandlers('test-handlers-plugin');
    const messageHandlers = handlers?.get('message:new');
    expect(messageHandlers).toHaveLength(1);
  });

  it('should unregister an event handler', async () => {
    const router = getEventRouter();
    await router.initialize();
    await router.registerPlugin(
      'test-handlers-plugin',
      'plugin-h',
      'server-h',
      ['readMessages', 'readMemberList']
    );

    router.registerHandler('test-handlers-plugin', 'message:new', 'toRemove');

    const removed = router.unregisterHandler('test-handlers-plugin', 'message:new', 'toRemove');
    expect(removed).toBe(true);

    const handlers = router.getPluginHandlers('test-handlers-plugin');
    expect(handlers?.has('message:new')).toBe(false); // Map entry removed when empty
  });

  it('should return false when unregistering non-existent handler', async () => {
    const router = getEventRouter();
    await router.initialize();
    await router.registerPlugin(
      'test-handlers-plugin',
      'plugin-h',
      'server-h',
      ['readMessages', 'readMemberList']
    );

    const removed = router.unregisterHandler('test-handlers-plugin', 'message:new', 'doesNotExist');
    expect(removed).toBe(false);
  });

  it('should return null for unknown plugin handlers', async () => {
    const router = getEventRouter();
    await router.initialize();

    const handlers = router.getPluginHandlers('unknown-plugin');
    expect(handlers).toBeNull();
  });
});

describe('Event Router - Stats', () => {
  beforeEach(() => {
    resetEventRouter();
  });

  afterEach(() => {
    resetEventRouter();
  });

  it('should return correct stats for empty router', async () => {
    const router = getEventRouter();
    await router.initialize();

    const stats = router.getStats();
    expect(stats.serverCount).toBe(0);
    expect(stats.pluginCount).toBe(0);
    expect(stats.servers).toHaveLength(0);
  });

  it('should return correct stats for populated router', async () => {
    const router = getEventRouter();
    await router.initialize();

    await router.registerPlugin('p1', 'pid1', 's1', ['readMessages']);
    await router.registerPlugin('p2', 'pid2', 's1', ['readMessages']);
    await router.registerPlugin('p3', 'pid3', 's2', ['readMessages']);

    const stats = router.getStats();
    expect(stats.serverCount).toBe(2);
    expect(stats.pluginCount).toBe(3);
    expect(stats.servers).toHaveLength(2);

    const s1 = stats.servers.find(s => s.serverId === 's1');
    expect(s1?.pluginCount).toBe(2);

    const s2 = stats.servers.find(s => s.serverId === 's2');
    expect(s2?.pluginCount).toBe(1);
  });
});

describe('Event Router - Exported Functions', () => {
  it('should export registerPluginForEvents', () => {
    expect(typeof registerPluginForEvents).toBe('function');
  });

  it('should export unregisterPluginFromEvents', () => {
    expect(typeof unregisterPluginFromEvents).toBe('function');
  });

  it('should export registerEventHandler', () => {
    expect(typeof registerEventHandler).toBe('function');
  });

  it('should export unregisterEventHandler', () => {
    expect(typeof unregisterEventHandler).toBe('function');
  });

  it('should export resetEventRouter', () => {
    expect(typeof resetEventRouter).toBe('function');
  });
});
