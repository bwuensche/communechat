// Plugin business logic (F021b)
// Handles plugin registry and installation management

import {
  db,
  plugins,
  installedPlugins,
  servers,
  users,
  type PluginRecord,
  type InstalledPluginRecord,
} from "@commune/db";
import { eq, and, ilike, sql, or } from "drizzle-orm";
import type { PluginCategory, PluginPermissionKey } from "@commune/types";
import {
  checkMembership,
  checkAdministratorPermission,
} from "../lib/permissions";
import * as sandboxService from "./sandbox-service";

// Error types
export type PluginErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "PLUGIN_NOT_FOUND"
  | "PLUGIN_ALREADY_INSTALLED"
  | "PLUGIN_NOT_INSTALLED"
  | "SERVER_NOT_FOUND"
  | "INVALID_INPUT";

export interface PluginError {
  code: PluginErrorCode;
  message: string;
}

export type PluginResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: PluginError };

// Public types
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

/**
 * Transform database plugin record to public type
 */
function pluginToPublic(record: PluginRecord): PluginPublic {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    version: record.version,
    author: record.author,
    iconUrl: record.iconUrl,
    permissions: record.permissions,
    category: record.category as PluginCategory,
    downloadCount: record.downloadCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * Transform installed plugin record with plugin and user info to public type
 */
function installedPluginToPublic(
  record: InstalledPluginRecord,
  pluginRecord: PluginRecord,
  userRecord?: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  },
): InstalledPluginPublic {
  return {
    id: record.id,
    pluginId: record.pluginId,
    serverId: record.serverId,
    enabled: record.enabled,
    config: record.config ?? {},
    installedBy: record.installedBy,
    installedAt: record.installedAt,
    updatedAt: record.updatedAt,
    plugin: pluginToPublic(pluginRecord),
    installedByUser: userRecord
      ? {
          id: userRecord.id,
          username: userRecord.username,
          displayName: userRecord.displayName,
          avatarUrl: userRecord.avatarUrl,
        }
      : undefined,
  };
}

/**
 * List all plugins in the registry
 * Public access - no auth required
 */
export async function listPlugins(options: {
  category?: PluginCategory;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<PluginResult<{ plugins: PluginPublic[]; total: number }>> {
  const { category, search, limit = 50, offset = 0 } = options;

  // Build where conditions
  const conditions = [];
  if (category) {
    conditions.push(eq(plugins.category, category));
  }
  if (search) {
    conditions.push(
      or(
        ilike(plugins.name, `%${search}%`),
        ilike(plugins.description, `%${search}%`),
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  // Get total count
  const countResult = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(plugins)
    .where(whereClause);
  const total = countResult[0]?.count ?? 0;

  // Get paginated results
  const results = await db
    .select()
    .from(plugins)
    .where(whereClause)
    .orderBy(sql`${plugins.downloadCount} DESC`)
    .limit(limit)
    .offset(offset);

  return {
    ok: true,
    value: {
      plugins: results.map(pluginToPublic),
      total,
    },
  };
}

/**
 * Get a single plugin by ID
 * Public access - no auth required
 */
export async function getPlugin(
  pluginId: string,
): Promise<PluginResult<PluginPublic>> {
  const plugin = await db.query.plugins.findFirst({
    where: eq(plugins.id, pluginId),
  });

  if (!plugin) {
    return {
      ok: false,
      error: { code: "PLUGIN_NOT_FOUND", message: "Plugin not found" },
    };
  }

  return { ok: true, value: pluginToPublic(plugin) };
}

/**
 * Install a plugin to a server
 * Requires ADMINISTRATOR permission
 */
export async function installPlugin(
  pluginId: string,
  serverId: string,
  userId: string,
  config?: Record<string, unknown>,
): Promise<PluginResult<InstalledPluginPublic>> {
  // Check server exists
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });
  if (!server) {
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
    };
  }

  // Check permissions
  const permResult = await checkAdministratorPermission(userId, serverId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: { code: permResult.error.code, message: permResult.error.message },
    };
  }

  // Check plugin exists
  const plugin = await db.query.plugins.findFirst({
    where: eq(plugins.id, pluginId),
  });
  if (!plugin) {
    return {
      ok: false,
      error: { code: "PLUGIN_NOT_FOUND", message: "Plugin not found" },
    };
  }

  // Check if already installed
  const existingInstall = await db.query.installedPlugins.findFirst({
    where: and(
      eq(installedPlugins.pluginId, pluginId),
      eq(installedPlugins.serverId, serverId),
    ),
  });
  if (existingInstall) {
    return {
      ok: false,
      error: {
        code: "PLUGIN_ALREADY_INSTALLED",
        message: "Plugin is already installed on this server",
      },
    };
  }

  // Get installer user info
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  // Install the plugin
  const results = await db
    .insert(installedPlugins)
    .values({
      pluginId,
      serverId,
      installedBy: userId,
      enabled: true,
      config: config ?? {},
    })
    .returning();

  const installed = results[0];
  if (!installed) {
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to install plugin" },
    };
  }

  // Increment download count
  await db
    .update(plugins)
    .set({ downloadCount: sql`${plugins.downloadCount} + 1` })
    .where(eq(plugins.id, pluginId));

  // F021d: Initialize sandbox for newly installed plugin (async, don't block)
  sandboxService.initializePluginSandbox(installed.id).catch((err) => {
    console.error(
      `[PluginService] Failed to initialize sandbox for ${installed.id}:`,
      err,
    );
  });

  return {
    ok: true,
    value: installedPluginToPublic(
      installed,
      plugin,
      user
        ? {
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
          }
        : undefined,
    ),
  };
}

/**
 * Uninstall a plugin from a server
 * Requires ADMINISTRATOR permission
 */
export async function uninstallPlugin(
  pluginId: string,
  serverId: string,
  userId: string,
): Promise<PluginResult<{ pluginId: string; serverId: string }>> {
  // Check server exists
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });
  if (!server) {
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
    };
  }

  // Check permissions
  const permResult = await checkAdministratorPermission(userId, serverId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: { code: permResult.error.code, message: permResult.error.message },
    };
  }

  // Check if plugin is installed
  const installation = await db.query.installedPlugins.findFirst({
    where: and(
      eq(installedPlugins.pluginId, pluginId),
      eq(installedPlugins.serverId, serverId),
    ),
  });
  if (!installation) {
    return {
      ok: false,
      error: {
        code: "PLUGIN_NOT_INSTALLED",
        message: "Plugin is not installed on this server",
      },
    };
  }

  // F021d: Shutdown sandbox before uninstalling
  await sandboxService.shutdownPluginSandbox(installation.id);

  // Delete the installation (cascades to plugin_storage)
  await db
    .delete(installedPlugins)
    .where(eq(installedPlugins.id, installation.id));

  return {
    ok: true,
    value: { pluginId, serverId },
  };
}

/**
 * Update an installed plugin's configuration or enabled status
 * Requires ADMINISTRATOR permission
 */
export async function updateInstalledPlugin(
  pluginId: string,
  serverId: string,
  userId: string,
  updates: { enabled?: boolean; config?: Record<string, unknown> },
): Promise<PluginResult<InstalledPluginPublic>> {
  // Check server exists
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });
  if (!server) {
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
    };
  }

  // Check permissions
  const permResult = await checkAdministratorPermission(userId, serverId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: { code: permResult.error.code, message: permResult.error.message },
    };
  }

  // Check if plugin is installed
  const installation = await db.query.installedPlugins.findFirst({
    where: and(
      eq(installedPlugins.pluginId, pluginId),
      eq(installedPlugins.serverId, serverId),
    ),
  });
  if (!installation) {
    return {
      ok: false,
      error: {
        code: "PLUGIN_NOT_INSTALLED",
        message: "Plugin is not installed on this server",
      },
    };
  }

  // Get plugin info
  const plugin = await db.query.plugins.findFirst({
    where: eq(plugins.id, pluginId),
  });
  if (!plugin) {
    return {
      ok: false,
      error: { code: "PLUGIN_NOT_FOUND", message: "Plugin not found" },
    };
  }

  // Build update object
  const updateData: Partial<InstalledPluginRecord> = {
    updatedAt: new Date(),
  };
  if (updates.enabled !== undefined) {
    updateData.enabled = updates.enabled;
  }
  if (updates.config !== undefined) {
    // Merge with existing config
    updateData.config = {
      ...(installation.config ?? {}),
      ...updates.config,
    };
  }

  // Update the installation
  const updateResults = await db
    .update(installedPlugins)
    .set(updateData)
    .where(eq(installedPlugins.id, installation.id))
    .returning();

  const updated = updateResults[0];
  if (!updated) {
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to update plugin" },
    };
  }

  // F021d: Handle sandbox lifecycle when enabled status changes
  if (updates.enabled !== undefined) {
    if (updates.enabled) {
      // Always try to initialize — idempotent (skips if already running)
      sandboxService.initializePluginSandbox(installation.id).catch((err) => {
        console.error(
          `[PluginService] Failed to initialize sandbox for ${installation.id}:`,
          err,
        );
      });
    } else if (updates.enabled !== installation.enabled) {
      // Only shutdown when actually changing to disabled
      sandboxService.shutdownPluginSandbox(installation.id).catch((err) => {
        console.error(
          `[PluginService] Failed to shutdown sandbox for ${installation.id}:`,
          err,
        );
      });
    }
  }

  // Get user info for response
  const user = await db.query.users.findFirst({
    where: eq(users.id, updated.installedBy),
  });

  return {
    ok: true,
    value: installedPluginToPublic(
      updated,
      plugin,
      user
        ? {
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
          }
        : undefined,
    ),
  };
}

/**
 * List all installed plugins for a server
 * Requires server membership
 */
export async function getServerPlugins(
  serverId: string,
  userId: string,
): Promise<PluginResult<InstalledPluginPublic[]>> {
  // Check server exists
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });
  if (!server) {
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
    };
  }

  // Check membership (any member can view installed plugins)
  const memberResult = await checkMembership(userId, serverId);
  if (!memberResult.ok) {
    return {
      ok: false,
      error: {
        code: memberResult.error.code,
        message: memberResult.error.message,
      },
    };
  }

  // Get all installed plugins for the server
  const installations = await db
    .select({
      installation: installedPlugins,
      plugin: plugins,
      user: {
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(installedPlugins)
    .innerJoin(plugins, eq(installedPlugins.pluginId, plugins.id))
    .leftJoin(users, eq(installedPlugins.installedBy, users.id))
    .where(eq(installedPlugins.serverId, serverId))
    .orderBy(sql`${installedPlugins.installedAt} DESC`);

  return {
    ok: true,
    value: installations.map((row) =>
      installedPluginToPublic(
        row.installation,
        row.plugin,
        row.user ?? undefined,
      ),
    ),
  };
}

/**
 * Get a specific installed plugin by server and plugin ID
 * Useful for storage operations that need installedPluginId
 * Requires server membership
 */
export async function getInstalledPlugin(
  serverId: string,
  pluginId: string,
  userId: string,
): Promise<PluginResult<InstalledPluginPublic>> {
  // Check server exists
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });
  if (!server) {
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
    };
  }

  // Check membership
  const memberResult = await checkMembership(userId, serverId);
  if (!memberResult.ok) {
    return {
      ok: false,
      error: {
        code: memberResult.error.code,
        message: memberResult.error.message,
      },
    };
  }

  // Get the installed plugin
  const result = await db
    .select({
      installation: installedPlugins,
      plugin: plugins,
      user: {
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(installedPlugins)
    .innerJoin(plugins, eq(installedPlugins.pluginId, plugins.id))
    .leftJoin(users, eq(installedPlugins.installedBy, users.id))
    .where(
      and(
        eq(installedPlugins.serverId, serverId),
        eq(installedPlugins.pluginId, pluginId),
      ),
    )
    .limit(1);

  const row = result[0];
  if (!row) {
    return {
      ok: false,
      error: {
        code: "PLUGIN_NOT_INSTALLED",
        message: "Plugin is not installed on this server",
      },
    };
  }

  return {
    ok: true,
    value: installedPluginToPublic(
      row.installation,
      row.plugin,
      row.user ?? undefined,
    ),
  };
}
