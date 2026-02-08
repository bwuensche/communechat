// Sandbox Service for F021d/F021e - High-level orchestration of plugin sandboxes
// Integrates isolate manager with plugin registry, storage, and event routing

import { db, plugins, installedPlugins, pluginCommands } from "@commune/db";
import { eq } from "drizzle-orm";

import {
  getIsolateManager,
  loadPluginCode,
  validatePluginCode,
  type IsolateInstance,
  type IsolateResult,
  type ExecutionResult,
  type StorageCallbacks,
} from "../lib/sandbox";
import * as storageService from "./storage-service";
import {
  registerPluginForEvents,
  unregisterPluginFromEvents,
} from "./event-router";

// Error types for sandbox service
export type SandboxErrorCode =
  | "PLUGIN_NOT_INSTALLED"
  | "PLUGIN_DISABLED"
  | "LOAD_FAILED"
  | "EXECUTION_FAILED"
  | "ISOLATE_NOT_FOUND"
  | "VALIDATION_FAILED";

export interface SandboxError {
  code: SandboxErrorCode;
  message: string;
  details?: unknown;
}

export type SandboxResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: SandboxError };

// Special system user for plugin-initiated storage operations
const PLUGIN_SYSTEM_USER = "__PLUGIN_SYSTEM__";

/**
 * Create storage callbacks for a plugin instance
 * These are called from the sandbox to access plugin storage
 */
function createStorageCallbacks(installedPluginId: string): StorageCallbacks {
  return {
    async get(key: string): Promise<unknown | null> {
      const result = await storageService.getStorageValue(
        installedPluginId,
        PLUGIN_SYSTEM_USER,
        key,
      );
      if (!result.ok) {
        if (result.error.code === "KEY_NOT_FOUND") return null;
        throw new Error(`Storage get error: ${result.error.message}`);
      }
      return result.value.value;
    },

    async set(key: string, value: unknown): Promise<void> {
      const result = await storageService.setStorageValue(
        installedPluginId,
        PLUGIN_SYSTEM_USER,
        key,
        value,
      );
      if (!result.ok) {
        throw new Error(`Storage set error: ${result.error.message}`);
      }
    },

    async delete(key: string): Promise<void> {
      const result = await storageService.deleteStorageValue(
        installedPluginId,
        PLUGIN_SYSTEM_USER,
        key,
      );
      if (!result.ok && result.error.code !== "KEY_NOT_FOUND") {
        throw new Error(`Storage delete error: ${result.error.message}`);
      }
    },

    async listKeys(prefix?: string): Promise<string[]> {
      const result = await storageService.listStorageKeys(
        installedPluginId,
        PLUGIN_SYSTEM_USER,
        prefix,
      );
      if (!result.ok) {
        throw new Error(`Storage list error: ${result.error.message}`);
      }
      return result.value;
    },
  };
}

/**
 * Sync in-memory commands to the database for durability.
 * Uses delete-then-insert in a transaction to handle command changes cleanly.
 */
async function syncCommandsToDb(
  installedPluginId: string,
  serverId: string,
): Promise<void> {
  const manager = getIsolateManager();
  const commands = manager.getCommands(installedPluginId);

  await db.transaction(async (tx) => {
    // Delete all existing commands for this installed plugin
    await tx
      .delete(pluginCommands)
      .where(eq(pluginCommands.installedPluginId, installedPluginId));

    // Insert current commands
    if (commands.length > 0) {
      await tx.insert(pluginCommands).values(
        commands.map((cmd) => ({
          installedPluginId,
          serverId,
          name: cmd.name,
          description: cmd.description,
          options: (cmd.options || []).map((opt) => ({
            name: opt.name,
            description: opt.description,
            type: opt.type,
            required: opt.required,
          })),
        })),
      );
    }
  });

  console.log(
    `[SandboxService] Synced ${commands.length} commands to DB for ${installedPluginId}`,
  );
}

/**
 * Delete command rows from DB for an installed plugin.
 */
async function deleteCommandsFromDb(installedPluginId: string): Promise<void> {
  await db
    .delete(pluginCommands)
    .where(eq(pluginCommands.installedPluginId, installedPluginId));
}

/**
 * Get installation record with plugin details
 */
async function getInstallationWithPlugin(installedPluginId: string) {
  const result = await db
    .select({
      installation: installedPlugins,
      plugin: plugins,
    })
    .from(installedPlugins)
    .innerJoin(plugins, eq(installedPlugins.pluginId, plugins.id))
    .where(eq(installedPlugins.id, installedPluginId))
    .limit(1);

  return result[0] || null;
}

/**
 * Initialize sandbox for an installed plugin
 * Called when plugin is enabled or service starts
 */
export async function initializePluginSandbox(
  installedPluginId: string,
): Promise<SandboxResult<IsolateInstance>> {
  // Idempotency: if sandbox already exists and is ready, skip re-creation
  const manager = getIsolateManager();
  const existing = manager.getIsolateStatus(installedPluginId);
  if (existing && existing.status === "ready") {
    return { ok: true, value: existing };
  }

  // Get installation with plugin details
  const row = await getInstallationWithPlugin(installedPluginId);

  if (!row) {
    return {
      ok: false,
      error: {
        code: "PLUGIN_NOT_INSTALLED",
        message: "Plugin installation not found",
      },
    };
  }

  if (!row.installation.enabled) {
    return {
      ok: false,
      error: { code: "PLUGIN_DISABLED", message: "Plugin is disabled" },
    };
  }

  // Load plugin code from entryPoint
  console.log(
    `[SandboxService] Loading plugin code from ${row.plugin.entryPoint}`,
  );
  const loadResult = await loadPluginCode(row.plugin.entryPoint);

  if (!loadResult.ok) {
    return {
      ok: false,
      error: {
        code: "LOAD_FAILED",
        message: `Failed to load plugin code: ${loadResult.error.message}`,
        details: loadResult.error,
      },
    };
  }

  // Validate plugin code
  const validation = validatePluginCode(loadResult.value.code);
  if (!validation.valid) {
    return {
      ok: false,
      error: {
        code: "VALIDATION_FAILED",
        message: `Plugin code validation failed: ${validation.errors.join(", ")}`,
        details: validation.errors,
      },
    };
  }

  // Create storage callbacks
  const storageCallbacks = createStorageCallbacks(installedPluginId);

  // Create isolate (reuses manager from idempotency check above)
  const createResult = await manager.createIsolate(
    installedPluginId,
    row.plugin.id,
    row.installation.serverId,
    loadResult.value.code,
    row.plugin.permissions,
    storageCallbacks,
  );

  if (!createResult.ok) {
    return {
      ok: false,
      error: {
        code: "EXECUTION_FAILED",
        message: `Failed to create isolate: ${createResult.error.message}`,
        details: createResult.error,
      },
    };
  }

  // Run plugin code once to trigger side-effect registrations (panels, commands)
  try {
    await manager.executeInit(installedPluginId);
  } catch (err) {
    console.warn(
      `[SandboxService] Init execution failed for ${installedPluginId}:`,
      err,
    );
    // Non-fatal — plugin may still work via event handlers
  }

  // F021e: Register plugin for event routing
  await registerPluginForEvents(
    installedPluginId,
    row.plugin.id,
    row.installation.serverId,
    row.plugin.permissions,
  );

  // Sync commands to DB for durability (non-fatal on failure)
  try {
    await syncCommandsToDb(installedPluginId, row.installation.serverId);
  } catch (err) {
    console.error(
      `[SandboxService] Failed to sync commands to DB for ${installedPluginId}:`,
      err,
    );
  }

  console.log(
    `[SandboxService] Sandbox initialized for plugin ${row.plugin.name} (${installedPluginId})`,
  );

  return { ok: true, value: createResult.value };
}

/**
 * Execute a handler in plugin sandbox
 */
export async function executePluginHandler(
  installedPluginId: string,
  handlerName: string,
  args: unknown[] = [],
): Promise<SandboxResult<ExecutionResult>> {
  const manager = getIsolateManager();
  const status = manager.getIsolateStatus(installedPluginId);

  // Auto-initialize if not found
  if (!status) {
    console.log(
      `[SandboxService] Auto-initializing sandbox for ${installedPluginId}`,
    );
    const initResult = await initializePluginSandbox(installedPluginId);
    if (!initResult.ok) {
      return initResult as SandboxResult<ExecutionResult>;
    }
  }

  const result = await manager.executeHandler(
    installedPluginId,
    handlerName,
    args,
  );
  return { ok: true, value: result };
}

/**
 * Execute arbitrary code in plugin sandbox (for testing/debugging)
 */
export async function executePluginCode(
  installedPluginId: string,
  code: string,
): Promise<SandboxResult<ExecutionResult>> {
  const manager = getIsolateManager();
  const status = manager.getIsolateStatus(installedPluginId);

  // Auto-initialize if not found
  if (!status) {
    const initResult = await initializePluginSandbox(installedPluginId);
    if (!initResult.ok) {
      return initResult as SandboxResult<ExecutionResult>;
    }
  }

  const result = await manager.evalCode(installedPluginId, code);
  return { ok: true, value: result };
}

/**
 * Shutdown sandbox for an installed plugin
 * Called when plugin is disabled or uninstalled
 */
export async function shutdownPluginSandbox(
  installedPluginId: string,
): Promise<void> {
  // F021e: Unregister from event routing first
  await unregisterPluginFromEvents(installedPluginId);

  // Remove persisted commands from DB
  try {
    await deleteCommandsFromDb(installedPluginId);
  } catch (err) {
    console.error(
      `[SandboxService] Failed to delete commands from DB for ${installedPluginId}:`,
      err,
    );
  }

  const manager = getIsolateManager();
  await manager.disposeIsolate(installedPluginId);
  console.log(`[SandboxService] Sandbox shutdown for ${installedPluginId}`);
}

/**
 * Restart sandbox for a plugin
 */
export async function restartPluginSandbox(
  installedPluginId: string,
): Promise<SandboxResult<IsolateInstance>> {
  const manager = getIsolateManager();
  const result = await manager.restartIsolate(installedPluginId);

  if (!result.ok) {
    return {
      ok: false,
      error: {
        code: "EXECUTION_FAILED",
        message: `Failed to restart isolate: ${result.error.message}`,
        details: result.error,
      },
    };
  }

  // Sync commands to DB after successful restart (non-fatal on failure)
  try {
    const serverId = result.value.serverId;
    await syncCommandsToDb(installedPluginId, serverId);
  } catch (err) {
    console.error(
      `[SandboxService] Failed to sync commands to DB after restart for ${installedPluginId}:`,
      err,
    );
  }

  return { ok: true, value: result.value };
}

/**
 * Get sandbox status for a plugin
 */
export function getPluginSandboxStatus(
  installedPluginId: string,
): IsolateInstance | undefined {
  return getIsolateManager().getIsolateStatus(installedPluginId);
}

/**
 * Get all active plugin sandboxes
 */
export function getAllPluginSandboxes(): IsolateInstance[] {
  return getIsolateManager().getAllIsolates();
}

/**
 * Initialize sandboxes for all enabled plugins on service startup
 */
export async function initializeEnabledPlugins(): Promise<void> {
  console.log("[SandboxService] Initializing sandboxes for enabled plugins...");

  // Find all enabled plugin installations
  const enabledInstallations = await db
    .select({
      installation: installedPlugins,
      plugin: plugins,
    })
    .from(installedPlugins)
    .innerJoin(plugins, eq(installedPlugins.pluginId, plugins.id))
    .where(eq(installedPlugins.enabled, true));

  console.log(
    `[SandboxService] Found ${enabledInstallations.length} enabled plugins`,
  );

  let successCount = 0;
  let failCount = 0;

  for (const row of enabledInstallations) {
    const result = await initializePluginSandbox(row.installation.id);
    if (result.ok) {
      successCount++;
    } else {
      failCount++;
      console.error(
        `[SandboxService] Failed to initialize ${row.plugin.name}: ${result.error.message}`,
      );
    }
  }

  console.log(
    `[SandboxService] Initialization complete: ${successCount} succeeded, ${failCount} failed`,
  );
}

/**
 * Shutdown all plugin sandboxes (for graceful shutdown)
 */
export async function shutdownAllSandboxes(): Promise<void> {
  const manager = getIsolateManager();
  await manager.disposeAll();
  console.log("[SandboxService] All sandboxes shutdown");
}
