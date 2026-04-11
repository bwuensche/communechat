import { describe, it, expect, vi } from "vitest";
import {
  normalizeWsEvent,
  shouldProcess,
  sessionKeyFor,
} from "../src/inbound.js";
import type { PluginAPI, InboundMessage } from "../src/types/plugin-sdk.js";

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

// Default open config for normalization tests (passes all policy checks)
const openConfig = {
  channels: {
    commune: {
      accounts: {},
      serverPolicy: "open",
      servers: {},
      dm: { policy: "open" },
    },
  },
};

// ─── normalizeWsEvent ───────────────────────────────────────────────

describe("normalizeWsEvent", () => {
  it("should normalize message:new events", () => {
    const api = mockApi(openConfig);
    const event = {
      type: "message:new",
      message: {
        id: "msg-1",
        channelId: "chan-1",
        serverId: "server-1",
        authorId: "user-1",
        author: { username: "alice", displayName: "Alice" },
        content: "Hello!",
        createdAt: "2026-03-15T10:00:00Z",
      },
    };

    const msg = normalizeWsEvent(event, api);

    expect(msg).not.toBeNull();
    expect(msg!.id).toBe("msg-1");
    expect(msg!.channelId).toBe("chan-1");
    expect(msg!.serverId).toBe("server-1");
    expect(msg!.authorId).toBe("user-1");
    expect(msg!.authorName).toBe("Alice");
    expect(msg!.content).toBe("Hello!");
    expect(msg!.isDM).toBe(false);
    expect(msg!.isThread).toBe(false);
  });

  it("should normalize dm:message:new events", () => {
    const api = mockApi(openConfig);
    const event = {
      type: "dm:message:new",
      message: {
        id: "dm-1",
        channelId: "conv-1",
        authorId: "user-2",
        author: { username: "bob" },
        content: "Hey!",
        createdAt: "2026-03-15T10:00:00Z",
      },
    };

    const msg = normalizeWsEvent(event, api);

    expect(msg).not.toBeNull();
    expect(msg!.id).toBe("dm-1");
    expect(msg!.isDM).toBe(true);
    expect(msg!.mentionsAgent).toBe(true);
  });

  it("should normalize thread:reply events", () => {
    const api = mockApi(openConfig);
    const event = {
      type: "thread:reply",
      threadId: "thread-1",
      message: {
        id: "reply-1",
        channelId: "chan-1",
        serverId: "server-1",
        threadId: "thread-1",
        authorId: "user-3",
        author: { username: "carol" },
        content: "Thread reply",
        createdAt: "2026-03-15T11:00:00Z",
      },
    };

    const msg = normalizeWsEvent(event, api);

    expect(msg).not.toBeNull();
    expect(msg!.isThread).toBe(true);
    expect(msg!.threadId).toBe("thread-1");
    expect(msg!.content).toBe("Thread reply");
  });

  it("should normalize message:deleted events with minimal fields", () => {
    const api = mockApi(openConfig);
    const event = {
      type: "message:deleted",
      message: {
        id: "msg-del",
        channelId: "chan-1",
        serverId: "server-1",
        authorId: "user-1",
      },
    };

    const msg = normalizeWsEvent(event, api);

    expect(msg).not.toBeNull();
    expect(msg!.id).toBe("msg-del");
    expect(msg!.content).toBe("");
  });

  it("should set mentionsAgent=true for component:interaction with messageAuthorId", () => {
    const api = mockApi(openConfig);
    const event = {
      type: "component:interaction",
      messageId: "msg-1",
      channelId: "chan-1",
      serverId: "server-1",
      userId: "user-1",
      username: "alice",
      action: "click_button",
      kind: "button",
      messageAuthorId: "agent-1",
    };

    const msg = normalizeWsEvent(event, api);
    expect(msg).not.toBeNull();
    expect(msg!.mentionsAgent).toBe(true);
    expect(msg!.isComponentInteraction).toBe(true);
  });

  it("should set mentionsAgent=false for component:interaction without messageAuthorId", () => {
    const api = mockApi(openConfig);
    const event = {
      type: "component:interaction",
      messageId: "msg-1",
      channelId: "chan-1",
      serverId: "server-1",
      userId: "user-1",
      username: "alice",
      action: "click_button",
      kind: "button",
    };

    const msg = normalizeWsEvent(event, api);
    expect(msg).not.toBeNull();
    expect(msg!.mentionsAgent).toBe(false);
    expect(msg!.isComponentInteraction).toBe(true);
  });

  it("should return null for unknown event types", () => {
    const api = mockApi(openConfig);
    const msg = normalizeWsEvent({ type: "presence:update" }, api);
    expect(msg).toBeNull();
  });

  it("should return null when policy denies the message", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "allowlist",
          servers: {},
          dm: { policy: "disabled" },
        },
      },
    });

    const event = {
      type: "message:new",
      message: {
        id: "msg-1",
        channelId: "chan-1",
        serverId: "unknown-server",
        authorId: "user-1",
        content: "Should be filtered",
      },
    };

    const msg = normalizeWsEvent(event, api);
    expect(msg).toBeNull();
  });
});

// ─── shouldProcess ──────────────────────────────────────────────────

describe("shouldProcess", () => {
  it("should allow DM when DM policy is open", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "allowlist",
          servers: {},
          dm: { policy: "open" },
        },
      },
    });

    const msg: InboundMessage = {
      id: "dm-1",
      channelId: "conv-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "Hi",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: true,
      isThread: false,
      mentionsAgent: true,
    };

    expect(shouldProcess(api, msg)).toBe(true);
  });

  it("should deny DM when DM policy is disabled", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "allowlist",
          servers: {},
          dm: { policy: "disabled" },
        },
      },
    });

    const msg: InboundMessage = {
      id: "dm-1",
      channelId: "conv-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "Hi",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: true,
      isThread: false,
      mentionsAgent: true,
    };

    expect(shouldProcess(api, msg)).toBe(false);
  });

  it("should deny server messages when server not in allowlist", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "allowlist",
          servers: {
            "server-1": { requireMention: false, users: [], channels: {} },
          },
          dm: { policy: "disabled" },
        },
      },
    });

    const msg: InboundMessage = {
      id: "msg-1",
      channelId: "chan-1",
      serverId: "unknown-server",
      authorId: "user-1",
      authorName: "Alice",
      content: "Hi",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: false,
      isThread: false,
      mentionsAgent: false,
    };

    expect(shouldProcess(api, msg)).toBe(false);
  });

  it("should require mention when server has requireMention=true", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "allowlist",
          servers: {
            "server-1": { requireMention: true, users: [], channels: {} },
          },
          dm: { policy: "disabled" },
        },
      },
    });

    const noMention: InboundMessage = {
      id: "msg-1",
      channelId: "chan-1",
      serverId: "server-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "Hi",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: false,
      isThread: false,
      mentionsAgent: false,
    };

    const withMention: InboundMessage = {
      ...noMention,
      mentionsAgent: true,
    };

    expect(shouldProcess(api, noMention)).toBe(false);
    expect(shouldProcess(api, withMention)).toBe(true);
  });

  it("should filter component interaction without messageAuthorId when requireMention is true", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "allowlist",
          servers: {
            "server-1": { requireMention: true, users: [], channels: {} },
          },
          dm: { policy: "disabled" },
        },
      },
    });

    // Component interaction without messageAuthorId => mentionsAgent is false
    const msg: InboundMessage = {
      id: "msg-1",
      channelId: "chan-1",
      serverId: "server-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "click_button",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: false,
      isThread: false,
      mentionsAgent: false,
      isComponentInteraction: true,
      interactionAction: "click_button",
    };

    expect(shouldProcess(api, msg)).toBe(false);
  });

  it("should allow component interaction with messageAuthorId when requireMention is true", () => {
    const api = mockApi({
      channels: {
        commune: {
          accounts: {},
          serverPolicy: "allowlist",
          servers: {
            "server-1": { requireMention: true, users: [], channels: {} },
          },
          dm: { policy: "disabled" },
        },
      },
    });

    // Component interaction with messageAuthorId => mentionsAgent is true
    const msg: InboundMessage = {
      id: "msg-1",
      channelId: "chan-1",
      serverId: "server-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "click_button",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: false,
      isThread: false,
      mentionsAgent: true,
      isComponentInteraction: true,
      interactionAction: "click_button",
    };

    expect(shouldProcess(api, msg)).toBe(true);
  });
});

// ─── sessionKeyFor ──────────────────────────────────────────────────

describe("sessionKeyFor", () => {
  const agentId = "agent-42";

  it("should generate DM session keys", () => {
    const msg: InboundMessage = {
      id: "dm-1",
      channelId: "conv-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "Hi",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: true,
      isThread: false,
      mentionsAgent: true,
    };

    expect(sessionKeyFor(msg, agentId)).toBe(
      "agent:agent-42:commune:dm:user-1",
    );
  });

  it("should generate thread session keys", () => {
    const msg: InboundMessage = {
      id: "reply-1",
      channelId: "chan-1",
      serverId: "server-1",
      threadId: "thread-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "Reply",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: false,
      isThread: true,
      mentionsAgent: false,
    };

    expect(sessionKeyFor(msg, agentId)).toBe(
      "agent:agent-42:commune:thread:thread-1",
    );
  });

  it("should generate channel session keys", () => {
    const msg: InboundMessage = {
      id: "msg-1",
      channelId: "chan-1",
      serverId: "server-1",
      authorId: "user-1",
      authorName: "Alice",
      content: "Hello",
      timestamp: "2026-03-15T00:00:00Z",
      isDM: false,
      isThread: false,
      mentionsAgent: false,
    };

    expect(sessionKeyFor(msg, agentId)).toBe(
      "agent:agent-42:commune:channel:chan-1",
    );
  });
});
