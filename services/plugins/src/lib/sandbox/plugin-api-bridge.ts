// Plugin API Bridge for F020d - Exposes controlled APIs to sandbox via Commune global

import type { PluginPermissionKey } from '@commune/types';
import type { SandboxPluginAPI } from './types';

/**
 * Permission denied error thrown when plugin lacks required permission
 */
export class PermissionDeniedError extends Error {
  readonly code = 'PERMISSION_DENIED' as const;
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
 * Context passed to plugin API bridge
 */
export interface PluginAPIContext {
  installedPluginId: string;
  pluginId: string;
  serverId: string;
  permissions: PluginPermissionKey[];
  storageCallbacks: StorageCallbacks;
}

/**
 * Check if plugin has a specific permission
 */
function hasPermission(permissions: PluginPermissionKey[], perm: PluginPermissionKey): boolean {
  return permissions.includes(perm);
}

/**
 * Create the Commune API module code that gets injected into the sandbox
 * This returns JavaScript code that will be loaded as a module in QuickJS
 *
 * The module exposes:
 * - Commune.storage.get/set/delete/listKeys
 * - Commune.log.info/warn/error/debug
 * - Commune.context (read-only plugin info)
 */
export function createPluginAPIModuleCode(context: PluginAPIContext): string {
  const { installedPluginId, pluginId, serverId, permissions } = context;
  const hasStoragePermission = hasPermission(permissions, 'useStorage');

  // Generate the module code
  // Note: __commune_* are callbacks registered by the host
  return `
// Commune Plugin API Module
// Auto-generated - do not modify

const context = Object.freeze({
  pluginId: ${JSON.stringify(pluginId)},
  serverId: ${JSON.stringify(serverId)},
  installedPluginId: ${JSON.stringify(installedPluginId)},
});

const log = {
  info: (...args) => __commune_log('info', args),
  warn: (...args) => __commune_log('warn', args),
  error: (...args) => __commune_log('error', args),
  debug: (...args) => __commune_log('debug', args),
};

const storage = {
  async get(key) {
    ${hasStoragePermission ? '' : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    if (typeof key !== 'string') throw new Error('Storage key must be a string');
    return await __commune_storage_get(key);
  },
  async set(key, value) {
    ${hasStoragePermission ? '' : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    if (typeof key !== 'string') throw new Error('Storage key must be a string');
    if (value === undefined) throw new Error('Storage value cannot be undefined');
    return await __commune_storage_set(key, JSON.stringify(value));
  },
  async delete(key) {
    ${hasStoragePermission ? '' : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    if (typeof key !== 'string') throw new Error('Storage key must be a string');
    return await __commune_storage_delete(key);
  },
  async listKeys(prefix) {
    ${hasStoragePermission ? '' : 'throw new Error("PERMISSION_DENIED: useStorage permission not granted");'}
    return await __commune_storage_list(prefix || '');
  },
};

export const Commune = Object.freeze({
  context,
  log,
  storage,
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
export function createPluginAPIBridge(context: PluginAPIContext): SandboxPluginAPI {
  const { installedPluginId, pluginId, serverId, permissions, storageCallbacks } = context;

  const checkStoragePermission = () => {
    if (!hasPermission(permissions, 'useStorage')) {
      throw new PermissionDeniedError('useStorage');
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
