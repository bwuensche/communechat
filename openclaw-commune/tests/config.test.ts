import { describe, it, expect, vi } from "vitest";
import {
  resolveConfig,
  getChannelConfig,
  getAccountConfig,
  checkServerPolicy,
  checkDmPolicy,
  safeParseCommuneChannelConfig,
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

// ─── safeParseCommuneChannelConfig ─────────────────────────────────

describe("safeParseCommuneChannelConfig", () => {
  it("should accept a valid minimal config", () => {
    const result = safeParseCommuneChannelConfig({});
    expect(result.success).toBe(true);
  });

  it("should accept a valid full config and normalize defaults", () => {
    const result = safeParseCommuneChannelConfig({
      accounts: {
        main: {
          token: "tok",
          baseUrl: "https://example.com",
          enabled: true,
          name: "Main",
        },
      },
      serverPolicy: "open",
      servers: {
        s1: {
          requireMention: true,
          users: ["alice"],
          channels: { c1: { allow: true } },
        },
      },
      dm: { policy: "allowlist", allowFrom: ["bob"] },
      sessionMode: "server",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data as CommuneChannelConfig;
      expect(data.serverPolicy).toBe("open");
      expect(data.sessionMode).toBe("server");
      expect(data.dm.policy).toBe("allowlist");
      expect(data.dm.allowFrom).toEqual(["bob"]);
    }
  });

  it("should reject invalid serverPolicy", () => {
    const result = safeParseCommuneChannelConfig({ serverPolicy: "invalid" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) => i.path && i.path[0] === "serverPolicy",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["serverPolicy"]);
    }
  });

  it("should reject invalid dm.policy", () => {
    const result = safeParseCommuneChannelConfig({ dm: { policy: "none" } });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) => i.path && i.path[0] === "dm" && i.path[1] === "policy",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["dm", "policy"]);
    }
  });

  it("should reject invalid sessionMode", () => {
    const result = safeParseCommuneChannelConfig({ sessionMode: "per-user" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) => i.path && i.path[0] === "sessionMode",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["sessionMode"]);
    }
  });

  it("should reject non-object input", () => {
    const result = safeParseCommuneChannelConfig("not an object");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues[0].message).toBe("Expected an object");
    }
  });

  it("should reject account missing token", () => {
    const result = safeParseCommuneChannelConfig({
      accounts: {
        accountId: { baseUrl: "https://example.com" },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "accounts" &&
          i.path[1] === "accountId" &&
          i.path[2] === "token",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["accounts", "accountId", "token"]);
    }
  });

  it("should reject account missing baseUrl", () => {
    const result = safeParseCommuneChannelConfig({
      accounts: {
        test: { token: "tok" },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "accounts" &&
          i.path[1] === "test" &&
          i.path[2] === "baseUrl",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["accounts", "test", "baseUrl"]);
    }
  });

  it("should reject account with empty-string token", () => {
    const result = safeParseCommuneChannelConfig({
      accounts: {
        test: { token: "", baseUrl: "https://example.com" },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "accounts" &&
          i.path[1] === "test" &&
          i.path[2] === "token",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["accounts", "test", "token"]);
    }
  });

  it("should reject account with empty-string baseUrl", () => {
    const result = safeParseCommuneChannelConfig({
      accounts: {
        test: { token: "tok", baseUrl: "" },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "accounts" &&
          i.path[1] === "test" &&
          i.path[2] === "baseUrl",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["accounts", "test", "baseUrl"]);
    }
  });

  it("should reject server with requireMention as string", () => {
    const result = safeParseCommuneChannelConfig({
      servers: {
        srv: { requireMention: "yes", users: [], channels: {} },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "servers" &&
          i.path[1] === "srv" &&
          i.path[2] === "requireMention",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["servers", "srv", "requireMention"]);
    }
  });

  it("should reject server with users containing non-strings", () => {
    const result = safeParseCommuneChannelConfig({
      servers: {
        srv: { requireMention: false, users: ["alice", 42], channels: {} },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "servers" &&
          i.path[1] === "srv" &&
          i.path[2] === "users",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["servers", "srv", "users"]);
    }
  });

  it("should reject server with non-array users", () => {
    const result = safeParseCommuneChannelConfig({
      servers: {
        srv: { requireMention: false, users: "alice", channels: {} },
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "servers" &&
          i.path[1] === "srv" &&
          i.path[2] === "users",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["servers", "srv", "users"]);
    }
  });

  it("should report multiple simultaneous errors", () => {
    const result = safeParseCommuneChannelConfig({
      serverPolicy: "invalid",
      dm: { policy: "none" },
      sessionMode: "per-user",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.length).toBeGreaterThanOrEqual(3);
      const paths = result.issues.map((i) => i.path?.[0]);
      expect(paths).toContain("serverPolicy");
      expect(paths).toContain("dm");
      expect(paths).toContain("sessionMode");
    }
  });

  it("should reject null input", () => {
    const result = safeParseCommuneChannelConfig(null);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues[0].message).toBe("Expected an object");
    }
  });

  it("should reject array input", () => {
    const result = safeParseCommuneChannelConfig([]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues[0].message).toBe("Expected an object");
    }
  });

  it("should reject dm.allowFrom with mixed types", () => {
    const result = safeParseCommuneChannelConfig({
      dm: { policy: "allowlist", allowFrom: ["alice", 42] },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) => i.path && i.path[0] === "dm" && i.path[1] === "allowFrom",
      );
      expect(issue).toBeDefined();
      expect(issue!.path).toEqual(["dm", "allowFrom"]);
    }
  });

  // ─── rateLimit.outbound ──

  it("accepts a config with no rateLimit section (defaults applied at use site)", () => {
    const result = safeParseCommuneChannelConfig({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect((result.data as CommuneChannelConfig).rateLimit).toBeUndefined();
    }
  });

  it("accepts a custom rateLimit.outbound config", () => {
    const result = safeParseCommuneChannelConfig({
      rateLimit: {
        outbound: { sustainedPerSecond: 5, burst: 10, maxQueue: 50 },
      },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const data = result.data as CommuneChannelConfig;
      expect(data.rateLimit?.outbound?.sustainedPerSecond).toBe(5);
      expect(data.rateLimit?.outbound?.burst).toBe(10);
      expect(data.rateLimit?.outbound?.maxQueue).toBe(50);
    }
  });

  it("rejects negative rateLimit.outbound.sustainedPerSecond", () => {
    const result = safeParseCommuneChannelConfig({
      rateLimit: { outbound: { sustainedPerSecond: -1 } },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "rateLimit" &&
          i.path[1] === "outbound" &&
          i.path[2] === "sustainedPerSecond",
      );
      expect(issue).toBeDefined();
    }
  });

  it("rejects zero rateLimit.outbound.burst", () => {
    const result = safeParseCommuneChannelConfig({
      rateLimit: { outbound: { burst: 0 } },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "rateLimit" &&
          i.path[1] === "outbound" &&
          i.path[2] === "burst",
      );
      expect(issue).toBeDefined();
    }
  });

  it("rejects non-integer rateLimit.outbound.maxQueue", () => {
    const result = safeParseCommuneChannelConfig({
      rateLimit: { outbound: { maxQueue: 10.5 } },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.issues.find(
        (i) =>
          i.path &&
          i.path[0] === "rateLimit" &&
          i.path[1] === "outbound" &&
          i.path[2] === "maxQueue",
      );
      expect(issue).toBeDefined();
    }
  });

  it("rejects rateLimit.outbound that is not an object", () => {
    const result = safeParseCommuneChannelConfig({
      rateLimit: { outbound: "fast" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects rateLimit that is not an object", () => {
    const result = safeParseCommuneChannelConfig({ rateLimit: 42 });
    expect(result.success).toBe(false);
  });
});
