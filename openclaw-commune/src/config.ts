/**
 * Config resolution and validation for the Commune channel plugin.
 */
import type { PluginAPI, AccountConfig } from "./types/plugin-sdk.js";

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
}

// ─── Plugin Config (under plugins.entries.commune.config) ────────────

export interface CommunePluginConfig {
  baseUrl: string;
  enableArtifacts: boolean;
  enableEffects: boolean;
  enableVoice: boolean;
  enableGenui: boolean;
}

const PLUGIN_DEFAULTS: Omit<CommunePluginConfig, "baseUrl"> = {
  enableArtifacts: true,
  enableEffects: true,
  enableVoice: false,
  enableGenui: true,
};

// ─── Exports ─────────────────────────────────────────────────────────

/**
 * Resolve the plugin-level config, applying defaults for missing fields.
 */
export function resolveConfig(api: PluginAPI): CommunePluginConfig {
  const raw = api.getConfig<Partial<CommunePluginConfig>>(
    "plugins.entries.commune.config",
  );

  return {
    baseUrl: raw?.baseUrl ?? "",
    enableArtifacts: raw?.enableArtifacts ?? PLUGIN_DEFAULTS.enableArtifacts,
    enableEffects: raw?.enableEffects ?? PLUGIN_DEFAULTS.enableEffects,
    enableVoice: raw?.enableVoice ?? PLUGIN_DEFAULTS.enableVoice,
    enableGenui: raw?.enableGenui ?? PLUGIN_DEFAULTS.enableGenui,
  };
}

/**
 * Read the full channel config (accounts, server policy, DM policy, etc.).
 */
export function getChannelConfig(api: PluginAPI): CommuneChannelConfig {
  const raw = api.getConfig<CommuneChannelConfig>("channels.commune");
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
  };
}

/**
 * Retrieve a single account config by ID.
 * Throws if account is not found.
 */
export function getAccountConfig(
  api: PluginAPI,
  accountId: string,
): AccountConfig {
  const channelConfig = getChannelConfig(api);
  const account = channelConfig.accounts[accountId];
  if (!account) {
    throw new Error(`Commune account "${accountId}" not found in config`);
  }
  return account;
}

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

  // If a channel is specified, check channel allowlist
  if (channelId) {
    const channelEntry = serverEntry.channels[channelId];
    // If channel rules exist, respect the allow flag
    if (channelEntry !== undefined) {
      return channelEntry.allow;
    }
    // No channel-specific rule: allowed by default within an allowed server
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
