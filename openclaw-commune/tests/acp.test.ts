import { describe, it, expect, vi } from "vitest";
import {
  parseCommuneAcpBindings,
  resolveAcpBinding,
  buildAcpSessionKey,
  parseAcpSessionKey,
  isAcpBound,
} from "../src/acp.js";
import { sessionKeyFor, shouldProcess } from "../src/inbound.js";
import type {
  PluginAPI,
  InboundMessage,
  AcpBindingConfig,
  ConfiguredAcpBindingSpec,
} from "../src/types/plugin-sdk.js";

// ─── Fixtures ────────────────────────────────────────────────────────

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

const communeBinding: AcpBindingConfig = {
  type: "acp",
  agentId: "coding",
  match: {
    channel: "commune",
    accountId: "default",
    peer: { kind: "channel", id: "chan-123" },
  },
  acp: {
    mode: "persistent",
    label: "Code Review",
    cwd: "/projects/myapp",
  },
};

const dmBinding: AcpBindingConfig = {
  type: "acp",
  agentId: "assistant",
  match: {
    channel: "commune",
    accountId: "default",
    peer: { kind: "dm", id: "user-42" },
  },
};

const threadBinding: AcpBindingConfig = {
  type: "acp",
  agentId: "reviewer",
  match: {
    channel: "commune",
    accountId: "default",
    peer: { kind: "thread", id: "thread-99" },
  },
  acp: { mode: "oneshot" },
};

const discordBinding = {
  type: "acp",
  agentId: "main",
  match: {
    channel: "discord",
    accountId: "default",
    peer: { kind: "channel", id: "discord-chan-1" },
  },
};

function makeConfig(
  bindings: unknown[] = [],
  serverPolicy: "open" | "allowlist" = "open",
  servers: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    bindings,
    channels: {
      commune: {
        accounts: {},
        serverPolicy,
        servers,
        dm: { policy: "open" },
      },
    },
  };
}

function makeMsg(overrides: Partial<InboundMessage> = {}): InboundMessage {
  return {
    id: "msg-1",
    channelId: "chan-123",
    serverId: "server-1",
    authorId: "user-1",
    authorName: "Alice",
    content: "hello",
    timestamp: new Date().toISOString(),
    isDM: false,
    isThread: false,
    mentionsAgent: false,
    ...overrides,
  };
}

// ─── parseCommuneAcpBindings ─────────────────────────────────────────

describe("parseCommuneAcpBindings", () => {
  it("extracts only commune bindings from mixed config", () => {
    const cfg = makeConfig([communeBinding, discordBinding, dmBinding]);
    const result = parseCommuneAcpBindings(cfg);

    expect(result).toHaveLength(2);
    expect(result[0].agentId).toBe("coding");
    expect(result[1].agentId).toBe("assistant");
  });

  it("returns empty array when no bindings configured", () => {
    const result = parseCommuneAcpBindings({});
    expect(result).toEqual([]);
  });

  it("ignores malformed binding entries", () => {
    const cfg = makeConfig([
      communeBinding,
      { type: "acp" }, // missing match
      { type: "acp", match: { channel: "commune" } }, // missing agentId
      {
        type: "acp",
        agentId: "x",
        match: { channel: "commune", accountId: "default" },
      }, // missing peer
      {
        type: "acp",
        agentId: "x",
        match: {
          channel: "commune",
          accountId: "default",
          peer: { kind: "invalid", id: "1" },
        },
      }, // invalid peer kind
      {
        type: "acp",
        agentId: "x",
        match: {
          channel: "commune",
          accountId: 123,
          peer: { kind: "channel", id: "1" },
        },
      }, // numeric accountId
      null,
      42,
      "not a binding",
    ]);
    const result = parseCommuneAcpBindings(cfg);
    expect(result).toHaveLength(1);
    expect(result[0].agentId).toBe("coding");
  });

  it("handles missing bindings key gracefully", () => {
    const result = parseCommuneAcpBindings({ channels: {} });
    expect(result).toEqual([]);
  });
});

// ─── resolveAcpBinding ───────────────────────────────────────────────

describe("resolveAcpBinding", () => {
  it("matches channel binding by accountId + conversationId", () => {
    const result = resolveAcpBinding(
      [communeBinding],
      "default",
      "chan-123",
      "channel",
    );

    expect(result.bound).toBe(true);
    if (result.bound) {
      expect(result.agentId).toBe("coding");
      expect(result.accountId).toBe("default");
      expect(result.label).toBe("Code Review");
      expect(result.spec.mode).toBe("persistent");
      expect(result.spec.cwd).toBe("/projects/myapp");
      expect(result.sessionKey).toMatch(
        /^agent:coding:acp:binding:commune:default:[a-f0-9]{16}$/,
      );
    }
  });

  it("matches DM binding", () => {
    const result = resolveAcpBinding([dmBinding], "default", "user-42", "dm");
    expect(result.bound).toBe(true);
    if (result.bound) {
      expect(result.agentId).toBe("assistant");
    }
  });

  it("matches thread binding", () => {
    const result = resolveAcpBinding(
      [threadBinding],
      "default",
      "thread-99",
      "thread",
    );
    expect(result.bound).toBe(true);
    if (result.bound) {
      expect(result.agentId).toBe("reviewer");
      expect(result.spec.mode).toBe("oneshot");
    }
  });

  it("returns { bound: false } when no match", () => {
    const result = resolveAcpBinding(
      [communeBinding],
      "default",
      "chan-999",
      "channel",
    );
    expect(result.bound).toBe(false);
  });

  it("applies default mode 'persistent' when acp.mode omitted", () => {
    const result = resolveAcpBinding([dmBinding], "default", "user-42", "dm");
    expect(result.bound).toBe(true);
    if (result.bound) {
      expect(result.spec.mode).toBe("persistent");
    }
  });
});

// ─── buildAcpSessionKey / parseAcpSessionKey ─────────────────────────

describe("buildAcpSessionKey", () => {
  it("generates deterministic key with SHA256 hash", () => {
    const spec: ConfiguredAcpBindingSpec = {
      channel: "commune",
      accountId: "default",
      conversationId: "chan-123",
      agentId: "coding",
      mode: "persistent",
    };

    const key = buildAcpSessionKey(spec);
    expect(key).toMatch(
      /^agent:coding:acp:binding:commune:default:[a-f0-9]{16}$/,
    );
  });

  it("same input always produces same key", () => {
    const spec: ConfiguredAcpBindingSpec = {
      channel: "commune",
      accountId: "default",
      conversationId: "chan-456",
      agentId: "main",
      mode: "oneshot",
    };

    const key1 = buildAcpSessionKey(spec);
    const key2 = buildAcpSessionKey(spec);
    expect(key1).toBe(key2);
  });
});

describe("parseAcpSessionKey", () => {
  it("round-trips components correctly", () => {
    const spec: ConfiguredAcpBindingSpec = {
      channel: "commune",
      accountId: "default",
      conversationId: "chan-123",
      agentId: "coding",
      mode: "persistent",
    };

    const key = buildAcpSessionKey(spec);
    const parsed = parseAcpSessionKey(key);

    expect(parsed).not.toBeNull();
    expect(parsed!.agentId).toBe("coding");
    expect(parsed!.accountId).toBe("default");
    expect(parsed!.hash).toHaveLength(16);
  });

  it("returns null for non-ACP session keys", () => {
    expect(parseAcpSessionKey("agent:main:commune:channel:chan-1")).toBeNull();
    expect(parseAcpSessionKey("not-a-key")).toBeNull();
    expect(parseAcpSessionKey("")).toBeNull();
  });
});

// ─── sessionKeyFor with ACP ──────────────────────────────────────────

describe("sessionKeyFor with ACP", () => {
  it("returns ACP session key when binding matches", () => {
    const cfg = makeConfig([communeBinding]);
    const msg = makeMsg({ channelId: "chan-123" });

    const key = sessionKeyFor(msg, "main", cfg);
    expect(key).toMatch(/^agent:coding:acp:binding:commune:default:/);
  });

  it("falls back to standard key when no binding matches", () => {
    const cfg = makeConfig([communeBinding]);
    const msg = makeMsg({ channelId: "chan-999" });

    const key = sessionKeyFor(msg, "main", cfg);
    expect(key).toBe("agent:main:commune:channel:chan-999");
  });

  it("works without cfg parameter (backward compat)", () => {
    const msg = makeMsg({ channelId: "chan-123" });
    const key = sessionKeyFor(msg, "main");
    expect(key).toBe("agent:main:commune:channel:chan-123");
  });
});

// ─── shouldProcess with ACP ──────────────────────────────────────────

describe("shouldProcess with ACP", () => {
  it("accepts messages in ACP-bound channels without mention", () => {
    const cfg = makeConfig([communeBinding], "allowlist", {
      "server-1": { requireMention: true, users: [], channels: {} },
    });
    const api = mockApi(cfg);
    const msg = makeMsg({
      channelId: "chan-123",
      serverId: "server-1",
      mentionsAgent: false,
    });

    expect(shouldProcess(api, msg)).toBe(true);
  });

  it("still applies server policy for non-ACP channels", () => {
    const cfg = makeConfig([communeBinding], "allowlist", {
      "server-1": { requireMention: true, users: [], channels: {} },
    });
    const api = mockApi(cfg);
    const msg = makeMsg({
      channelId: "chan-999", // Not ACP-bound
      serverId: "server-1",
      mentionsAgent: false,
    });

    expect(shouldProcess(api, msg)).toBe(false);
  });
});

// ─── Multi-account ACP ───────────────────────────────────────────────

describe("multi-account ACP", () => {
  const workBinding: AcpBindingConfig = {
    type: "acp",
    agentId: "work-agent",
    match: {
      channel: "commune",
      accountId: "work",
      peer: { kind: "channel", id: "chan-work" },
    },
  };

  it("sessionKeyFor matches binding with correct accountId", () => {
    const cfg = makeConfig([workBinding]);
    const msg = makeMsg({ channelId: "chan-work" });

    const key = sessionKeyFor(msg, "main", cfg, "work");
    expect(key).toMatch(/^agent:work-agent:acp:binding:commune:work:/);
  });

  it("sessionKeyFor falls back when accountId mismatches", () => {
    const cfg = makeConfig([workBinding]);
    const msg = makeMsg({ channelId: "chan-work" });

    // Using "default" accountId won't match a binding with accountId "work"
    const key = sessionKeyFor(msg, "main", cfg, "default");
    expect(key).toBe("agent:main:commune:channel:chan-work");
  });

  it("shouldProcess bypasses mention only for correct accountId", () => {
    const cfg = makeConfig([workBinding], "allowlist", {
      "server-1": { requireMention: true, users: [], channels: {} },
    });
    const api = mockApi(cfg);
    const msg = makeMsg({
      channelId: "chan-work",
      serverId: "server-1",
      mentionsAgent: false,
    });

    // With matching accountId: should pass (ACP bypass)
    expect(shouldProcess(api, msg, "work")).toBe(true);
    // With wrong accountId: should fail (requireMention)
    expect(shouldProcess(api, msg, "default")).toBe(false);
  });
});

// ─── Thread in ACP-bound channel ─────────────────────────────────────

describe("thread in ACP-bound channel", () => {
  it("thread message does NOT inherit parent channel ACP binding", () => {
    const cfg = makeConfig([communeBinding]); // channel chan-123 is bound
    const msg = makeMsg({
      channelId: "chan-123",
      threadId: "thread-in-bound-channel",
      isThread: true,
    });

    // The thread itself isn't ACP-bound, so standard key is used
    const key = sessionKeyFor(msg, "main", cfg);
    expect(key).toBe("agent:main:commune:thread:thread-in-bound-channel");
  });

  it("explicitly bound thread gets ACP key", () => {
    const cfg = makeConfig([threadBinding]);
    const msg = makeMsg({
      channelId: "chan-other",
      threadId: "thread-99",
      isThread: true,
    });

    const key = sessionKeyFor(msg, "main", cfg);
    expect(key).toMatch(/^agent:reviewer:acp:binding:commune:default:/);
  });
});

// ─── isAcpBound ──────────────────────────────────────────────────────

describe("isAcpBound", () => {
  it("returns true for bound conversations", () => {
    const cfg = makeConfig([communeBinding]);
    expect(isAcpBound(cfg, "default", "chan-123", "channel")).toBe(true);
  });

  it("returns false for unbound conversations", () => {
    const cfg = makeConfig([communeBinding]);
    expect(isAcpBound(cfg, "default", "chan-999", "channel")).toBe(false);
  });

  it("returns false when no bindings configured", () => {
    expect(isAcpBound({}, "default", "chan-123", "channel")).toBe(false);
  });
});
