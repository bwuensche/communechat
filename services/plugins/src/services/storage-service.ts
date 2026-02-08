// Plugin storage service (F021c)
// Key-value storage API for plugins, scoped per plugin installation

import { db, plugins, installedPlugins, pluginStorage } from "@commune/db";
import { eq, and, like, sql } from "drizzle-orm";
import type { PluginPermissionKey } from "@commune/types";
import { getRedis } from "@commune/utils/redis";
import { checkMembership } from "../lib/permissions";

// Storage quota: 1MB per plugin per server
const STORAGE_QUOTA_BYTES = 1 * 1024 * 1024; // 1MB

// Special system user ID for internal plugin calls (bypasses membership check)
export const PLUGIN_SYSTEM_USER = "__PLUGIN_SYSTEM__";

/**
 * Check if user is the internal plugin system user
 */
function isSystemUser(userId: string): boolean {
  return userId === PLUGIN_SYSTEM_USER;
}

// Error types
export type StorageErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "PLUGIN_NOT_INSTALLED"
  | "KEY_NOT_FOUND"
  | "QUOTA_EXCEEDED"
  | "INVALID_VALUE";

export interface StorageError {
  code: StorageErrorCode;
  message: string;
}

export type StorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StorageError };

// Public types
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

/**
 * Get installed plugin record and verify it exists
 */
async function getInstalledPlugin(
  installedPluginId: string,
): Promise<
  StorageResult<{
    installation: typeof installedPlugins.$inferSelect;
    plugin: typeof plugins.$inferSelect;
  }>
> {
  const result = await db
    .select({
      installation: installedPlugins,
      plugin: plugins,
    })
    .from(installedPlugins)
    .innerJoin(plugins, eq(installedPlugins.pluginId, plugins.id))
    .where(eq(installedPlugins.id, installedPluginId))
    .limit(1);

  const row = result[0];
  if (!row) {
    return {
      ok: false,
      error: {
        code: "PLUGIN_NOT_INSTALLED",
        message: "Plugin installation not found",
      },
    };
  }

  return { ok: true, value: row };
}

/**
 * Check if plugin has useStorage permission
 */
function hasStoragePermission(permissions: PluginPermissionKey[]): boolean {
  return permissions.includes("useStorage");
}

/**
 * Calculate storage usage for an installed plugin
 */
export async function getStorageUsage(
  installedPluginId: string,
): Promise<StorageResult<StorageUsage>> {
  // Verify installation exists
  const installResult = await getInstalledPlugin(installedPluginId);
  if (!installResult.ok) return installResult;

  // Calculate total storage size using PostgreSQL
  const sizeResult = await db
    .select({
      totalBytes: sql<number>`COALESCE(SUM(octet_length(${pluginStorage.value}::text)), 0)::int`,
    })
    .from(pluginStorage)
    .where(eq(pluginStorage.installedPluginId, installedPluginId));

  const usedBytes = sizeResult[0]?.totalBytes ?? 0;

  return {
    ok: true,
    value: {
      usedBytes,
      quotaBytes: STORAGE_QUOTA_BYTES,
      percentUsed: Math.round((usedBytes / STORAGE_QUOTA_BYTES) * 100),
    },
  };
}

/**
 * List all storage keys for an installed plugin
 * Requires server membership
 */
export async function listStorageKeys(
  installedPluginId: string,
  userId: string,
  prefix?: string,
): Promise<StorageResult<string[]>> {
  // Verify installation exists
  const installResult = await getInstalledPlugin(installedPluginId);
  if (!installResult.ok) return installResult;

  const { installation } = installResult.value;

  // Check membership (skip for system user)
  if (!isSystemUser(userId)) {
    const memberResult = await checkMembership(userId, installation.serverId);
    if (!memberResult.ok) {
      return {
        ok: false,
        error: {
          code: memberResult.error.code,
          message: memberResult.error.message,
        },
      };
    }
  }

  // Build query
  const conditions = [eq(pluginStorage.installedPluginId, installedPluginId)];
  if (prefix) {
    conditions.push(like(pluginStorage.key, `${prefix}%`));
  }

  const rows = await db
    .select({ key: pluginStorage.key })
    .from(pluginStorage)
    .where(and(...conditions))
    .orderBy(pluginStorage.key);

  return {
    ok: true,
    value: rows.map((r) => r.key),
  };
}

/**
 * Get a storage value by key
 * Requires server membership
 */
export async function getStorageValue(
  installedPluginId: string,
  userId: string,
  key: string,
): Promise<StorageResult<StorageEntry>> {
  // Verify installation exists
  const installResult = await getInstalledPlugin(installedPluginId);
  if (!installResult.ok) return installResult;

  const { installation } = installResult.value;

  // Check membership (skip for system user)
  if (!isSystemUser(userId)) {
    const memberResult = await checkMembership(userId, installation.serverId);
    if (!memberResult.ok) {
      return {
        ok: false,
        error: {
          code: memberResult.error.code,
          message: memberResult.error.message,
        },
      };
    }
  }

  // Get the value
  const row = await db.query.pluginStorage.findFirst({
    where: and(
      eq(pluginStorage.installedPluginId, installedPluginId),
      eq(pluginStorage.key, key),
    ),
  });

  if (!row) {
    return {
      ok: false,
      error: {
        code: "KEY_NOT_FOUND",
        message: `Storage key '${key}' not found`,
      },
    };
  }

  return {
    ok: true,
    value: {
      key: row.key,
      value: row.value,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
  };
}

/**
 * Set a storage value (upsert)
 * Requires plugin to have useStorage permission
 */
export async function setStorageValue(
  installedPluginId: string,
  userId: string,
  key: string,
  value: unknown,
): Promise<StorageResult<StorageEntry>> {
  // Verify installation exists and get plugin permissions
  const installResult = await getInstalledPlugin(installedPluginId);
  if (!installResult.ok) return installResult;

  const { installation, plugin } = installResult.value;

  // Check membership (skip for system user)
  if (!isSystemUser(userId)) {
    const memberResult = await checkMembership(userId, installation.serverId);
    if (!memberResult.ok) {
      return {
        ok: false,
        error: {
          code: memberResult.error.code,
          message: memberResult.error.message,
        },
      };
    }
  }

  // Check if plugin has useStorage permission (skip for system user - already validated)
  if (!isSystemUser(userId) && !hasStoragePermission(plugin.permissions)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "Plugin does not have storage permission",
      },
    };
  }

  // Validate value is JSON-serializable
  let valueStr: string;
  try {
    valueStr = JSON.stringify(value);
  } catch {
    return {
      ok: false,
      error: {
        code: "INVALID_VALUE",
        message: "Value must be JSON-serializable",
      },
    };
  }

  // Calculate new value size
  const newValueBytes = valueStr.length;

  // Get current storage usage (excluding this key if it exists)
  const currentUsage = await db
    .select({
      totalBytes: sql<number>`COALESCE(SUM(octet_length(${pluginStorage.value}::text)), 0)::int`,
    })
    .from(pluginStorage)
    .where(
      and(
        eq(pluginStorage.installedPluginId, installedPluginId),
        sql`${pluginStorage.key} != ${key}`,
      ),
    );

  const currentBytes = currentUsage[0]?.totalBytes ?? 0;
  const projectedBytes = currentBytes + newValueBytes;

  // Check quota
  if (projectedBytes > STORAGE_QUOTA_BYTES) {
    return {
      ok: false,
      error: {
        code: "QUOTA_EXCEEDED",
        message: `Storage quota exceeded. Used: ${currentBytes} bytes, New value: ${newValueBytes} bytes, Quota: ${STORAGE_QUOTA_BYTES} bytes`,
      },
    };
  }

  // Upsert the value
  const now = new Date();
  const result = await db
    .insert(pluginStorage)
    .values({
      installedPluginId,
      key,
      value,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [pluginStorage.installedPluginId, pluginStorage.key],
      set: {
        value,
        updatedAt: now,
      },
    })
    .returning();

  const row = result[0];
  if (!row) {
    return {
      ok: false,
      error: { code: "INVALID_VALUE", message: "Failed to save storage value" },
    };
  }

  // Publish storage update event for real-time panel refresh (fire-and-forget)
  getRedis()
    .publish(
      `server:${installation.serverId}:messages`,
      JSON.stringify({
        type: "plugin:storage:updated",
        serverId: installation.serverId,
        pluginId: plugin.id,
        installedPluginId,
        key,
      }),
    )
    .catch((err: unknown) => {
      console.error(
        "[StorageService] Failed to publish storage update event:",
        err,
      );
    });

  return {
    ok: true,
    value: {
      key: row.key,
      value: row.value,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
  };
}

/**
 * Delete a storage value
 * Requires plugin to have useStorage permission
 */
export async function deleteStorageValue(
  installedPluginId: string,
  userId: string,
  key: string,
): Promise<StorageResult<{ key: string }>> {
  // Verify installation exists and get plugin permissions
  const installResult = await getInstalledPlugin(installedPluginId);
  if (!installResult.ok) return installResult;

  const { installation, plugin } = installResult.value;

  // Check membership (skip for system user)
  if (!isSystemUser(userId)) {
    const memberResult = await checkMembership(userId, installation.serverId);
    if (!memberResult.ok) {
      return {
        ok: false,
        error: {
          code: memberResult.error.code,
          message: memberResult.error.message,
        },
      };
    }
  }

  // Check if plugin has useStorage permission (skip for system user)
  if (!isSystemUser(userId) && !hasStoragePermission(plugin.permissions)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "Plugin does not have storage permission",
      },
    };
  }

  // Check if key exists
  const existing = await db.query.pluginStorage.findFirst({
    where: and(
      eq(pluginStorage.installedPluginId, installedPluginId),
      eq(pluginStorage.key, key),
    ),
  });

  if (!existing) {
    return {
      ok: false,
      error: {
        code: "KEY_NOT_FOUND",
        message: `Storage key '${key}' not found`,
      },
    };
  }

  // Delete the value
  await db
    .delete(pluginStorage)
    .where(
      and(
        eq(pluginStorage.installedPluginId, installedPluginId),
        eq(pluginStorage.key, key),
      ),
    );

  return {
    ok: true,
    value: { key },
  };
}

/**
 * Get all storage entries for an installed plugin
 * Requires server membership
 * Useful for debugging/admin inspection
 */
export async function getAllStorageEntries(
  installedPluginId: string,
  userId: string,
): Promise<StorageResult<StorageEntry[]>> {
  // Verify installation exists
  const installResult = await getInstalledPlugin(installedPluginId);
  if (!installResult.ok) return installResult;

  const { installation } = installResult.value;

  // Check membership (skip for system user)
  if (!isSystemUser(userId)) {
    const memberResult = await checkMembership(userId, installation.serverId);
    if (!memberResult.ok) {
      return {
        ok: false,
        error: {
          code: memberResult.error.code,
          message: memberResult.error.message,
        },
      };
    }
  }

  const rows = await db
    .select()
    .from(pluginStorage)
    .where(eq(pluginStorage.installedPluginId, installedPluginId))
    .orderBy(pluginStorage.key);

  return {
    ok: true,
    value: rows.map((row) => ({
      key: row.key,
      value: row.value,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  };
}
