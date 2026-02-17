// Isolate Manager for F021d - Manages QuickJS sandbox instances
// Uses @sebastianwessel/quickjs for WebAssembly-based JavaScript sandboxing

import variant from "@jitl/quickjs-ng-wasmfile-release-sync";
import { loadQuickJs, type SandboxOptions } from "@sebastianwessel/quickjs";
import type { PluginPermissionKey } from "@commune/types";

import type {
  IsolateConfig,
  IsolateInstance,
  IsolateResult,
  IsolateError,
  ExecutionResult,
  IsolateStatus,
  PluginCommandRegistration,
  PluginPanelRegistration,
} from "./types";
import { DEFAULT_ISOLATE_CONFIG } from "./types";
import {
  createPluginAPIModuleCode,
  type StorageCallbacks,
  type UICallbacks,
} from "./plugin-api-bridge";
import { getRedis } from "@commune/utils/redis";

/**
 * Rate limiter for showPanel calls: max 30 per 60s per installed plugin
 */
const showPanelTimestamps = new Map<string, number[]>();
const SHOW_PANEL_MAX_CALLS = 30;
const SHOW_PANEL_WINDOW_MS = 60_000;

/**
 * Managed isolate state including QuickJS context
 */
interface ManagedIsolate {
  instance: IsolateInstance;
  pluginCode: string;
  storageCallbacks: StorageCallbacks | null;
  /** Registered event handlers from plugin (for F021e) */
  eventHandlers: Map<string, string>;
  /** Registered commands from plugin (for F021f) */
  commands: Map<string, PluginCommandRegistration>;
  /** Registered panels from plugin (for F021f) */
  panels: Map<string, PluginPanelRegistration>;
}

/**
 * Global QuickJS runtime loader - initialized once
 */
let quickJsLoader: Awaited<ReturnType<typeof loadQuickJs>> | null = null;

/**
 * Initialize the QuickJS WebAssembly runtime
 * Should be called once at service startup
 */
async function initializeQuickJs(): Promise<
  Awaited<ReturnType<typeof loadQuickJs>>
> {
  if (!quickJsLoader) {
    console.log("[IsolateManager] Initializing QuickJS WebAssembly runtime...");
    quickJsLoader = await loadQuickJs(variant);
    console.log("[IsolateManager] QuickJS runtime initialized");
  }
  return quickJsLoader;
}

/**
 * IsolateManager manages the lifecycle of QuickJS sandboxes for plugins
 *
 * Each installed plugin gets its own sandbox with:
 * - Memory limits (128MB default)
 * - CPU time limits (5s per handler)
 * - Controlled API access via Commune global
 * - Automatic crash recovery
 */
export class IsolateManager {
  private isolates: Map<string, ManagedIsolate> = new Map();
  private config: IsolateConfig;
  /** Per-isolate promise queue to serialize concurrent executions */
  private executionQueues = new Map<string, Promise<unknown>>();

  constructor(config?: Partial<IsolateConfig>) {
    this.config = { ...DEFAULT_ISOLATE_CONFIG, ...config };
  }

  /**
   * Create and initialize a new isolate for a plugin
   */
  async createIsolate(
    installedPluginId: string,
    pluginId: string,
    serverId: string,
    pluginCode: string,
    permissions: PluginPermissionKey[],
    storageCallbacks: StorageCallbacks,
  ): Promise<IsolateResult<IsolateInstance>> {
    // Check if isolate already exists
    const existing = this.isolates.get(installedPluginId);
    if (existing && existing.instance.status !== "disposed") {
      return {
        ok: false,
        error: {
          code: "INITIALIZATION_FAILED",
          message: `Isolate already exists for plugin ${installedPluginId}`,
        },
      };
    }

    // Create instance record
    const instance: IsolateInstance = {
      id: installedPluginId,
      pluginId,
      serverId,
      status: "initializing",
      createdAt: new Date(),
      lastExecutedAt: null,
      executionCount: 0,
      errorCount: 0,
      crashCount: 0,
      permissions,
    };

    // Store managed isolate
    const managed: ManagedIsolate = {
      instance,
      pluginCode,
      storageCallbacks,
      eventHandlers: new Map(),
      commands: new Map(),
      panels: new Map(),
    };

    this.isolates.set(installedPluginId, managed);

    // Initialize the sandbox and validate plugin code
    try {
      // Ensure QuickJS is loaded
      await initializeQuickJs();

      // Test that the code can be evaluated
      const testResult = await this.testPluginCode(managed);
      if (!testResult.ok) {
        managed.instance.status = "crashed";
        return {
          ok: false,
          error: {
            code: "INITIALIZATION_FAILED",
            message: `Plugin code validation failed: ${testResult.error}`,
          },
        };
      }

      managed.instance.status = "ready";
      console.log(
        `[IsolateManager] Isolate created for plugin ${pluginId} (${installedPluginId})`,
      );

      return { ok: true, value: instance };
    } catch (error) {
      managed.instance.status = "crashed";
      managed.instance.errorCount++;
      return {
        ok: false,
        error: {
          code: "INITIALIZATION_FAILED",
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        },
      };
    }
  }

  /**
   * Test that plugin code can be evaluated without errors
   */
  private async testPluginCode(
    managed: ManagedIsolate,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const { runSandboxed } = await initializeQuickJs();

      const options = this.createSandboxOptions(managed, true);

      // Run a simple validation - just ensure the code parses
      const result = await runSandboxed(async ({ evalCode }) => {
        // Wrap code to catch syntax errors
        const wrappedCode = `
          import { Commune } from 'commune-api';
          ${managed.pluginCode}
          export default 'OK';
        `;
        return evalCode(wrappedCode);
      }, options);

      if (!result.ok) {
        return { ok: false, error: result.error?.message || "Unknown error" };
      }

      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Create sandbox options for a managed isolate
   */
  private createSandboxOptions(
    managed: ManagedIsolate,
    isTest: boolean = false,
  ): SandboxOptions {
    const { instance, storageCallbacks } = managed;

    // Create API module code
    const apiModuleCode = createPluginAPIModuleCode({
      installedPluginId: instance.id,
      pluginId: instance.pluginId,
      serverId: instance.serverId,
      permissions: instance.permissions,
      storageCallbacks: storageCallbacks || {
        get: async () => null,
        set: async () => {},
        delete: async () => {},
        listKeys: async () => [],
      },
    });

    // Storage callback wrappers for use inside sandbox
    const storageGet = async (key: string): Promise<unknown | null> => {
      if (!storageCallbacks) return null;
      try {
        return await storageCallbacks.get(key);
      } catch (error) {
        console.error(
          `[Plugin:${instance.pluginId}] Storage get error:`,
          error,
        );
        throw error;
      }
    };

    const storageSet = async (key: string, value: string): Promise<void> => {
      if (!storageCallbacks) return;
      try {
        // Value comes as JSON string from sandbox
        const parsed = JSON.parse(value);
        await storageCallbacks.set(key, parsed);
      } catch (error) {
        console.error(
          `[Plugin:${instance.pluginId}] Storage set error:`,
          error,
        );
        throw error;
      }
    };

    const storageDelete = async (key: string): Promise<void> => {
      if (!storageCallbacks) return;
      try {
        await storageCallbacks.delete(key);
      } catch (error) {
        console.error(
          `[Plugin:${instance.pluginId}] Storage delete error:`,
          error,
        );
        throw error;
      }
    };

    const storageList = async (prefix: string): Promise<string[]> => {
      if (!storageCallbacks) return [];
      try {
        return await storageCallbacks.listKeys(prefix || undefined);
      } catch (error) {
        console.error(
          `[Plugin:${instance.pluginId}] Storage list error:`,
          error,
        );
        throw error;
      }
    };

    return {
      // Resource limits
      executionTimeout: isTest ? 2000 : this.config.cpuTimeLimitMs,
      memoryLimit: this.config.memoryLimitBytes,
      maxStackSize: this.config.maxStackSizeBytes,

      // Disable network and filesystem access for security
      allowFetch: false,
      allowFs: false,

      // Custom modules - expose our Commune API
      nodeModules: {
        "commune-api": {
          "index.js": apiModuleCode,
        },
      },

      // Environment variables - expose storage and event callbacks
      env: {
        __commune_storage_get: storageGet,
        __commune_storage_set: storageSet,
        __commune_storage_delete: storageDelete,
        __commune_storage_list: storageList,
        __commune_log: (level: string, args: unknown[]) => {
          const logFn =
            level === "error"
              ? console.error
              : level === "warn"
                ? console.warn
                : level === "debug"
                  ? console.debug
                  : console.log;
          logFn(`[Plugin:${instance.pluginId}]`, ...args);
        },
        // Event registration callbacks (F021e)
        // Uses dynamic import to avoid circular dependency (isolate-manager ↔ event-router)
        __commune_event_register: (
          eventType: string,
          handlerName: string,
        ): boolean => {
          const { registerEventHandler } =
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            require("../../services/event-router") as typeof import("../../services/event-router");
          return registerEventHandler(
            instance.id,
            eventType as Parameters<typeof registerEventHandler>[1],
            handlerName,
          );
        },
        __commune_event_unregister: (
          eventType: string,
          handlerName: string,
        ): boolean => {
          const { unregisterEventHandler } =
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            require("../../services/event-router") as typeof import("../../services/event-router");
          return unregisterEventHandler(
            instance.id,
            eventType as Parameters<typeof unregisterEventHandler>[1],
            handlerName,
          );
        },
        // UI registration callbacks (F021f)
        __commune_ui_register_command: (commandJson: string): boolean => {
          try {
            const command = JSON.parse(
              commandJson,
            ) as PluginCommandRegistration;
            // Validate command structure (handler is optional — lives inside QuickJS, lost in JSON.stringify)
            if (!command.name || !command.description) {
              console.error(
                `[Plugin:${instance.pluginId}] Invalid command registration:`,
                command,
              );
              return false;
            }
            // Upsert: update if already registered (handler name may change across sandbox invocations)
            managed.commands.set(command.name, command);
            console.log(
              `[Plugin:${instance.pluginId}] Registered command: /${command.name}`,
            );
            return true;
          } catch (error) {
            console.error(
              `[Plugin:${instance.pluginId}] Command registration error:`,
              error,
            );
            return false;
          }
        },
        __commune_ui_unregister_command: (name: string): boolean => {
          const deleted = managed.commands.delete(name);
          if (deleted) {
            console.log(
              `[Plugin:${instance.pluginId}] Unregistered command: /${name}`,
            );
          }
          return deleted;
        },
        __commune_ui_register_panel: (panelJson: string): boolean => {
          try {
            const panel = JSON.parse(panelJson) as PluginPanelRegistration;
            // Validate panel structure
            if (!panel.id || !panel.title || !panel.position) {
              console.error(
                `[Plugin:${instance.pluginId}] Invalid panel registration:`,
                panel,
              );
              return false;
            }
            // Validate actionHandler name if present
            if (
              panel.actionHandler &&
              !this.isValidHandlerName(panel.actionHandler)
            ) {
              console.error(
                `[Plugin:${instance.pluginId}] Invalid action handler name:`,
                panel.actionHandler,
              );
              return false;
            }
            // Enforce max 3 channel-header panels per plugin
            if (panel.position === "channel-header") {
              const existing = Array.from(managed.panels.values()).filter(
                (p) => p.position === "channel-header" && p.id !== panel.id,
              );
              if (existing.length >= 3) {
                console.error(
                  `[Plugin:${instance.pluginId}] Max channel-header panels (3) reached`,
                );
                return false;
              }
            }
            // Upsert: update if already registered (render name may change across sandbox invocations)
            managed.panels.set(panel.id, panel);
            console.log(
              `[Plugin:${instance.pluginId}] Registered panel: ${panel.id} (${panel.position})`,
            );
            return true;
          } catch (error) {
            console.error(
              `[Plugin:${instance.pluginId}] Panel registration error:`,
              error,
            );
            return false;
          }
        },
        __commune_ui_unregister_panel: (id: string): boolean => {
          const deleted = managed.panels.delete(id);
          if (deleted) {
            console.log(
              `[Plugin:${instance.pluginId}] Unregistered panel: ${id}`,
            );
          }
          return deleted;
        },
        __commune_show_panel: async (
          panelId: string,
          dataJson?: string,
        ): Promise<boolean> => {
          // Parse data if provided
          let data: Record<string, unknown> | undefined;
          if (dataJson) {
            try {
              data = JSON.parse(dataJson);
            } catch {
              console.warn(
                `[Plugin:${instance.pluginId}] showPanel: invalid data JSON`,
              );
            }
          }

          const result = await this.showPanel(instance.id, panelId, data);
          return result.ok;
        },
      },

      // Custom console logging
      console: {
        log: (...args) => console.log(`[Plugin:${instance.pluginId}]`, ...args),
        warn: (...args) =>
          console.warn(`[Plugin:${instance.pluginId}]`, ...args),
        error: (...args) =>
          console.error(`[Plugin:${instance.pluginId}]`, ...args),
        info: (...args) =>
          console.info(`[Plugin:${instance.pluginId}]`, ...args),
        debug: (...args) =>
          console.debug(`[Plugin:${instance.pluginId}]`, ...args),
      },

      // Limit timers to prevent abuse
      maxTimeoutCount: 5,
      maxIntervalCount: 2,
    };
  }

  /**
   * Validate handler name to prevent code injection
   * Handler names must be valid JavaScript identifiers
   */
  private isValidHandlerName(name: string): boolean {
    // Must be a valid JavaScript identifier:
    // - Starts with letter, underscore, or $
    // - Contains only letters, digits, underscores, or $
    // - Not empty and not too long (max 128 chars)
    if (!name || name.length > 128) {
      return false;
    }
    return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name);
  }

  /**
   * Execute a handler function in the plugin sandbox.
   * Concurrent calls for the same isolate are queued (QuickJS is single-threaded).
   */
  async executeHandler(
    installedPluginId: string,
    handlerName: string,
    args: unknown[],
  ): Promise<ExecutionResult> {
    const startTime = Date.now();

    // SECURITY: Validate handler name to prevent code injection
    if (!this.isValidHandlerName(handlerName)) {
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Invalid handler name: must be a valid identifier",
        },
        executionTimeMs: 0,
      };
    }

    const managed = this.isolates.get(installedPluginId);
    if (!managed) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Isolate not found" },
        executionTimeMs: 0,
      };
    }

    if (managed.instance.status === "disposed") {
      return {
        ok: false,
        error: { code: "DISPOSED", message: "Isolate has been disposed" },
        executionTimeMs: 0,
      };
    }

    if (managed.instance.status === "disabled") {
      return {
        ok: false,
        error: {
          code: "DISABLED",
          message: "Plugin is disabled due to repeated crashes",
        },
        executionTimeMs: 0,
      };
    }

    // Queue behind any in-flight execution for this isolate
    const prev =
      this.executionQueues.get(installedPluginId) ?? Promise.resolve();
    let resolve!: () => void;
    const gate = new Promise<void>((r) => {
      resolve = r;
    });
    this.executionQueues.set(installedPluginId, gate);

    try {
      // Wait for previous execution, with timeout
      const queueTimeoutMs = this.config.cpuTimeLimitMs * 2;
      await Promise.race([
        prev,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("queue timeout")), queueTimeoutMs),
        ),
      ]);
    } catch {
      resolve();
      return {
        ok: false,
        error: {
          code: "TIMEOUT",
          message: "Execution queue timeout — previous handler took too long",
        },
        executionTimeMs: Date.now() - startTime,
      };
    }

    // Re-check status after waiting (could be disposed/disabled while queued)
    if (managed.instance.status === "disposed") {
      resolve();
      return {
        ok: false,
        error: { code: "DISPOSED", message: "Isolate has been disposed" },
        executionTimeMs: Date.now() - startTime,
      };
    }
    if (managed.instance.status === "disabled") {
      resolve();
      return {
        ok: false,
        error: {
          code: "DISABLED",
          message: "Plugin is disabled due to repeated crashes",
        },
        executionTimeMs: Date.now() - startTime,
      };
    }

    managed.instance.status = "executing";

    try {
      const { runSandboxed } = await initializeQuickJs();
      const options = this.createSandboxOptions(managed);

      // Build execution code
      const executionCode = `
        import { Commune } from 'commune-api';

        ${managed.pluginCode}

        // Call the handler if it exists
        const handler = globalThis['${handlerName}'] || (typeof ${handlerName} !== 'undefined' ? ${handlerName} : undefined);
        let __result;
        if (typeof handler === 'function') {
          __result = await handler(...${JSON.stringify(args)});
        } else {
          __result = { error: 'Handler not found: ${handlerName}' };
        }
        export default __result;
      `;

      const result = await runSandboxed(async ({ evalCode }) => {
        return evalCode(executionCode);
      }, options);

      const executionTimeMs = Date.now() - startTime;

      managed.instance.status = "ready";
      managed.instance.lastExecutedAt = new Date();
      managed.instance.executionCount++;

      // Reset crash count on successful execution
      if (result.ok) {
        managed.instance.crashCount = 0;
      }

      return {
        ok: result.ok,
        data: result.ok ? result.data : undefined,
        error: result.ok
          ? undefined
          : {
              code: "EXECUTION_ERROR",
              message: result.error?.message || "Execution failed",
            },
        executionTimeMs,
      };
    } catch (error) {
      const executionTimeMs = Date.now() - startTime;

      // Check for timeout
      if (executionTimeMs >= this.config.cpuTimeLimitMs - 100) {
        managed.instance.status = "ready";
        managed.instance.errorCount++;
        return {
          ok: false,
          error: {
            code: "TIMEOUT",
            message: `Execution exceeded ${this.config.cpuTimeLimitMs}ms limit`,
          },
          executionTimeMs,
        };
      }

      // Handle crash
      await this.handleCrash(managed, error);

      return {
        ok: false,
        error: {
          code: "EXECUTION_ERROR",
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        },
        executionTimeMs,
      };
    } finally {
      resolve();
    }
  }

  /**
   * Execute arbitrary code in the plugin sandbox (for testing/debugging).
   * Concurrent calls for the same isolate are queued.
   */
  async evalCode(
    installedPluginId: string,
    code: string,
  ): Promise<ExecutionResult> {
    const startTime = Date.now();

    const managed = this.isolates.get(installedPluginId);
    if (!managed) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Isolate not found" },
        executionTimeMs: 0,
      };
    }

    if (
      managed.instance.status === "disposed" ||
      managed.instance.status === "disabled"
    ) {
      return {
        ok: false,
        error: {
          code: "EXECUTION_ERROR",
          message: `Isolate status: ${managed.instance.status}`,
        },
        executionTimeMs: 0,
      };
    }

    // Queue behind any in-flight execution for this isolate
    const prev =
      this.executionQueues.get(installedPluginId) ?? Promise.resolve();
    let resolve!: () => void;
    const gate = new Promise<void>((r) => {
      resolve = r;
    });
    this.executionQueues.set(installedPluginId, gate);

    try {
      const queueTimeoutMs = this.config.cpuTimeLimitMs * 2;
      await Promise.race([
        prev,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("queue timeout")), queueTimeoutMs),
        ),
      ]);
    } catch {
      resolve();
      return {
        ok: false,
        error: {
          code: "TIMEOUT",
          message: "Execution queue timeout — previous handler took too long",
        },
        executionTimeMs: Date.now() - startTime,
      };
    }

    // Re-check status after waiting
    if (
      managed.instance.status === "disposed" ||
      managed.instance.status === "disabled"
    ) {
      resolve();
      return {
        ok: false,
        error: {
          code: "EXECUTION_ERROR",
          message: `Isolate status: ${managed.instance.status}`,
        },
        executionTimeMs: Date.now() - startTime,
      };
    }

    managed.instance.status = "executing";

    try {
      const { runSandboxed } = await initializeQuickJs();
      const options = this.createSandboxOptions(managed);

      const result = await runSandboxed(async ({ evalCode }) => {
        const wrappedCode = `
          import { Commune } from 'commune-api';
          ${code}
        `;
        return evalCode(wrappedCode);
      }, options);

      const executionTimeMs = Date.now() - startTime;

      managed.instance.status = "ready";
      managed.instance.lastExecutedAt = new Date();
      managed.instance.executionCount++;

      return {
        ok: result.ok,
        data: result.ok ? result.data : undefined,
        error: result.ok
          ? undefined
          : {
              code: "EXECUTION_ERROR",
              message: result.error?.message || "Execution failed",
            },
        executionTimeMs,
      };
    } catch (error) {
      const executionTimeMs = Date.now() - startTime;
      managed.instance.status = "ready";
      managed.instance.errorCount++;

      return {
        ok: false,
        error: {
          code: "EXECUTION_ERROR",
          message: error instanceof Error ? error.message : String(error),
        },
        executionTimeMs,
      };
    } finally {
      resolve();
    }
  }

  /**
   * Run plugin code once with Commune API to trigger side-effect registrations
   * (commands, panels, event handlers). Called after createIsolate succeeds.
   */
  async executeInit(installedPluginId: string): Promise<void> {
    const managed = this.isolates.get(installedPluginId);
    if (!managed) throw new Error("Isolate not found");

    const { runSandboxed } = await initializeQuickJs();
    const options = this.createSandboxOptions(managed);

    const initCode = `
      import { Commune } from 'commune-api';
      ${managed.pluginCode}
      export default 'init-ok';
    `;

    await runSandboxed(async ({ evalCode }) => {
      return evalCode(initCode);
    }, options);
  }

  /**
   * Handle isolate crash - attempt restart if under threshold
   */
  private async handleCrash(
    managed: ManagedIsolate,
    error: unknown,
  ): Promise<void> {
    managed.instance.status = "crashed";
    managed.instance.errorCount++;
    managed.instance.crashCount++;

    console.error(
      `[IsolateManager] Plugin ${managed.instance.pluginId} crashed (${managed.instance.crashCount}/${this.config.maxRestartAttempts}):`,
      error instanceof Error ? error.message : error,
    );

    // Disable if too many crashes
    if (managed.instance.crashCount >= this.config.maxRestartAttempts) {
      managed.instance.status = "disabled";
      console.error(
        `[IsolateManager] Plugin ${managed.instance.pluginId} disabled due to repeated crashes`,
      );
      return;
    }

    // Schedule restart
    setTimeout(() => {
      if (managed.instance.status === "crashed") {
        managed.instance.status = "ready";
        console.log(
          `[IsolateManager] Plugin ${managed.instance.pluginId} restarted`,
        );
      }
    }, this.config.restartDelayMs);
  }

  /**
   * Dispose an isolate and clean up resources
   */
  async disposeIsolate(installedPluginId: string): Promise<void> {
    const managed = this.isolates.get(installedPluginId);
    if (!managed) return;

    managed.instance.status = "disposed";
    managed.eventHandlers.clear();
    managed.commands.clear();
    managed.panels.clear();
    showPanelTimestamps.delete(installedPluginId);
    this.executionQueues.delete(installedPluginId);

    this.isolates.delete(installedPluginId);

    console.log(
      `[IsolateManager] Disposed isolate for ${managed.instance.pluginId}`,
    );
  }

  /**
   * Restart an isolate (dispose and recreate)
   */
  async restartIsolate(
    installedPluginId: string,
  ): Promise<IsolateResult<IsolateInstance>> {
    const managed = this.isolates.get(installedPluginId);
    if (!managed) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Isolate not found" },
      };
    }

    const { pluginCode, storageCallbacks, instance } = managed;

    // Dispose old isolate
    await this.disposeIsolate(installedPluginId);

    // Create new isolate
    return this.createIsolate(
      installedPluginId,
      instance.pluginId,
      instance.serverId,
      pluginCode,
      instance.permissions,
      storageCallbacks || {
        get: async () => null,
        set: async () => {},
        delete: async () => {},
        listKeys: async () => [],
      },
    );
  }

  /**
   * Get status of an isolate
   */
  getIsolateStatus(installedPluginId: string): IsolateInstance | undefined {
    return this.isolates.get(installedPluginId)?.instance;
  }

  /**
   * Get all active isolates
   */
  getAllIsolates(): IsolateInstance[] {
    return Array.from(this.isolates.values()).map((m) => m.instance);
  }

  /**
   * Get registered commands for a specific isolate (F021f)
   */
  getCommands(installedPluginId: string): PluginCommandRegistration[] {
    const managed = this.isolates.get(installedPluginId);
    if (
      !managed ||
      managed.instance.status === "disposed" ||
      managed.instance.status === "disabled"
    ) {
      return [];
    }
    return Array.from(managed.commands.values());
  }

  /**
   * Get registered panels for a specific isolate (F021f)
   */
  getPanels(installedPluginId: string): PluginPanelRegistration[] {
    const managed = this.isolates.get(installedPluginId);
    if (
      !managed ||
      managed.instance.status === "disposed" ||
      managed.instance.status === "disabled"
    ) {
      return [];
    }
    return Array.from(managed.panels.values());
  }

  /**
   * Get all commands for a server across all active plugins (F021f)
   */
  getCommandsForServer(
    serverId: string,
  ): Array<
    PluginCommandRegistration & { installedPluginId: string; pluginId: string }
  > {
    const commands: Array<
      PluginCommandRegistration & {
        installedPluginId: string;
        pluginId: string;
      }
    > = [];

    for (const [installedPluginId, managed] of this.isolates) {
      if (managed.instance.serverId !== serverId) continue;
      if (
        managed.instance.status === "disposed" ||
        managed.instance.status === "disabled"
      )
        continue;

      for (const command of managed.commands.values()) {
        commands.push({
          ...command,
          installedPluginId,
          pluginId: managed.instance.pluginId,
        });
      }
    }

    return commands;
  }

  /**
   * Get all panels for a server across all active plugins (F021f)
   */
  getPanelsForServer(
    serverId: string,
  ): Array<
    PluginPanelRegistration & { installedPluginId: string; pluginId: string }
  > {
    const panels: Array<
      PluginPanelRegistration & { installedPluginId: string; pluginId: string }
    > = [];

    for (const [installedPluginId, managed] of this.isolates) {
      if (managed.instance.serverId !== serverId) continue;
      if (
        managed.instance.status === "disposed" ||
        managed.instance.status === "disabled"
      )
        continue;

      for (const panel of managed.panels.values()) {
        panels.push({
          ...panel,
          installedPluginId,
          pluginId: managed.instance.pluginId,
        });
      }
    }

    return panels;
  }

  /**
   * Execute a command handler (F021f)
   */
  async executeCommand(
    installedPluginId: string,
    commandName: string,
    args: Record<string, unknown>,
  ): Promise<ExecutionResult> {
    const managed = this.isolates.get(installedPluginId);
    if (!managed) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Isolate not found" },
        executionTimeMs: 0,
      };
    }

    const command = managed.commands.get(commandName);
    if (!command) {
      return {
        ok: false,
        error: {
          code: "NOT_FOUND",
          message: `Command '${commandName}' not found`,
        },
        executionTimeMs: 0,
      };
    }

    // Execute the handler function
    return this.executeHandler(installedPluginId, command.handler, [args]);
  }

  /**
   * Render a panel and return HTML content (F021f)
   */
  async renderPanel(
    installedPluginId: string,
    panelId: string,
    data?: Record<string, unknown>,
  ): Promise<ExecutionResult<string>> {
    const managed = this.isolates.get(installedPluginId);
    if (!managed) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Isolate not found" },
        executionTimeMs: 0,
      };
    }

    const panel = managed.panels.get(panelId);
    if (!panel) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: `Panel '${panelId}' not found` },
        executionTimeMs: 0,
      };
    }

    // Execute the render function - it should return an HTML string
    const result = await this.executeHandler(
      installedPluginId,
      panel.render,
      data ? [data] : [],
    );

    if (result.ok && typeof result.data === "string") {
      return {
        ...result,
        data: result.data,
      };
    } else if (result.ok) {
      return {
        ok: false,
        error: {
          code: "EXECUTION_ERROR",
          message: "Panel render function must return a string",
        },
        executionTimeMs: result.executionTimeMs,
      };
    }

    return result as ExecutionResult<string>;
  }

  /**
   * Execute a panel action handler and return updated HTML (F021f panel actions)
   */
  async executePanelAction(
    installedPluginId: string,
    panelId: string,
    action: string,
    data: Record<string, string>,
  ): Promise<ExecutionResult<string>> {
    const managed = this.isolates.get(installedPluginId);
    if (!managed) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Isolate not found" },
        executionTimeMs: 0,
      };
    }

    const panel = managed.panels.get(panelId);
    if (!panel) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: `Panel '${panelId}' not found` },
        executionTimeMs: 0,
      };
    }

    // If panel has an action handler, call it
    if (panel.actionHandler) {
      const result = await this.executeHandler(
        installedPluginId,
        panel.actionHandler,
        [action, data],
      );

      if (!result.ok) {
        return result as ExecutionResult<string>;
      }

      // If handler returned a string, use it as HTML directly
      if (typeof result.data === "string") {
        return { ...result, data: result.data };
      }

      // Otherwise, re-render the panel for updated content
      return this.renderPanel(installedPluginId, panelId);
    }

    // No action handler — graceful degradation: just re-render
    return this.renderPanel(installedPluginId, panelId);
  }

  /**
   * Broadcast a show_panel event via Redis pub/sub.
   * Used by both the sandbox callback and the REST endpoint.
   */
  async showPanel(
    installedPluginId: string,
    panelId: string,
    data?: Record<string, unknown>,
  ): Promise<
    { ok: true } | { ok: false; error: { code: string; message: string } }
  > {
    const managed = this.isolates.get(installedPluginId);
    if (
      !managed ||
      managed.instance.status === "disposed" ||
      managed.instance.status === "disabled"
    ) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Isolate not found" },
      };
    }

    // Validate panel exists
    const panel = managed.panels.get(panelId);
    if (!panel) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: `Panel '${panelId}' not found` },
      };
    }

    // Rate limit: max 30 calls per 60 seconds per plugin
    const now = Date.now();
    const timestamps = showPanelTimestamps.get(installedPluginId) || [];
    const recent = timestamps.filter((t) => now - t < SHOW_PANEL_WINDOW_MS);
    if (recent.length >= SHOW_PANEL_MAX_CALLS) {
      console.warn(
        `[Plugin:${managed.instance.pluginId}] showPanel rate limited (${SHOW_PANEL_MAX_CALLS}/${SHOW_PANEL_WINDOW_MS}ms)`,
      );
      return {
        ok: false,
        error: {
          code: "RATE_LIMITED",
          message: `Rate limited: max ${SHOW_PANEL_MAX_CALLS} calls per ${SHOW_PANEL_WINDOW_MS / 1000}s`,
        },
      };
    }
    recent.push(now);
    showPanelTimestamps.set(installedPluginId, recent);

    // Publish plugin:show_panel event to Redis
    const redis = getRedis();
    const event: Record<string, unknown> = {
      type: "plugin:show_panel",
      serverId: managed.instance.serverId,
      pluginId: managed.instance.pluginId,
      installedPluginId: managed.instance.id,
      panelId: panel.id,
      position: panel.position,
      title: panel.title,
    };
    if (data) {
      event.data = data;
    }
    await redis.publish(
      `server:${managed.instance.serverId}:messages`,
      JSON.stringify(event),
    );

    console.log(
      `[Plugin:${managed.instance.pluginId}] showPanel broadcast: ${panelId}`,
    );
    return { ok: true };
  }

  /**
   * Dispose all isolates (for shutdown)
   */
  async disposeAll(): Promise<void> {
    const ids = Array.from(this.isolates.keys());
    for (const id of ids) {
      await this.disposeIsolate(id);
    }
    console.log(`[IsolateManager] Disposed all ${ids.length} isolates`);
  }

  /**
   * Get configuration
   */
  getConfig(): Readonly<IsolateConfig> {
    return { ...this.config };
  }
}

// Export singleton instance
let isolateManagerInstance: IsolateManager | null = null;

export function getIsolateManager(
  config?: Partial<IsolateConfig>,
): IsolateManager {
  if (!isolateManagerInstance) {
    isolateManagerInstance = new IsolateManager(config);
  }
  return isolateManagerInstance;
}

export function resetIsolateManager(): void {
  if (isolateManagerInstance) {
    isolateManagerInstance.disposeAll().catch(console.error);
    isolateManagerInstance = null;
  }
}
