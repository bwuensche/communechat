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

  // LOW-1 (code review follow-up): malformed-event regression guards.
  // The type guards asString() / asBool() in src/inbound.ts:20-26 coerce
  // non-string inputs via `String(val ?? "")`, so null → "", number → "123",
  // boolean → "true", undefined → "". These tests lock in the contract:
  // a message with a missing required field (id, channelId) must be DROPPED
  // (return null), not silently coerced to an empty string that passes later
  // guards. A numeric id gets coerced but should not collide with a legitimate
  // stringified id — we record the observed behavior so a future tightening
  // does not silently break this path.

  describe("malformed events", () => {
    it("drops a message:new with missing id", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "message:new",
        message: {
          // id missing
          channelId: "chan-1",
          authorId: "user-1",
          content: "no id",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).toBeNull();
    });

    it("drops a message:new with null id", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "message:new",
        message: {
          id: null,
          channelId: "chan-1",
          authorId: "user-1",
          content: "null id",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).toBeNull();
    });

    it("drops a message:new with missing channelId", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "message:new",
        message: {
          id: "msg-1",
          // channelId missing
          authorId: "user-1",
          content: "no channel",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).toBeNull();
    });

    it("drops a message:new with null channelId", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "message:new",
        message: {
          id: "msg-1",
          channelId: null,
          authorId: "user-1",
          content: "null channel",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).toBeNull();
    });

    it("drops a message:new with empty-string id", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "message:new",
        message: {
          id: "",
          channelId: "chan-1",
          authorId: "user-1",
          content: "empty id",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).toBeNull();
    });

    it("documents coercion of a numeric id to its string form", () => {
      // This test locks in the current behavior so a future change cannot
      // accidentally stop coercing numeric ids without updating this test.
      // If this behavior is ever tightened (e.g., reject non-string ids),
      // update the assertion to expect(msg).toBeNull() and rerun.
      const api = mockApi(openConfig);
      const event = {
        type: "message:new",
        message: {
          id: 12345,
          channelId: "chan-1",
          authorId: "user-1",
          content: "numeric id",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).not.toBeNull();
      expect(msg!.id).toBe("12345");
      // Critical: the coerced string id MUST be distinct from the literal
      // string "null" or "undefined" that would be produced by missing-field
      // coercion — otherwise legitimate and malformed events could collide.
      expect(msg!.id).not.toBe("null");
      expect(msg!.id).not.toBe("undefined");
    });

    it("coerces a numeric authorId without breaking normalization", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "message:new",
        message: {
          id: "msg-1",
          channelId: "chan-1",
          authorId: 42,
          content: "numeric author",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).not.toBeNull();
      expect(msg!.authorId).toBe("42");
    });

    it("drops a component:interaction with missing messageId", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "component:interaction",
        // messageId missing
        channelId: "chan-1",
        userId: "user-1",
        username: "alice",
        action: "click",
        kind: "button",
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).toBeNull();
    });

    it("drops a thread:reply with missing id", () => {
      const api = mockApi(openConfig);
      const event = {
        type: "thread:reply",
        threadId: "thread-1",
        message: {
          // id missing
          channelId: "chan-1",
          authorId: "user-1",
          content: "no id",
        },
      };
      const msg = normalizeWsEvent(event as never, api);
      expect(msg).toBeNull();
    });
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
