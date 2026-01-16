// Event Router for F021e - Routes events to plugins based on permissions
// Subscribes to Redis pub/sub and delivers events to plugin handlers

import { getRedis, Redis } from '@commune/utils/redis';
import { db, installedPlugins, plugins } from '@commune/db';
import { eq, and } from 'drizzle-orm';
import type { PluginPermissionKey, PluginEventType } from '@commune/types';

import { getIsolateManager } from '../lib/sandbox/isolate-manager';

/**
 * Map plugin permissions to the event types they grant access to
 */
const PERMISSION_TO_EVENTS: Record<PluginPermissionKey, PluginEventType[]> = {
  readMessages: ['message:new', 'message:updated', 'message:deleted'],
  sendMessages: [], // No events, just API access
  manageMessages: [], // No events, just API access
  manageRoles: [], // No events (could add role events later)
  manageChannels: [], // No events (could add channel events later)
  readMemberList: ['member:join', 'member:leave'],
  readPresence: [], // Could add presence events later
  joinVoice: ['voice:join', 'voice:leave'],
  useStorage: [], // No events, just API access
};

/**
 * Event data structure received from Redis
 */
interface RedisEvent {
  type: string;
  channelId?: string;
  serverId?: string;
  [key: string]: unknown;
}

/**
 * Plugin event subscription tracking
 */
interface PluginSubscription {
  installedPluginId: string;
  pluginId: string;
  serverId: string;
  permissions: PluginPermissionKey[];
  handlers: Map<PluginEventType, string[]>; // event type -> handler names
}

/**
 * EventRouter manages Redis subscriptions and routes events to plugins
 */
class EventRouter {
  private redis: Redis | null = null;
  private subscriber: Redis | null = null;
  private serverSubscriptions: Map<string, Set<string>> = new Map(); // serverId -> installedPluginIds
  private pluginSubscriptions: Map<string, PluginSubscription> = new Map(); // installedPluginId -> subscription
  private eventQueue: Map<string, Array<{ event: RedisEvent; timestamp: number }>> = new Map();
  private processingPlugins: Set<string> = new Set();
  private isShuttingDown = false;

  /**
   * Initialize the event router
   */
  async initialize(): Promise<void> {
    console.log('[EventRouter] Initializing...');

    this.redis = getRedis();
    this.subscriber = this.redis.duplicate();

    // Set up message handler
    this.subscriber.on('message', (channel: string, message: string) => {
      this.handleRedisMessage(channel, message).catch((err) => {
        console.error('[EventRouter] Error handling message:', err);
      });
    });

    this.subscriber.on('error', (err: Error) => {
      console.error('[EventRouter] Redis subscriber error:', err);
    });

    console.log('[EventRouter] Initialized');
  }

  /**
   * Register a plugin for event routing
   * Called when a plugin is enabled or initialized
   */
  async registerPlugin(
    installedPluginId: string,
    pluginId: string,
    serverId: string,
    permissions: PluginPermissionKey[]
  ): Promise<void> {
    if (this.isShuttingDown) return;

    // Check if already registered
    if (this.pluginSubscriptions.has(installedPluginId)) {
      console.log(`[EventRouter] Plugin ${installedPluginId} already registered`);
      return;
    }

    // Create subscription record
    const subscription: PluginSubscription = {
      installedPluginId,
      pluginId,
      serverId,
      permissions,
      handlers: new Map(),
    };

    this.pluginSubscriptions.set(installedPluginId, subscription);

    // Track server -> plugins mapping
    if (!this.serverSubscriptions.has(serverId)) {
      this.serverSubscriptions.set(serverId, new Set());
    }
    this.serverSubscriptions.get(serverId)!.add(installedPluginId);

    // Subscribe to server's Redis channel if first plugin for this server
    if (this.serverSubscriptions.get(serverId)!.size === 1) {
      await this.subscribeToServer(serverId);
    }

    // Initialize event queue for this plugin
    this.eventQueue.set(installedPluginId, []);

    console.log(
      `[EventRouter] Registered plugin ${pluginId} (${installedPluginId}) for server ${serverId}`
    );
  }

  /**
   * Unregister a plugin from event routing
   * Called when a plugin is disabled or uninstalled
   */
  async unregisterPlugin(installedPluginId: string): Promise<void> {
    const subscription = this.pluginSubscriptions.get(installedPluginId);
    if (!subscription) return;

    const { serverId } = subscription;

    // Remove from server tracking
    const serverPlugins = this.serverSubscriptions.get(serverId);
    if (serverPlugins) {
      serverPlugins.delete(installedPluginId);

      // Unsubscribe from server's Redis channel if last plugin for this server
      if (serverPlugins.size === 0) {
        await this.unsubscribeFromServer(serverId);
        this.serverSubscriptions.delete(serverId);
      }
    }

    // Clean up
    this.pluginSubscriptions.delete(installedPluginId);
    this.eventQueue.delete(installedPluginId);
    this.processingPlugins.delete(installedPluginId);

    console.log(`[EventRouter] Unregistered plugin ${installedPluginId}`);
  }

  /**
   * Register an event handler for a plugin
   * Called from sandbox when plugin uses Commune.on()
   */
  registerHandler(
    installedPluginId: string,
    eventType: PluginEventType,
    handlerName: string
  ): boolean {
    const subscription = this.pluginSubscriptions.get(installedPluginId);
    if (!subscription) {
      console.warn(`[EventRouter] Cannot register handler - plugin ${installedPluginId} not found`);
      return false;
    }

    // Check if plugin has permission for this event type
    if (!this.hasPermissionForEvent(subscription.permissions, eventType)) {
      console.warn(
        `[EventRouter] Plugin ${installedPluginId} lacks permission for event ${eventType}`
      );
      return false;
    }

    // Add handler
    if (!subscription.handlers.has(eventType)) {
      subscription.handlers.set(eventType, []);
    }
    const handlers = subscription.handlers.get(eventType)!;
    if (!handlers.includes(handlerName)) {
      handlers.push(handlerName);
    }

    console.log(
      `[EventRouter] Registered handler ${handlerName} for ${eventType} on plugin ${installedPluginId}`
    );
    return true;
  }

  /**
   * Unregister an event handler for a plugin
   * Called from sandbox when plugin uses Commune.off()
   */
  unregisterHandler(
    installedPluginId: string,
    eventType: PluginEventType,
    handlerName: string
  ): boolean {
    const subscription = this.pluginSubscriptions.get(installedPluginId);
    if (!subscription) return false;

    const handlers = subscription.handlers.get(eventType);
    if (!handlers) return false;

    const index = handlers.indexOf(handlerName);
    if (index === -1) return false;

    handlers.splice(index, 1);
    if (handlers.length === 0) {
      subscription.handlers.delete(eventType);
    }

    console.log(
      `[EventRouter] Unregistered handler ${handlerName} for ${eventType} on plugin ${installedPluginId}`
    );
    return true;
  }

  /**
   * Check if plugin has permission for an event type
   */
  private hasPermissionForEvent(
    permissions: PluginPermissionKey[],
    eventType: PluginEventType
  ): boolean {
    for (const perm of permissions) {
      const allowedEvents = PERMISSION_TO_EVENTS[perm];
      if (allowedEvents && allowedEvents.includes(eventType)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Subscribe to a server's Redis channel
   */
  private async subscribeToServer(serverId: string): Promise<void> {
    if (!this.subscriber) return;

    const channel = `server:${serverId}:messages`;
    await this.subscriber.subscribe(channel);
    console.log(`[EventRouter] Subscribed to Redis channel: ${channel}`);
  }

  /**
   * Unsubscribe from a server's Redis channel
   */
  private async unsubscribeFromServer(serverId: string): Promise<void> {
    if (!this.subscriber) return;

    const channel = `server:${serverId}:messages`;
    await this.subscriber.unsubscribe(channel);
    console.log(`[EventRouter] Unsubscribed from Redis channel: ${channel}`);
  }

  /**
   * Handle incoming Redis message
   */
  private async handleRedisMessage(channel: string, message: string): Promise<void> {
    if (this.isShuttingDown) return;

    // Extract serverId from channel name (server:${serverId}:messages)
    const match = channel.match(/^server:([^:]+):messages$/);
    if (!match || !match[1]) return;

    const serverId = match[1];
    const pluginIds = this.serverSubscriptions.get(serverId);
    if (!pluginIds || pluginIds.size === 0) return;

    // Parse event
    let event: RedisEvent;
    try {
      event = JSON.parse(message);
    } catch (err) {
      console.error('[EventRouter] Failed to parse message:', err);
      return;
    }

    // Map Redis event type to plugin event type
    const pluginEventType = this.mapEventType(event.type);
    if (!pluginEventType) return; // Not a plugin-relevant event

    // Route to each plugin
    for (const installedPluginId of pluginIds) {
      await this.routeEventToPlugin(installedPluginId, pluginEventType, event);
    }
  }

  /**
   * Map Redis event type to plugin event type
   */
  private mapEventType(redisEventType: string): PluginEventType | null {
    const eventMap: Record<string, PluginEventType> = {
      'message:new': 'message:new',
      'message:updated': 'message:updated',
      'message:deleted': 'message:deleted',
      'member:join': 'member:join',
      'member:leave': 'member:leave',
      'voice:join': 'voice:join',
      'voice:leave': 'voice:leave',
    };

    return eventMap[redisEventType] || null;
  }

  /**
   * Route an event to a specific plugin
   */
  private async routeEventToPlugin(
    installedPluginId: string,
    eventType: PluginEventType,
    event: RedisEvent
  ): Promise<void> {
    const subscription = this.pluginSubscriptions.get(installedPluginId);
    if (!subscription) return;

    // Check permission
    if (!this.hasPermissionForEvent(subscription.permissions, eventType)) {
      return; // Silently skip - no permission
    }

    // Get handlers for this event type
    const handlers = subscription.handlers.get(eventType);
    if (!handlers || handlers.length === 0) return;

    // Queue the event if plugin is busy
    if (this.processingPlugins.has(installedPluginId)) {
      const queue = this.eventQueue.get(installedPluginId);
      if (queue && queue.length < 100) {
        // Max queue size
        queue.push({ event, timestamp: Date.now() });
      }
      return;
    }

    // Execute handlers
    await this.executeHandlers(installedPluginId, eventType, handlers, event);

    // Process queued events
    await this.processEventQueue(installedPluginId);
  }

  /**
   * Execute event handlers for a plugin
   */
  private async executeHandlers(
    installedPluginId: string,
    eventType: PluginEventType,
    handlers: string[],
    event: RedisEvent
  ): Promise<void> {
    this.processingPlugins.add(installedPluginId);

    const manager = getIsolateManager();

    for (const handlerName of handlers) {
      try {
        // Create event data object for handler
        const eventData = this.createEventData(eventType, event);

        // Execute handler in sandbox
        const result = await manager.executeHandler(installedPluginId, handlerName, [eventData]);

        if (!result.ok) {
          console.error(
            `[EventRouter] Handler ${handlerName} failed for ${installedPluginId}:`,
            result.error?.message
          );
        }
      } catch (err) {
        console.error(`[EventRouter] Error executing handler ${handlerName}:`, err);
      }
    }

    this.processingPlugins.delete(installedPluginId);
  }

  /**
   * Create normalized event data for plugin handlers
   */
  private createEventData(eventType: PluginEventType, event: RedisEvent): unknown {
    switch (eventType) {
      case 'message:new':
      case 'message:updated':
        return {
          type: eventType,
          channelId: event.channelId,
          message: event.message,
        };
      case 'message:deleted':
        return {
          type: eventType,
          channelId: event.channelId,
          messageId: event.messageId,
        };
      case 'member:join':
      case 'member:leave':
        return {
          type: eventType,
          serverId: event.serverId,
          member: event.member,
        };
      case 'voice:join':
      case 'voice:leave':
        return {
          type: eventType,
          serverId: event.serverId,
          channelId: event.channelId,
          userId: event.userId,
          state: event.state,
        };
      default:
        return event;
    }
  }

  /**
   * Process queued events for a plugin
   */
  private async processEventQueue(installedPluginId: string): Promise<void> {
    const queue = this.eventQueue.get(installedPluginId);
    if (!queue || queue.length === 0) return;

    // Get oldest event (max 10 seconds old)
    const now = Date.now();
    while (queue.length > 0) {
      const item = queue[0];
      if (!item) break;

      if (now - item.timestamp > 10000) {
        queue.shift(); // Discard old events
        continue;
      }

      queue.shift();

      const eventType = this.mapEventType(item.event.type);
      if (!eventType) continue;

      const subscription = this.pluginSubscriptions.get(installedPluginId);
      if (!subscription) continue;

      const handlers = subscription.handlers.get(eventType);
      if (!handlers || handlers.length === 0) continue;

      await this.executeHandlers(installedPluginId, eventType, handlers, item.event);
    }
  }

  /**
   * Get current subscription stats
   */
  getStats(): {
    serverCount: number;
    pluginCount: number;
    servers: Array<{ serverId: string; pluginCount: number }>;
  } {
    const servers: Array<{ serverId: string; pluginCount: number }> = [];

    for (const [serverId, pluginIds] of this.serverSubscriptions) {
      servers.push({ serverId, pluginCount: pluginIds.size });
    }

    return {
      serverCount: this.serverSubscriptions.size,
      pluginCount: this.pluginSubscriptions.size,
      servers,
    };
  }

  /**
   * Get handlers registered for a plugin
   */
  getPluginHandlers(installedPluginId: string): Map<PluginEventType, string[]> | null {
    const subscription = this.pluginSubscriptions.get(installedPluginId);
    return subscription?.handlers || null;
  }

  /**
   * Shutdown the event router
   */
  async shutdown(): Promise<void> {
    this.isShuttingDown = true;
    console.log('[EventRouter] Shutting down...');

    // Clear all subscriptions
    for (const serverId of this.serverSubscriptions.keys()) {
      await this.unsubscribeFromServer(serverId);
    }

    this.serverSubscriptions.clear();
    this.pluginSubscriptions.clear();
    this.eventQueue.clear();
    this.processingPlugins.clear();

    // Close Redis connection
    if (this.subscriber) {
      await this.subscriber.quit();
      this.subscriber = null;
    }

    console.log('[EventRouter] Shutdown complete');
  }
}

// Singleton instance
let eventRouterInstance: EventRouter | null = null;

/**
 * Get the event router instance
 */
export function getEventRouter(): EventRouter {
  if (!eventRouterInstance) {
    eventRouterInstance = new EventRouter();
  }
  return eventRouterInstance;
}

/**
 * Initialize the event router and register all enabled plugins
 */
export async function initializeEventRouter(): Promise<void> {
  const router = getEventRouter();
  await router.initialize();

  // Find all enabled plugin installations and register them
  const enabledInstallations = await db
    .select({
      installation: installedPlugins,
      plugin: plugins,
    })
    .from(installedPlugins)
    .innerJoin(plugins, eq(installedPlugins.pluginId, plugins.id))
    .where(eq(installedPlugins.enabled, true));

  console.log(`[EventRouter] Registering ${enabledInstallations.length} enabled plugins`);

  for (const row of enabledInstallations) {
    await router.registerPlugin(
      row.installation.id,
      row.plugin.id,
      row.installation.serverId,
      row.plugin.permissions
    );
  }
}

/**
 * Shutdown the event router
 */
export async function shutdownEventRouter(): Promise<void> {
  if (eventRouterInstance) {
    await eventRouterInstance.shutdown();
    eventRouterInstance = null;
  }
}

/**
 * Register a plugin for event routing
 */
export async function registerPluginForEvents(
  installedPluginId: string,
  pluginId: string,
  serverId: string,
  permissions: PluginPermissionKey[]
): Promise<void> {
  const router = getEventRouter();
  await router.registerPlugin(installedPluginId, pluginId, serverId, permissions);
}

/**
 * Unregister a plugin from event routing
 */
export async function unregisterPluginFromEvents(installedPluginId: string): Promise<void> {
  const router = getEventRouter();
  await router.unregisterPlugin(installedPluginId);
}

/**
 * Register an event handler for a plugin
 */
export function registerEventHandler(
  installedPluginId: string,
  eventType: PluginEventType,
  handlerName: string
): boolean {
  const router = getEventRouter();
  return router.registerHandler(installedPluginId, eventType, handlerName);
}

/**
 * Unregister an event handler
 */
export function unregisterEventHandler(
  installedPluginId: string,
  eventType: PluginEventType,
  handlerName: string
): boolean {
  const router = getEventRouter();
  return router.unregisterHandler(installedPluginId, eventType, handlerName);
}

/**
 * Reset the event router singleton (for testing)
 */
export function resetEventRouter(): void {
  if (eventRouterInstance) {
    eventRouterInstance.shutdown().catch(() => {});
  }
  eventRouterInstance = null;
}
