import { describe, it, expect, vi } from "vitest";
import {
  resolveConfig,
  getChannelConfig,
  getAccountConfig,
  checkServerPolicy,
  checkDmPolicy,
  type CommuneChannelConfig,
} from "../src/config.js";
import type { PluginAPI, OpenClawConfig } from "../src/types/plugin-sdk.js";

function mockApi(cfg: Record<string, unknown> = {}): PluginAPI {
  return {
    id: "commune",
    config: cfg,
    runtime: { channel: {} },
    registerChannel: vi.fn(),
    registerTool: vi.fn(),
    registerService: vi.fn(),
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
  };
}

// ─── resolveConfig ──────────────────────────────────────────────────

describe("resolveConfig", () => {
  it("should apply defaults when no config is provided", () => {
    const cfg: OpenClawConfig = {};
    const config = resolveConfig(cfg);

    expect(config.baseUrl).toBe("");
    expect(config.enableArtifacts).toBe(true);
    expect(config.enableEffects).toBe(true);
    expect(config.enableVoice).toBe(false);
    expect(config.enableGenui).toBe(true);
  });

  it("should use provided values over defaults", () => {
    const cfg: OpenClawConfig = {
      plugins: {
        entries: {
          commune: {
            config: {
              baseUrl: "https://commune.example.com",
              enableArtifacts: false,
              enableVoice: true,
            },
          },
        },
      },
    };
    const config = resolveConfig(cfg);

    expect(config.baseUrl).toBe("https://commune.example.com");
    expect(config.enableArtifacts).toBe(false);
    expect(config.enableEffects).toBe(true);
    expect(config.enableVoice).toBe(true);
    expect(config.enableGenui).toBe(true);
  });
});

// ─── getChannelConfig ───────────────────────────────────────────────

describe("getChannelConfig", () => {
  it("should return safe defaults when no config exists", () => {
    const cfg: OpenClawConfig = {};
    const config = getChannelConfig(cfg);

    expect(config.serverPolicy).toBe("allowlist");
    expect(config.accounts).toEqual({});
    expect(config.servers).toEqual({});
    expect(config.dm.policy).toBe("disabled");
  });
});

// ─── getAccountConfig ───────────────────────────────────────────────

describe("getAccountConfig", () => {
  it("should return the account config for a valid ID", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {
            main: {
              token: "cmc_test",
              baseUrl: "https://c.example.com",
              enabled: true,
            },
          },
          serverPolicy: "open",
          servers: {},
          dm: { policy: "disabled" },
        },
      },
    });

    const account = getAccountConfig(api, "main");
    expect(account.token).toBe("cmc_test");
    expect(account.baseUrl).toBe("https://c.example.com");
    expect(account.enabled).toBe(true);
  });

  it("should throw for a missing account ID", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "open",
          servers: {},
          dm: { policy: "disabled" },
        },
      },
    });

    expect(() => getAccountConfig(api, "missing")).toThrow(
      'Commune account "missing" not found',
    );
  });
});

// ─── checkServerPolicy ──────────────────────────────────────────────

describe("checkServerPolicy", () => {
  const baseConfig: CommuneChannelConfig = {
    accounts: {},
    serverPolicy: "allowlist",
    servers: {
      "server-1": {
        requireMention: false,
        users: ["alice", "bob"],
        channels: {
          "chan-a": { allow: true },
          "chan-b": { allow: false },
        },
      },
    },
    dm: { policy: "disabled" },
  };

  it("should allow everything with open policy", () => {
    const config = { ...baseConfig, serverPolicy: "open" as const };
    expect(checkServerPolicy(config, "any-server")).toBe(true);
    expect(checkServerPolicy(config, "any-server", "any-channel")).toBe(true);
  });

  it("should deny unknown servers in allowlist mode", () => {
    expect(checkServerPolicy(baseConfig, "unknown-server")).toBe(false);
  });

  it("should deny known servers without channelId when channel rules exist", () => {
    // When the server has channel-level rules and no channelId is provided,
    // the policy cannot verify the channel is allowed, so it denies.
    expect(checkServerPolicy(baseConfig, "server-1")).toBe(false);
  });

  it("should allow known servers without channel rules", () => {
    const configNoChannelRules: CommuneChannelConfig = {
      ...baseConfig,
      servers: {
        "server-1": {
          requireMention: false,
          users: ["alice", "bob"],
          channels: {},
        },
      },
    };
    expect(checkServerPolicy(configNoChannelRules, "server-1")).toBe(true);
  });

  it("should respect channel allow flag", () => {
    expect(checkServerPolicy(baseConfig, "server-1", "chan-a")).toBe(true);
    expect(checkServerPolicy(baseConfig, "server-1", "chan-b")).toBe(false);
  });

  it("should deny channels not explicitly listed when channel rules exist", () => {
    // When channel-level rules are configured for the server, unlisted channels are denied.
    expect(checkServerPolicy(baseConfig, "server-1", "chan-c")).toBe(false);
  });

  it("should check user allowlist when users are configured and no channel rules", () => {
    const configNoChannelRules: CommuneChannelConfig = {
      ...baseConfig,
      servers: {
        "server-1": {
          requireMention: false,
          users: ["alice", "bob"],
          channels: {},
        },
      },
    };
    expect(
      checkServerPolicy(configNoChannelRules, "server-1", undefined, "alice"),
    ).toBe(true);
    expect(
      checkServerPolicy(configNoChannelRules, "server-1", undefined, "eve"),
    ).toBe(false);
  });
});

// ─── checkDmPolicy ──────────────────────────────────────────────────

describe("checkDmPolicy", () => {
  it("should allow all users with open policy", () => {
    const config: CommuneChannelConfig = {
      accounts: {},
      serverPolicy: "allowlist",
      servers: {},
      dm: { policy: "open" },
    };
    expect(checkDmPolicy(config, "anyone")).toBe(true);
  });

  it("should deny all users with disabled policy", () => {
    const config: CommuneChannelConfig = {
      accounts: {},
      serverPolicy: "allowlist",
      servers: {},
      dm: { policy: "disabled" },
    };
    expect(checkDmPolicy(config, "anyone")).toBe(false);
  });

  it("should check allowFrom list with allowlist policy", () => {
    const config: CommuneChannelConfig = {
      accounts: {},
      serverPolicy: "allowlist",
      servers: {},
      dm: { policy: "allowlist", allowFrom: ["alice", "bob"] },
    };
    expect(checkDmPolicy(config, "alice")).toBe(true);
    expect(checkDmPolicy(config, "eve")).toBe(false);
  });

  it("should deny when allowFrom is missing with allowlist policy", () => {
    const config: CommuneChannelConfig = {
      accounts: {},
      serverPolicy: "allowlist",
      servers: {},
      dm: { policy: "allowlist" },
    };
    expect(checkDmPolicy(config, "anyone")).toBe(false);
  });

  it("should check server user lists with pairing policy", () => {
    const config: CommuneChannelConfig = {
      accounts: {},
      serverPolicy: "allowlist",
      servers: {
        "server-1": {
          requireMention: false,
          users: ["alice"],
          channels: {},
        },
      },
      dm: { policy: "pairing" },
    };
    expect(checkDmPolicy(config, "alice")).toBe(true);
    expect(checkDmPolicy(config, "eve")).toBe(false);
  });
});
