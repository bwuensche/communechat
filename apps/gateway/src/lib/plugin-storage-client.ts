// HTTP client for Plugin Storage Service (F021c)
// Gateway uses this to proxy storage requests to the Plugin Service

const PLUGIN_SERVICE_URL = process.env.PLUGIN_SERVICE_URL || 'http://localhost:3003';

// Discriminated union for service results
export type StorageServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

// Storage types
export interface StorageEntry {
  key: string;
  value: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface StorageUsage {
  usedBytes: number;
  quotaBytes: number;
  percentUsed: number;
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

async function handleFetchError<T>(error: unknown): Promise<StorageServiceResult<T>> {
  console.error('Plugin storage service error:', error);
  return {
    ok: false,
    error: {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Plugin service is temporarily unavailable',
    },
  };
}

// ============ Storage Operations ============

/**
 * List storage keys for an installed plugin
 */
export async function listStorageKeys(
  installedPluginId: string,
  userId: string,
  prefix?: string
): Promise<StorageServiceResult<string[]>> {
  const params = new URLSearchParams();
  params.set('userId', userId);
  if (prefix) params.set('prefix', prefix);

  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/installed/${installedPluginId}/storage?${params}`,
      { method: 'GET' }
    );
    return await response.json() as StorageServiceResult<string[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Get all storage entries for an installed plugin
 */
export async function getAllStorageEntries(
  installedPluginId: string,
  userId: string
): Promise<StorageServiceResult<StorageEntry[]>> {
  const params = new URLSearchParams();
  params.set('userId', userId);

  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/installed/${installedPluginId}/storage/all?${params}`,
      { method: 'GET' }
    );
    return await response.json() as StorageServiceResult<StorageEntry[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Get storage usage for an installed plugin
 */
export async function getStorageUsage(
  installedPluginId: string
): Promise<StorageServiceResult<StorageUsage>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/installed/${installedPluginId}/storage/usage`,
      { method: 'GET' }
    );
    return await response.json() as StorageServiceResult<StorageUsage>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Get a storage value by key
 */
export async function getStorageValue(
  installedPluginId: string,
  userId: string,
  key: string
): Promise<StorageServiceResult<StorageEntry>> {
  const params = new URLSearchParams();
  params.set('userId', userId);

  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/installed/${installedPluginId}/storage/${encodeURIComponent(key)}?${params}`,
      { method: 'GET' }
    );
    return await response.json() as StorageServiceResult<StorageEntry>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Set a storage value
 */
export async function setStorageValue(
  installedPluginId: string,
  userId: string,
  key: string,
  value: unknown
): Promise<StorageServiceResult<StorageEntry>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/installed/${installedPluginId}/storage/${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, value }),
      }
    );
    return await response.json() as StorageServiceResult<StorageEntry>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Delete a storage value
 */
export async function deleteStorageValue(
  installedPluginId: string,
  userId: string,
  key: string
): Promise<StorageServiceResult<{ key: string }>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/installed/${installedPluginId}/storage/${encodeURIComponent(key)}`,
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      }
    );
    return await response.json() as StorageServiceResult<{ key: string }>;
  } catch (error) {
    return handleFetchError(error);
  }
}
