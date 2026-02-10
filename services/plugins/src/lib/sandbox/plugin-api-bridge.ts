// Plugin API Bridge for F021d/F021e/F021f - Exposes controlled APIs to sandbox via Commune global

import type {
  PluginPermissionKey,
  PluginEventType,
  PluginCommandOption,
} from "@commune/types";
import type {
  SandboxPluginAPI,
  PluginCommandRegistration,
  PluginPanelRegistration,
} from "./types";

/**
 * Permission denied error thrown when plugin lacks required permission
 */
export class PermissionDeniedError extends Error {
  readonly code = "PERMISSION_DENIED" as const;
  readonly permission: PluginPermissionKey;

  constructor(permission: PluginPermissionKey) {
    super(`Permission '${permission}' not granted to this plugin`);
    this.permission = permission;
  }
}

/**
 * Storage API callback type - called from sandbox to host
 */
export interface StorageCallbacks {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  listKeys(prefix?: string): Promise<string[]>;
}

/**
 * Event API callback type - called from sandbox to host (F021e)
 */
export interface EventCallbacks {
  registerHandler(eventType: PluginEventType, handlerName: string): boolean;
  unregisterHandler(eventType: PluginEventType, handlerName: string): boolean;
}

/**
 * UI API callback type - called from sandbox to host (F021f)
 */
export interface UICallbacks {
  registerCommand(command: PluginCommandRegistration): boolean;
  unregisterCommand(name: string): boolean;
  registerPanel(panel: PluginPanelRegistration): boolean;
  unregisterPanel(id: string): boolean;
  showPanel(panelId: string, data?: Record<string, unknown>): Promise<boolean>;
}

/**
 * Context passed to plugin API bridge
 */
export interface PluginAPIContext {
  installedPluginId: string;
  pluginId: string;
  serverId: string;
  permissions: PluginPermissionKey[];
  storageCallbacks: StorageCallbacks;
  eventCallbacks?: EventCallbacks;
  uiCallbacks?: UICallbacks;
}

/**
 * Check if plugin has a specific permission
 */
function hasPermission(
  permissions: PluginPermissionKey[],
  perm: PluginPermissionKey,
): boolean {
  return permissions.includes(perm);
}

/**
 * Valid plugin event types for permission checking
 */
const VALID_EVENT_TYPES: PluginEventType[] = [
  "message:new",
  "message:updated",
  "message:deleted",
  "member:join",
  "member:leave",
  "voice:join",
  "voice:leave",
];

/**
 * Create the Commune API module code that gets injected into the sandbox
 * This returns JavaScript code that will be loaded as a module in QuickJS
 *
 * The module exposes:
 * - Commune.storage.get/set/delete/listKeys
 * - Commune.log.info/warn/error/debug
 * - Commune.context (read-only plugin info)
 * - Commune.on/off (event registration - F021e)
 */
export function createPluginAPIModuleCode(context: PluginAPIContext): string {
  const { installedPluginId, pluginId, serverId, permissions } = context;
  const hasStoragePermission = hasPermission(permissions, "useStorage");

  // Generate the module code
  // Note: env.__commune_* are callbacks registered by the host
  return `
// Commune Plugin API Module
// Auto-generated - do not modify

const context = Object.freeze({
  pluginId: ${JSON.stringify(pluginId)},
  serverId: ${JSON.stringify(serverId)},
  installedPluginId: ${JSON.stringify(installedPluginId)},
});

const log = {
  info: (...args) => env.__commune_log('info', args),
  warn: (...args) => env.__commune_log('warn', args),
  error: (...args) => env.__commune_log('error', args),
  debug: (...args) => env.__commune_log('debug', args),
};

const storage = {
  async get(key) {
    ${hasStoragePermission ? "" : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    if (typeof key !== 'string') throw new Error('Storage key must be a string');
    return await env.__commune_storage_get(key);
  },
  async set(key, value) {
    ${hasStoragePermission ? "" : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    if (typeof key !== 'string') throw new Error('Storage key must be a string');
    if (value === undefined) throw new Error('Storage value cannot be undefined');
    return await env.__commune_storage_set(key, JSON.stringify(value));
  },
  async delete(key) {
    ${hasStoragePermission ? "" : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    if (typeof key !== 'string') throw new Error('Storage key must be a string');
    return await env.__commune_storage_delete(key);
  },
  async listKeys(prefix) {
    ${hasStoragePermission ? "" : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    return await env.__commune_storage_list(prefix || '');
  },
};

// Valid event types (F021e)
const VALID_EVENTS = ${JSON.stringify(VALID_EVENT_TYPES)};

// Internal handler storage for in-sandbox tracking
const __handlers = new Map();

/**
 * Register an event handler (F021e)
 * @param eventType - Event type ('message:new', 'message:updated', etc.)
 * @param handler - Handler function to call when event occurs
 */
function on(eventType, handler) {
  if (typeof eventType !== 'string') {
    throw new Error('Event type must be a string');
  }
  if (!VALID_EVENTS.includes(eventType)) {
    throw new Error('Invalid event type: ' + eventType + '. Valid types: ' + VALID_EVENTS.join(', '));
  }
  if (typeof handler !== 'function') {
    throw new Error('Handler must be a function');
  }

  // Generate unique handler name
  const handlerName = '__handler_' + eventType.replace(/:/g, '_') + '_' + Date.now() + '_' + Math.random().toString(36).slice(2);

  // Store handler globally so it can be called
  globalThis[handlerName] = handler;

  // Track handler mapping
  if (!__handlers.has(eventType)) {
    __handlers.set(eventType, new Map());
  }
  __handlers.get(eventType).set(handler, handlerName);

  // Register with host via callback
  const success = env.__commune_event_register(eventType, handlerName);
  if (!success) {
    // Clean up on failure
    delete globalThis[handlerName];
    __handlers.get(eventType).delete(handler);
    throw new Error('Failed to register handler for ' + eventType + ' - check plugin permissions');
  }

  log.debug('Registered handler for', eventType);
}

/**
 * Unregister an event handler (F021e)
 * @param eventType - Event type to unregister from
 * @param handler - Handler function to remove
 */
function off(eventType, handler) {
  if (typeof eventType !== 'string') {
    throw new Error('Event type must be a string');
  }
  if (typeof handler !== 'function') {
    throw new Error('Handler must be a function');
  }

  const eventHandlers = __handlers.get(eventType);
  if (!eventHandlers) return;

  const handlerName = eventHandlers.get(handler);
  if (!handlerName) return;

  // Unregister with host
  env.__commune_event_unregister(eventType, handlerName);

  // Clean up
  delete globalThis[handlerName];
  eventHandlers.delete(handler);

  log.debug('Unregistered handler for', eventType);
}

// Valid command option types (F021f)
const VALID_OPTION_TYPES = ['string', 'number', 'boolean', 'user', 'channel'];

// Track registered commands and panels
const __registeredCommands = new Map();
const __registeredPanels = new Map();

/**
 * Register a slash command (F021f)
 * @param command - Command configuration with name, description, options, and handler
 */
function registerCommand(command) {
  if (!command || typeof command !== 'object') {
    throw new Error('Command must be an object');
  }
  if (typeof command.name !== 'string' || command.name.length === 0) {
    throw new Error('Command name must be a non-empty string');
  }
  if (!/^[a-z0-9_-]+$/.test(command.name)) {
    throw new Error('Command name can only contain lowercase letters, numbers, underscores, and hyphens');
  }
  if (command.name.length > 32) {
    throw new Error('Command name must be 32 characters or less');
  }
  if (typeof command.description !== 'string' || command.description.length === 0) {
    throw new Error('Command description must be a non-empty string');
  }
  if (command.description.length > 100) {
    throw new Error('Command description must be 100 characters or less');
  }
  if (typeof command.handler !== 'function') {
    throw new Error('Command handler must be a function');
  }

  // Validate options if provided
  if (command.options !== undefined) {
    if (!Array.isArray(command.options)) {
      throw new Error('Command options must be an array');
    }
    for (const opt of command.options) {
      if (!opt || typeof opt !== 'object') {
        throw new Error('Each option must be an object');
      }
      if (typeof opt.name !== 'string' || opt.name.length === 0) {
        throw new Error('Option name must be a non-empty string');
      }
      if (typeof opt.description !== 'string') {
        throw new Error('Option description must be a string');
      }
      if (!VALID_OPTION_TYPES.includes(opt.type)) {
        throw new Error('Option type must be one of: ' + VALID_OPTION_TYPES.join(', '));
      }
    }
  }

  // Stable handler name — deterministic so re-registration across sandbox invocations
  // produces the same name, keeping host-side handler references valid
  const handlerName = '__cmd_' + command.name;

  // Store handler globally
  globalThis[handlerName] = command.handler;

  // Build registration object
  const registration = {
    name: command.name,
    description: command.description,
    options: command.options || [],
    handler: handlerName,
  };

  // Register with host
  const success = env.__commune_ui_register_command(JSON.stringify(registration));
  if (!success) {
    delete globalThis[handlerName];
    throw new Error('Failed to register command: ' + command.name);
  }

  // Track locally
  __registeredCommands.set(command.name, { handlerName, handler: command.handler });

  log.debug('Registered command:', command.name);
}

/**
 * Unregister a slash command (F021f)
 * @param name - Command name to unregister
 */
function unregisterCommand(name) {
  if (typeof name !== 'string') {
    throw new Error('Command name must be a string');
  }

  const registered = __registeredCommands.get(name);
  if (!registered) return;

  // Unregister with host
  env.__commune_ui_unregister_command(name);

  // Clean up
  delete globalThis[registered.handlerName];
  __registeredCommands.delete(name);

  log.debug('Unregistered command:', name);
}

/**
 * Register a UI panel (F021f)
 * @param panel - Panel configuration with id, title, position, and render function
 */
function registerPanel(panel) {
  if (!panel || typeof panel !== 'object') {
    throw new Error('Panel must be an object');
  }
  if (typeof panel.id !== 'string' || panel.id.length === 0) {
    throw new Error('Panel id must be a non-empty string');
  }
  if (!/^[a-z0-9_-]+$/.test(panel.id)) {
    throw new Error('Panel id can only contain lowercase letters, numbers, underscores, and hyphens');
  }
  if (panel.id.length > 32) {
    throw new Error('Panel id must be 32 characters or less');
  }
  if (typeof panel.title !== 'string' || panel.title.length === 0) {
    throw new Error('Panel title must be a non-empty string');
  }
  if (panel.title.length > 50) {
    throw new Error('Panel title must be 50 characters or less');
  }
  if (panel.icon !== undefined && typeof panel.icon !== 'string') {
    throw new Error('Panel icon must be a string');
  }
  const validPositions = ['sidebar', 'modal', 'channel-header'];
  if (!validPositions.includes(panel.position)) {
    throw new Error('Panel position must be one of: ' + validPositions.join(', '));
  }
  if (typeof panel.render !== 'function') {
    throw new Error('Panel render must be a function that returns HTML string');
  }
  if (panel.onAction !== undefined && typeof panel.onAction !== 'function') {
    throw new Error('Panel onAction must be a function');
  }

  // Stable render function name — deterministic so re-registration across sandbox
  // invocations produces the same name, keeping host-side references valid
  const renderName = '__panel_' + panel.id.replace(/-/g, '_');

  // Store render function globally
  globalThis[renderName] = panel.render;

  // Store action handler if provided
  const actionName = '__panel_action_' + panel.id.replace(/-/g, '_');
  if (panel.onAction) {
    globalThis[actionName] = panel.onAction;
  }

  // Build registration object
  const registration = {
    id: panel.id,
    title: panel.title,
    icon: panel.icon || 'puzzle-piece',
    position: panel.position,
    render: renderName,
    actionHandler: panel.onAction ? actionName : undefined,
  };

  // Register with host
  const success = env.__commune_ui_register_panel(JSON.stringify(registration));
  if (!success) {
    delete globalThis[renderName];
    if (panel.onAction) delete globalThis[actionName];
    throw new Error('Failed to register panel: ' + panel.id);
  }

  // Track locally
  __registeredPanels.set(panel.id, { renderName, render: panel.render });

  log.debug('Registered panel:', panel.id);
}

/**
 * Unregister a UI panel (F021f)
 * @param id - Panel id to unregister
 */
function unregisterPanel(id) {
  if (typeof id !== 'string') {
    throw new Error('Panel id must be a string');
  }

  const registered = __registeredPanels.get(id);
  if (!registered) return;

  // Unregister with host
  env.__commune_ui_unregister_panel(id);

  // Clean up
  delete globalThis[registered.renderName];
  __registeredPanels.delete(id);

  log.debug('Unregistered panel:', id);
}

/**
 * Show a registered panel to all connected users in the server
 * @param panelId - Panel id to broadcast
 * @param data - Optional data to pass to the panel's render function
 */
async function showPanel(panelId, data) {
  if (typeof panelId !== 'string' || panelId.length === 0) {
    throw new Error('panelId must be a non-empty string');
  }
  if (!__registeredPanels.has(panelId)) {
    throw new Error('Panel not registered: ' + panelId);
  }
  if (data !== undefined && (typeof data !== 'object' || data === null || Array.isArray(data))) {
    throw new Error('data must be a plain object');
  }
  return await env.__commune_show_panel(panelId, data !== undefined ? JSON.stringify(data) : undefined);
}

export const Commune = Object.freeze({
  context,
  log,
  storage,
  on,
  off,
  registerCommand,
  unregisterCommand,
  registerPanel,
  unregisterPanel,
  showPanel,
});

// Also expose as global for convenience
globalThis.Commune = Commune;

export default Commune;
`;
}

/**
 * Create the plugin API implementation for host-side callbacks
 * These functions are called from the sandbox via the registered callbacks
 */
export function createPluginAPIBridge(
  context: PluginAPIContext,
): SandboxPluginAPI {
  const {
    installedPluginId,
    pluginId,
    serverId,
    permissions,
    storageCallbacks,
  } = context;

  const checkStoragePermission = () => {
    if (!hasPermission(permissions, "useStorage")) {
      throw new PermissionDeniedError("useStorage");
    }
  };

  return {
    storage: {
      async get(key: string): Promise<unknown | null> {
        checkStoragePermission();
        return storageCallbacks.get(key);
      },
      async set(key: string, value: unknown): Promise<void> {
        checkStoragePermission();
        return storageCallbacks.set(key, value);
      },
      async delete(key: string): Promise<void> {
        checkStoragePermission();
        return storageCallbacks.delete(key);
      },
      async listKeys(prefix?: string): Promise<string[]> {
        checkStoragePermission();
        return storageCallbacks.listKeys(prefix);
      },
    },
    log: {
      info: (...args: unknown[]) => {
        console.log(`[Plugin:${pluginId}]`, ...args);
      },
      warn: (...args: unknown[]) => {
        console.warn(`[Plugin:${pluginId}]`, ...args);
      },
      error: (...args: unknown[]) => {
        console.error(`[Plugin:${pluginId}]`, ...args);
      },
      debug: (...args: unknown[]) => {
        console.debug(`[Plugin:${pluginId}]`, ...args);
      },
    },
    context: {
      pluginId,
      serverId,
      installedPluginId,
    },
  };
}

/**
 * Generate bootstrap code that wraps plugin code with the API setup
 * This is executed first to set up the Commune global before plugin code runs
 */
export function generateBootstrapCode(pluginCode: string): string {
  return `
// Bootstrap: Import Commune API
import { Commune } from 'commune-api';

// Plugin code starts here
${pluginCode}
`;
}
