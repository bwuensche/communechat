// Sandbox types for F021d - V8 Isolate Sandbox (using QuickJS WebAssembly)

import type { PluginPermissionKey } from "@commune/types";

/**
 * Configuration for isolate resource limits
 */
export interface IsolateConfig {
  /** Maximum memory allocation in bytes (default: 128MB) */
  memoryLimitBytes: number;
  /** Maximum CPU time per handler execution in milliseconds (default: 5000ms) */
  cpuTimeLimitMs: number;
  /** Maximum overall execution time including async operations (default: 30000ms) */
  maxExecutionTimeMs: number;
  /** Maximum stack size in bytes (default: 1MB) */
  maxStackSizeBytes: number;
  /** Maximum code size in bytes (default: 5MB) */
  maxCodeSizeBytes: number;
  /** Maximum restart attempts before disabling plugin (default: 3) */
  maxRestartAttempts: number;
  /** Delay between restart attempts in ms (default: 1000ms) */
  restartDelayMs: number;
}

/**
 * Default isolate configuration
 */
export const DEFAULT_ISOLATE_CONFIG: IsolateConfig = {
  memoryLimitBytes: 128 * 1024 * 1024, // 128MB
  cpuTimeLimitMs: 5000, // 5 seconds
  maxExecutionTimeMs: 30000, // 30 seconds
  maxStackSizeBytes: 1024 * 1024, // 1MB
  maxCodeSizeBytes: 5 * 1024 * 1024, // 5MB
  maxRestartAttempts: 3,
  restartDelayMs: 1000,
};

/**
 * Status of an isolate instance
 */
export type IsolateStatus =
  | "initializing"
  | "ready"
  | "executing"
  | "crashed"
  | "disposed"
  | "disabled";

/**
 * Runtime state of a managed isolate
 */
export interface IsolateInstance {
  /** Unique identifier (installedPluginId) */
  id: string;
  /** Plugin ID from registry */
  pluginId: string;
  /** Server where plugin is installed */
  serverId: string;
  /** Current status */
  status: IsolateStatus;
  /** When isolate was created */
  createdAt: Date;
  /** Last successful execution timestamp */
  lastExecutedAt: Date | null;
  /** Total handler executions */
  executionCount: number;
  /** Total errors encountered */
  errorCount: number;
  /** Consecutive crash count (resets on successful execution) */
  crashCount: number;
  /** Plugin permissions for API access control */
  permissions: PluginPermissionKey[];
}

/**
 * Error codes for isolate operations
 */
export type IsolateErrorCode =
  | "TIMEOUT"
  | "MEMORY_EXCEEDED"
  | "EXECUTION_ERROR"
  | "LOAD_ERROR"
  | "PERMISSION_DENIED"
  | "PLUGIN_CRASHED"
  | "DISPOSED"
  | "NOT_FOUND"
  | "DISABLED"
  | "INITIALIZATION_FAILED"
  | "INVALID_INPUT";

/**
 * Error returned from isolate operations
 */
export interface IsolateError {
  code: IsolateErrorCode;
  message: string;
  stack?: string;
  details?: unknown;
}

/**
 * Result type for isolate operations
 */
export type IsolateResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: IsolateError };

/**
 * Result of code execution in isolate
 */
export interface ExecutionResult<T = unknown> {
  /** Whether execution succeeded */
  ok: boolean;
  /** Return value if successful */
  data?: T;
  /** Error if failed */
  error?: IsolateError;
  /** Execution time in milliseconds */
  executionTimeMs: number;
}

/**
 * Plugin loader error codes
 */
export type PluginLoadErrorCode =
  | "FETCH_ERROR"
  | "INVALID_URL"
  | "TIMEOUT"
  | "INVALID_CODE"
  | "TOO_LARGE"
  | "NETWORK_ERROR";

/**
 * Error from plugin loading
 */
export interface PluginLoadError {
  code: PluginLoadErrorCode;
  message: string;
  statusCode?: number;
}

/**
 * Result of loading plugin code
 */
export type PluginLoadResult =
  | { ok: true; value: LoadedPlugin }
  | { ok: false; error: PluginLoadError };

/**
 * Successfully loaded plugin code
 */
export interface LoadedPlugin {
  /** Plugin source code */
  code: string;
  /** URL it was loaded from */
  entryPoint: string;
  /** When code was fetched */
  fetchedAt: Date;
  /** SHA-256 hash of code for caching */
  contentHash: string;
  /** Size in bytes */
  sizeBytes: number;
}

/**
 * API exposed to sandbox via Commune global
 */
export interface SandboxPluginAPI {
  /** Key-value storage (requires useStorage permission) */
  storage: {
    get(key: string): Promise<unknown | null>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    listKeys(prefix?: string): Promise<string[]>;
  };

  /** Safe console replacement */
  log: {
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
    debug(...args: unknown[]): void;
  };

  /** Read-only plugin context */
  context: {
    readonly pluginId: string;
    readonly serverId: string;
    readonly installedPluginId: string;
  };
}

/**
 * Handler registration for plugin events (F021e preparation)
 */
export interface PluginEventHandler {
  event: string;
  handler: string; // Function name in plugin
}

/**
 * Command registration for plugin commands (F021f preparation)
 */
export interface PluginCommandRegistration {
  name: string;
  description: string;
  options?: Array<{
    name: string;
    description: string;
    type: "string" | "number" | "boolean" | "user" | "channel";
    required: boolean;
  }>;
  handler: string; // Function name in plugin
}

/**
 * Panel registration for plugin UI (F021f preparation)
 */
export interface PluginPanelRegistration {
  id: string;
  title: string;
  icon?: string;
  position: "sidebar" | "modal" | "channel-header";
  render: string; // Function name in plugin
  actionHandler?: string; // Function name for action handler in plugin
}
