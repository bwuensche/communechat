// Regression tests — thread reply route nonce pass-through (F062)
//
// Bug: POST /threads/:threadId/messages accepted a `nonce` in the request body
// but the zod schema did not declare the field and the handler never extracted
// or forwarded it, so `replyToThread` always received `undefined` for the nonce
// parameter. This silently broke idempotency for all thread replies.
//
// Fix: `threadReplySchema` now includes `nonce: z.string().max(64).optional()`
// and the handler destructures + passes it as the 5th argument.
//
// These tests pin that contract so the regression cannot reappear undetected.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { threadRoutes } from "./routes";

// ─── Mock: zod validator ──────────────────────────────────────────────────────
// Run the *real* schema so we can assert length/type constraints, but skip
// the framework integration that requires a full Hono server setup.
vi.mock("@hono/zod-validator", () => ({
  zValidator: (
    target: string,
    schema: {
      safeParse: (v: unknown) => {
        success: boolean;
        data?: unknown;
        error?: { issues: unknown[] };
      };
    },
  ) => {
    return async (c: any, next: any) => {
      if (target === "json") {
        let body: unknown;
        try {
          body = await c.req.json();
        } catch {
          return c.json({ error: "invalid_json" }, 400);
        }
        const result = schema.safeParse(body);
        if (!result.success) {
          return c.json(
            { error: "validation_error", issues: result.error!.issues },
            400,
          );
        }
        c.req.addValidatedData("json", result.data);
      } else if (target === "query") {
        const url = new URL(c.req.url);
        const params: Record<string, string> = {};
        url.searchParams.forEach((v, k) => {
          // eslint-disable-next-line security/detect-object-injection -- fresh Record, k from URLSearchParams iterator
          params[k] = v;
        });
        const result = schema.safeParse(params);
        if (!result.success) {
          return c.json({ error: "validation_error" }, 400);
        }
        c.req.addValidatedData("query", result.data);
      }
      return next();
    };
  },
}));

// ─── Mock: auth middleware ────────────────────────────────────────────────────
vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c: any, next: any) => {
    c.set("userId", "test-user-id");
    return next();
  }),
}));

// ─── Mock: @commune/db ───────────────────────────────────────────────────────
// Required at module load time; the reply route itself doesn't touch db
// directly (all db work is in the service), but the module import would fail
// without a stub.
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    query: {
      threads: { findFirst: vi.fn() },
      messages: { findFirst: vi.fn() },
      users: { findFirst: vi.fn() },
    },
  },
  threads: {},
  channels: {},
  messages: {},
  actors: {},
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(),
  and: vi.fn(),
  lt: vi.fn(),
  gt: vi.fn(),
  desc: vi.fn(),
  isNull: vi.fn(),
  sql: vi.fn(),
}));

// ─── Mock: platform utilities ─────────────────────────────────────────────────
vi.mock("../../platform/permissions", () => ({
  checkChannelPermission: vi.fn(),
}));

vi.mock("../../platform/pubsub", () => ({
  publishMessageEvent: vi.fn(),
  publishWithRetry: vi.fn(),
}));

vi.mock("../../platform/data-helpers", () => ({
  checkChannelPerm: vi.fn(),
  getMessageWithChannel: vi.fn(),
}));

vi.mock("../../platform/nonceDedup", () => ({
  lookupMessageNonce: vi.fn(),
  assertNonceInsert: vi.fn(),
  logNonceContentMismatch: vi.fn(),
  NonceRaceError: class NonceRaceError extends Error {},
}));

vi.mock("../files/service", () => ({
  linkFilesToMessage: vi.fn(),
  getAttachmentsForMessages: vi.fn(),
}));

vi.mock("../reactions/service", () => ({
  getReactionsForMessages: vi.fn(),
}));

// ─── Mock: thread service (the primary spy target) ───────────────────────────
vi.mock("./service", () => ({
  replyToThread: vi.fn(),
  createThread: vi.fn(),
  getThread: vi.fn(),
  getThreadReplies: vi.fn(),
  getChannelThreads: vi.fn(),
  archiveThread: vi.fn(),
  unarchiveThread: vi.fn(),
}));

import * as threadService from "./service";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const THREAD_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const THREAD_URL = `/api/v1/threads/${THREAD_ID}/messages`;
const FILE_ID = "dddddddd-dddd-dddd-dddd-dddddddddddd";

const MOCK_REPLY_VALUE = {
  message: {
    id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
    threadId: THREAD_ID,
    channelId: "cccccccc-cccc-cccc-cccc-cccccccccccc",
    content: "Hello thread",
    createdAt: new Date("2026-01-01"),
    editedAt: null as Date | null,
    author: {
      id: "test-user-id",
      username: "tester",
      displayName: "tester",
      avatarUrl: null as string | null,
    },
    attachments: [] as never[],
    reactions: [] as never[],
  },
  replyCount: 5,
  serverId: "ssssssss-ssss-ssss-ssss-ssssssssssss",
  channelId: "cccccccc-cccc-cccc-cccc-cccccccccccc",
  parentMessageId: "pppppppp-pppp-pppp-pppp-pppppppppppp",
};

function makeApp() {
  const app = new Hono();
  app.route("/api/v1", threadRoutes);
  return app;
}

function postReply(app: ReturnType<typeof makeApp>, body: object) {
  return app.request(THREAD_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("POST /api/v1/threads/:threadId/messages — nonce pass-through regression (F062)", () => {
  let app: ReturnType<typeof makeApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    app = makeApp();
    vi.mocked(threadService.replyToThread).mockResolvedValue({
      ok: true,
      value: MOCK_REPLY_VALUE,
    });
  });

  describe("nonce flows from body to service", () => {
    it("passes nonce to replyToThread as the 5th argument", async () => {
      const response = await postReply(app, {
        content: "hi",
        nonce: "my-client-nonce",
      });

      expect(response.status).toBe(201);
      expect(threadService.replyToThread).toHaveBeenCalledWith(
        THREAD_ID,
        "test-user-id",
        "hi",
        undefined, // fileIds
        "my-client-nonce",
      );
    });

    it("passes undefined nonce when the field is absent", async () => {
      const response = await postReply(app, { content: "hi" });

      expect(response.status).toBe(201);
      expect(threadService.replyToThread).toHaveBeenCalledWith(
        THREAD_ID,
        "test-user-id",
        "hi",
        undefined, // fileIds
        undefined, // nonce
      );
    });

    it("passes nonce alongside fileIds", async () => {
      const response = await postReply(app, {
        content: "hi",
        fileIds: [FILE_ID],
        nonce: "nonce-with-files",
      });

      expect(response.status).toBe(201);
      expect(threadService.replyToThread).toHaveBeenCalledWith(
        THREAD_ID,
        "test-user-id",
        "hi",
        [FILE_ID],
        "nonce-with-files",
      );
    });
  });

  describe("nonce schema validation", () => {
    it("rejects a nonce longer than 64 characters", async () => {
      const tooLong = "a".repeat(65);

      const response = await postReply(app, { content: "hi", nonce: tooLong });

      expect(response.status).toBe(400);
      expect(threadService.replyToThread).not.toHaveBeenCalled();
    });

    it("accepts a nonce at exactly the 64-character limit", async () => {
      const exactly64 = "b".repeat(64);

      const response = await postReply(app, {
        content: "hi",
        nonce: exactly64,
      });

      expect(response.status).toBe(201);
      expect(threadService.replyToThread).toHaveBeenCalledWith(
        THREAD_ID,
        "test-user-id",
        "hi",
        undefined,
        exactly64,
      );
    });

    it("accepts a UUID-format nonce (common client usage)", async () => {
      const uuidNonce = "550e8400-e29b-41d4-a716-446655440000";

      const response = await postReply(app, {
        content: "hi",
        nonce: uuidNonce,
      });

      expect(response.status).toBe(201);
      const [, , , , passedNonce] = vi.mocked(threadService.replyToThread).mock
        .calls[0]!;
      expect(passedNonce).toBe(uuidNonce);
    });
  });

  describe("pre-existing route behaviour unchanged", () => {
    it("returns 201 with message and replyCount from the service", async () => {
      const response = await postReply(app, {
        content: "Hello thread",
        nonce: "n1",
      });
      const body = (await response.json()) as {
        message: { id: string };
        replyCount: number;
      };

      expect(response.status).toBe(201);
      expect(body.message.id).toBe(MOCK_REPLY_VALUE.message.id);
      expect(body.replyCount).toBe(5);
    });

    it("maps THREAD_ARCHIVED service error to 403", async () => {
      vi.mocked(threadService.replyToThread).mockResolvedValue({
        ok: false,
        error: {
          code: "THREAD_ARCHIVED",
          message: "Cannot reply to an archived thread",
        },
      });

      const response = await postReply(app, {
        content: "hi",
        nonce: "n1",
      });

      expect(response.status).toBe(403);
    });

    it("rejects body with empty content and no fileIds", async () => {
      const response = await postReply(app, { content: "" });

      expect(response.status).toBe(400);
      expect(threadService.replyToThread).not.toHaveBeenCalled();
    });

    it("rejects body with content over 2000 characters", async () => {
      const response = await postReply(app, {
        content: "x".repeat(2001),
        nonce: "n1",
      });

      expect(response.status).toBe(400);
      expect(threadService.replyToThread).not.toHaveBeenCalled();
    });
  });
});
