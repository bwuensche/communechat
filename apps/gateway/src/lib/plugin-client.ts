// HTTP client for calling Plugin Service (F020b)
// Gateway uses this to proxy requests to the separate Plugin Service

import type { PluginCategory, PluginPermissionKey } from '@commune/types';

const PLUGIN_SERVICE_URL = process.env.PLUGIN_SERVICE_URL || 'http://localhost:3003';

// Discriminated union for service results
export type PluginServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

// Plugin types
export interface PluginPublic {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  iconUrl: string | null;
  permissions: PluginPermissionKey[];
  category: PluginCategory;
  downloadCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface InstalledPluginPublic {
  id: string;
  pluginId: string;
  serverId: string;
  enabled: boolean;
  config: Record<string, unknown>;
  installedBy: string;
  installedAt: Date;
  updatedAt: Date;
  plugin: PluginPublic;
  installedByUser?: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

export interface PluginListResult {
  plugins: PluginPublic[];
  total: number;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeout = 5000
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
}

async function handleFetchError<T>(error: unknown): Promise<PluginServiceResult<T>> {
  console.error('Plugin service error:', error);
  return {
    ok: false,
    error: {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Plugin service is temporarily unavailable',
    },
  };
}

// ============ Plugin Registry Operations ============

/**
 * List all plugins in the registry
 */
export async function listPlugins(options: {
  category?: PluginCategory;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<PluginServiceResult<PluginListResult>> {
  const params = new URLSearchParams();
  if (options.category) params.set('category', options.category);
  if (options.search) params.set('search', options.search);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.offset) params.set('offset', String(options.offset));

  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/plugins?${params}`,
      { method: 'GET' }
    );
    return await response.json() as PluginServiceResult<PluginListResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Get a single plugin by ID
 */
export async function getPlugin(
  pluginId: string
): Promise<PluginServiceResult<PluginPublic>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/plugins/${pluginId}`,
      { method: 'GET' }
    );
    return await response.json() as PluginServiceResult<PluginPublic>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Plugin Installation Operations ============

/**
 * Install a plugin to a server
 */
export async function installPlugin(
  pluginId: string,
  serverId: string,
  userId: string,
  config?: Record<string, unknown>
): Promise<PluginServiceResult<InstalledPluginPublic>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/plugins/${pluginId}/install`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverId, userId, config }),
      }
    );
    return await response.json() as PluginServiceResult<InstalledPluginPublic>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Uninstall a plugin from a server
 */
export async function uninstallPlugin(
  pluginId: string,
  serverId: string,
  userId: string
): Promise<PluginServiceResult<{ pluginId: string; serverId: string }>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/plugins/${pluginId}/servers/${serverId}`,
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      }
    );
    return await response.json() as PluginServiceResult<{ pluginId: string; serverId: string }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Update an installed plugin's configuration or enabled status
 */
export async function updateInstalledPlugin(
  pluginId: string,
  serverId: string,
  userId: string,
  updates: { enabled?: boolean; config?: Record<string, unknown> }
): Promise<PluginServiceResult<InstalledPluginPublic>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/plugins/${pluginId}/servers/${serverId}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, ...updates }),
      }
    );
    return await response.json() as PluginServiceResult<InstalledPluginPublic>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * List all installed plugins for a server
 */
export async function getServerPlugins(
  serverId: string,
  userId: string
): Promise<PluginServiceResult<InstalledPluginPublic[]>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/plugins/servers/${serverId}?userId=${encodeURIComponent(userId)}`,
      { method: 'GET' }
    );
    return await response.json() as PluginServiceResult<InstalledPluginPublic[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Get a specific installed plugin by server and plugin ID
 */
export async function getInstalledPlugin(
  serverId: string,
  pluginId: string,
  userId: string
): Promise<PluginServiceResult<InstalledPluginPublic>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/plugins/servers/${serverId}/plugins/${pluginId}?userId=${encodeURIComponent(userId)}`,
      { method: 'GET' }
    );
    return await response.json() as PluginServiceResult<InstalledPluginPublic>;
  } catch (error) {
    return handleFetchError(error);
  }
}
