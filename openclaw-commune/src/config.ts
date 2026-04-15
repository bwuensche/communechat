/**
 * Config resolution and validation for the Commune channel plugin.
 *
 * Exports the ChannelConfigAdapter and supporting policy-check utilities.
 */
import type {
  PluginAPI,
  OpenClawConfig,
  ChannelConfigAdapter,
  ChannelAccountSnapshot,
  AccountConfig,
  ChannelConfigRuntimeParseResult,
  ChannelConfigSchema,
} from "./types/plugin-sdk.js";

// ─── Channel Config (under channels.commune) ────────────────────────

export interface CommuneChannelConfig {
  accounts: Record<string, AccountConfig>;
  serverPolicy: "allowlist" | "open";
  servers: Record<
    string,
    {
      requireMention: boolean;
      users: string[];
      channels: Record<string, { allow: boolean; systemPrompt?: string }>;
    }
  >;
  dm: {
    policy: "pairing" | "allowlist" | "open" | "disabled";
    allowFrom?: string[];
  };
  sessionMode?: "channel" | "server" | "global";
  /**
   * Outbound rate-limit tuning for the per-account token bucket (F061).
   * Defaults: sustainedPerSecond=10, burst=20, maxQueue=100.
   */
  rateLimit?: {
    outbound?: {
      sustainedPerSecond?: number;
      burst?: number;
      maxQueue?: number;
    };
  };
}

// ─── Plugin Config (under plugins.entries.commune.config) ────────────

export interface CommunePluginConfig {
  baseUrl: string;
  enableArtifacts: boolean;
  enableEffects: boolean;
  enableVoice: boolean;
  enableGenui: boolean;
  /**
   * F063: opt-in support for bot agents editing existing artifacts via the
   * `commune_update_artifact` tool. Default off — operators must also grant
   * the bot's role the `EDIT_ARTIFACTS` permission on the server. When
   * enabled, a one-time warn log fires on tool registration as a reminder.
   */
  enableArtifactEditing: boolean;
}

const PLUGIN_DEFAULTS: Omit<CommunePluginConfig, "baseUrl"> = {
  enableArtifacts: true,
  enableEffects: true,
  enableVoice: false,
  enableGenui: true,
  enableArtifactEditing: false,
};

// ─── Resolved Account ───────────────────────────────────────────────

export interface ResolvedCommuneAccount {
  accountId: string;
  name?: string;
  token: string;
  baseUrl: string;
  enabled: boolean;
  config: CommuneChannelConfig;
}

// ─── Helpers ─────────────────────────────────────────────────────────

function getAt(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/**
 * Read the full channel config (accounts, server policy, DM policy, etc.).
 *
 * Accepts either a raw OpenClawConfig or a PluginAPI (for backward compat).
 * When a PluginAPI is passed, reads from api.config.
 */
export function getChannelConfig(
  cfgOrApi: OpenClawConfig | PluginAPI,
): CommuneChannelConfig {
  // If it looks like a PluginAPI (has .config and .logger), use .config
  const cfg: OpenClawConfig =
    "logger" in cfgOrApi && "config" in cfgOrApi
      ? (cfgOrApi as PluginAPI).config
      : (cfgOrApi as OpenClawConfig);

  const raw = getAt(cfg, "channels.commune") as
    | CommuneChannelConfig
    | undefined;
  if (!raw) {
    return {
      accounts: {},
      serverPolicy: "allowlist",
      servers: {},
      dm: { policy: "disabled" },
    };
  }
  return {
    accounts: raw.accounts ?? {},
    serverPolicy: raw.serverPolicy ?? "allowlist",
    servers: raw.servers ?? {},
    dm: raw.dm ?? { policy: "disabled" },
    sessionMode: raw.sessionMode,
    rateLimit: raw.rateLimit,
  };
}

/**
 * Resolve the plugin-level config, applying defaults for missing fields.
 */
export function resolveConfig(cfg: OpenClawConfig): CommunePluginConfig {
  const raw = getAt(cfg, "plugins.entries.commune.config") as
    | Partial<CommunePluginConfig>
    | undefined;

  return {
    baseUrl: raw?.baseUrl ?? process.env.COMMUNE_BASE_URL ?? "",
    enableArtifacts: raw?.enableArtifacts ?? PLUGIN_DEFAULTS.enableArtifacts,
    enableEffects: raw?.enableEffects ?? PLUGIN_DEFAULTS.enableEffects,
    enableVoice: raw?.enableVoice ?? PLUGIN_DEFAULTS.enableVoice,
    enableGenui: raw?.enableGenui ?? PLUGIN_DEFAULTS.enableGenui,
    enableArtifactEditing:
      raw?.enableArtifactEditing ?? PLUGIN_DEFAULTS.enableArtifactEditing,
  };
}

// ─── Config Adapter ──────────────────────────────────────────────────

const DEFAULT_ACCOUNT_ID = "default";

export const communeConfigAdapter: ChannelConfigAdapter<ResolvedCommuneAccount> =
  {
    listAccountIds(cfg: OpenClawConfig): string[] {
      const channelCfg = getChannelConfig(cfg);
      const ids = Object.keys(channelCfg.accounts);

      // If no accounts configured but env var is set, expose a "default" account
      if (ids.length === 0 && process.env.COMMUNE_BOT_TOKEN) {
        return [DEFAULT_ACCOUNT_ID];
      }

      return ids;
    },

    resolveAccount(
      cfg: OpenClawConfig,
      accountId?: string | null,
    ): ResolvedCommuneAccount {
      const channelCfg = getChannelConfig(cfg);
      const id = accountId ?? DEFAULT_ACCOUNT_ID;
      const raw = channelCfg.accounts[id];

      // Resolve token: explicit config > env var fallback
      const token = raw?.token || process.env.COMMUNE_BOT_TOKEN || "";

      if (!token) {
        throw new Error(
          `Commune account "${id}" has no token configured. ` +
            `Set channels.commune.accounts.${id}.token or COMMUNE_BOT_TOKEN.`,
        );
      }

      // Resolve baseUrl: explicit config > env var > error
      const baseUrl = raw?.baseUrl || process.env.COMMUNE_BASE_URL || "";

      if (!baseUrl) {
        throw new Error(
          `Commune account "${id}" has no baseUrl configured. ` +
            `Set channels.commune.accounts.${id}.baseUrl or COMMUNE_BASE_URL.`,
        );
      }

      return {
        accountId: id,
        name: raw?.name,
        token,
        baseUrl,
        enabled: raw?.enabled ?? true,
        config: channelCfg,
      };
    },

    inspectAccount(
      cfg: OpenClawConfig,
      accountId?: string | null,
    ): {
      accountId: string;
      baseUrl?: string;
      enabled?: boolean;
      hasToken: boolean;
    } {
      const channelCfg = getChannelConfig(cfg);
      const id = accountId ?? DEFAULT_ACCOUNT_ID;
      const raw = channelCfg.accounts[id];

      const hasToken = !!(raw?.token || process.env.COMMUNE_BOT_TOKEN);
      return {
        accountId: id,
        baseUrl: raw?.baseUrl || process.env.COMMUNE_BASE_URL,
        enabled: raw?.enabled ?? true,
        hasToken,
      };
    },

    isConfigured(account: ResolvedCommuneAccount): boolean {
      return !!account.token && account.token.length > 0;
    },

    describeAccount(account: ResolvedCommuneAccount): ChannelAccountSnapshot {
      return {
        accountId: account.accountId,
        name: account.name,
        enabled: account.enabled,
        configured: !!account.token,
        baseUrl: account.baseUrl,
      };
    },
  };

// ─── Policy Checks ──────────────────────────────────────────────────

/**
 * Check whether a message from a given server/channel/user should be processed
 * under the current server policy.
 */
export function checkServerPolicy(
  config: CommuneChannelConfig,
  serverId: string,
  channelId?: string,
  userId?: string,
): boolean {
  // Open policy — allow everything
  if (config.serverPolicy === "open") {
    return true;
  }

  // Allowlist: server must be explicitly configured
  const serverEntry = config.servers[serverId];
  if (!serverEntry) {
    return false;
  }

  // If channel-specific rules are configured for this server, enforce them strictly.
  // When channelId is missing (e.g. message:deleted events) and the server has
  // channel rules defined, deny by default — we cannot verify the channel is allowed.
  const hasChannelRules = Object.keys(serverEntry.channels).length > 0;
  if (channelId) {
    const channelEntry = serverEntry.channels[channelId];
    // If a rule exists for this channel, respect the allow flag
    if (channelEntry !== undefined) {
      return channelEntry.allow;
    }
    // No rule for this specific channel. If the server has other channel rules
    // configured, deny (this channel is not explicitly allowed). If no channel
    // rules exist at all, fall through to user/server-level checks.
    if (hasChannelRules) {
      return false;
    }
  } else if (hasChannelRules) {
    // channelId is absent but the server has channel-level rules.
    // We cannot determine which channel this applies to, so deny.
    return false;
  }

  // If a user is specified, check user allowlist
  if (userId && serverEntry.users.length > 0) {
    return serverEntry.users.includes(userId);
  }

  return true;
}

/**
 * Check whether a DM from a given user should be processed.
 */
export function checkDmPolicy(
  config: CommuneChannelConfig,
  userId: string,
): boolean {
  const { dm } = config;

  switch (dm.policy) {
    case "open":
      return true;
    case "disabled":
      return false;
    case "allowlist":
      return dm.allowFrom?.includes(userId) ?? false;
    case "pairing":
      // Pairing: allow if the user is in any configured server's user list
      return Object.values(config.servers).some((s) =>
        s.users.includes(userId),
      );
    default:
      return false;
  }
}

// ─── Config Schema (runtime validation) ─────────────────────────────

const SERVER_POLICY_VALUES = ["allowlist", "open"] as const;
const DM_POLICY_VALUES = ["pairing", "allowlist", "open", "disabled"] as const;
const SESSION_MODE_VALUES = ["channel", "server", "global"] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validate a raw config value against the CommuneChannelConfig shape.
 * Returns a discriminated result with issues on failure.
 */
export function safeParseCommuneChannelConfig(
  value: unknown,
): ChannelConfigRuntimeParseResult {
  const issues: Array<{ path?: Array<string | number>; message: string }> = [];

  if (!isRecord(value)) {
    return {
      success: false,
      issues: [{ message: "Expected an object" }],
    };
  }

  // ── accounts ──
  if (value.accounts !== undefined) {
    if (!isRecord(value.accounts)) {
      issues.push({ path: ["accounts"], message: "Expected an object" });
    } else {
      for (const [accountId, entry] of Object.entries(value.accounts)) {
        if (!isRecord(entry)) {
          issues.push({
            path: ["accounts", accountId],
            message: "Expected an object",
          });
          continue;
        }
        if (
          typeof entry.token !== "string" ||
          entry.token.trim().length === 0
        ) {
          issues.push({
            path: ["accounts", accountId, "token"],
            message: "Required non-empty string",
          });
        }
        if (
          typeof entry.baseUrl !== "string" ||
          entry.baseUrl.trim().length === 0
        ) {
          issues.push({
            path: ["accounts", accountId, "baseUrl"],
            message: "Required non-empty string",
          });
        }
        if (entry.enabled !== undefined && typeof entry.enabled !== "boolean") {
          issues.push({
            path: ["accounts", accountId, "enabled"],
            message: "Expected boolean",
          });
        }
        if (entry.name !== undefined && typeof entry.name !== "string") {
          issues.push({
            path: ["accounts", accountId, "name"],
            message: "Expected string",
          });
        }
      }
    }
  }

  // ── serverPolicy ──
  if (value.serverPolicy !== undefined) {
    if (
      typeof value.serverPolicy !== "string" ||
      !(SERVER_POLICY_VALUES as readonly string[]).includes(value.serverPolicy)
    ) {
      issues.push({
        path: ["serverPolicy"],
        message: `Must be one of: ${SERVER_POLICY_VALUES.join(", ")}`,
      });
    }
  }

  // ── servers ──
  if (value.servers !== undefined) {
    if (!isRecord(value.servers)) {
      issues.push({ path: ["servers"], message: "Expected an object" });
    } else {
      for (const [serverId, entry] of Object.entries(value.servers)) {
        if (!isRecord(entry)) {
          issues.push({
            path: ["servers", serverId],
            message: "Expected an object",
          });
          continue;
        }
        if (typeof entry.requireMention !== "boolean") {
          issues.push({
            path: ["servers", serverId, "requireMention"],
            message: "Expected boolean",
          });
        }
        if (
          !Array.isArray(entry.users) ||
          !entry.users.every((u: unknown) => typeof u === "string")
        ) {
          issues.push({
            path: ["servers", serverId, "users"],
            message: "Expected an array of strings",
          });
        }
        if (entry.channels !== undefined && !isRecord(entry.channels)) {
          issues.push({
            path: ["servers", serverId, "channels"],
            message: "Expected an object",
          });
        }
      }
    }
  }

  // ── dm ──
  if (value.dm !== undefined) {
    if (!isRecord(value.dm)) {
      issues.push({ path: ["dm"], message: "Expected an object" });
    } else {
      if (
        typeof value.dm.policy !== "string" ||
        !(DM_POLICY_VALUES as readonly string[]).includes(value.dm.policy)
      ) {
        issues.push({
          path: ["dm", "policy"],
          message: `Must be one of: ${DM_POLICY_VALUES.join(", ")}`,
        });
      }
      if (value.dm.allowFrom !== undefined) {
        if (
          !Array.isArray(value.dm.allowFrom) ||
          !value.dm.allowFrom.every((v: unknown) => typeof v === "string")
        ) {
          issues.push({
            path: ["dm", "allowFrom"],
            message: "Expected an array of strings",
          });
        }
      }
    }
  }

  // ── rateLimit.outbound ──
  if (value.rateLimit !== undefined) {
    if (!isRecord(value.rateLimit)) {
      issues.push({ path: ["rateLimit"], message: "Expected an object" });
    } else if (value.rateLimit.outbound !== undefined) {
      if (!isRecord(value.rateLimit.outbound)) {
        issues.push({
          path: ["rateLimit", "outbound"],
          message: "Expected an object",
        });
      } else {
        const ob = value.rateLimit.outbound;
        const numericFields = [
          "sustainedPerSecond",
          "burst",
          "maxQueue",
        ] as const;
        for (const field of numericFields) {
          if (ob[field] !== undefined) {
            const v = ob[field];
            if (
              typeof v !== "number" ||
              !Number.isFinite(v) ||
              !Number.isInteger(v) ||
              v <= 0
            ) {
              issues.push({
                path: ["rateLimit", "outbound", field],
                message: "Expected a positive integer",
              });
            }
          }
        }
      }
    }
  }

  // ── sessionMode ──
  if (value.sessionMode !== undefined) {
    if (
      typeof value.sessionMode !== "string" ||
      !(SESSION_MODE_VALUES as readonly string[]).includes(value.sessionMode)
    ) {
      issues.push({
        path: ["sessionMode"],
        message: `Must be one of: ${SESSION_MODE_VALUES.join(", ")}`,
      });
    }
  }

  if (issues.length > 0) {
    return { success: false, issues };
  }

  // Build normalized config
  const normalized: CommuneChannelConfig = {
    accounts: (value.accounts ?? {}) as Record<string, AccountConfig>,
    serverPolicy:
      (value.serverPolicy as CommuneChannelConfig["serverPolicy"]) ??
      "allowlist",
    servers: (value.servers ?? {}) as CommuneChannelConfig["servers"],
    dm: (value.dm as CommuneChannelConfig["dm"]) ?? { policy: "disabled" },
    sessionMode: value.sessionMode as CommuneChannelConfig["sessionMode"],
    rateLimit: value.rateLimit as CommuneChannelConfig["rateLimit"],
  };

  return { success: true, data: normalized };
}

/**
 * JSON-Schema-style descriptor + runtime safeParse for CommuneChannelConfig.
 */
export const communeConfigSchema: ChannelConfigSchema = {
  schema: {
    type: "object",
    properties: {
      accounts: {
        type: "object",
        additionalProperties: {
          type: "object",
          properties: {
            token: { type: "string" },
            baseUrl: { type: "string" },
            enabled: { type: "boolean" },
            name: { type: "string" },
          },
          required: ["token", "baseUrl"],
        },
      },
      serverPolicy: { type: "string", enum: ["allowlist", "open"] },
      servers: { type: "object" },
      dm: {
        type: "object",
        properties: {
          policy: {
            type: "string",
            enum: ["pairing", "allowlist", "open", "disabled"],
          },
          allowFrom: { type: "array", items: { type: "string" } },
        },
        required: ["policy"],
      },
      sessionMode: { type: "string", enum: ["channel", "server", "global"] },
      rateLimit: {
        type: "object",
        properties: {
          outbound: {
            type: "object",
            properties: {
              sustainedPerSecond: { type: "integer", minimum: 1 },
              burst: { type: "integer", minimum: 1 },
              maxQueue: { type: "integer", minimum: 1 },
            },
          },
        },
      },
    },
  },
  runtime: {
    safeParse: safeParseCommuneChannelConfig,
  },
};

// ─── ACP Binding Summary ────────────────────────────────────────────

import { parseCommuneAcpBindings } from "./acp.js";

/**
 * Summarize ACP bindings configured for the Commune channel.
 */
export function getAcpBindingSummary(cfg: OpenClawConfig): {
  count: number;
  channels: string[];
  agents: string[];
} {
  const bindings = parseCommuneAcpBindings(cfg);
  return {
    count: bindings.length,
    channels: bindings.map((b) => `${b.match.peer.kind}:${b.match.peer.id}`),
    agents: [...new Set(bindings.map((b) => b.agentId))],
  };
}

// ─── Backward-compat: getAccountConfig ──────────────────────────────

/**
 * Retrieve a single account config by ID.
 * Throws if account is not found.
 *
 * @deprecated Use communeConfigAdapter.resolveAccount() instead.
 * Kept for backward compatibility with runtime.ts and gateway.ts.
 */
export function getAccountConfig(
  api: PluginAPI,
  accountId: string,
): AccountConfig {
  const channelCfg = getChannelConfig(api.config);
  const account = channelCfg.accounts[accountId];
  if (!account) {
    throw new Error(`Commune account "${accountId}" not found in config`);
  }
  return account;
}
