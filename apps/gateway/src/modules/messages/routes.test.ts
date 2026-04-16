// RL-002: message history pagination rate limiting.
// Ensures GET /channels/:channelId/messages is rate-limited.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";

vi.mock("./service", () => ({
  getMessages: vi.fn(),
  createMessage: vi.fn(),
  updateMessage: vi.fn(),
  deleteMessage: vi.fn(),
}));

vi.mock("../reactions/service", () => ({
  addReaction: vi.fn(),
  removeReaction: vi.fn(),
  getReactions: vi.fn(),
}));

vi.mock("../files/service", () => ({
  deleteMessageAttachments: vi.fn(),
}));

vi.mock("../../platform/pubsub", () => ({
  publishMessageEvent: vi.fn(),
  publishWithRetry: vi.fn(),
}));

vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set("userId", "test-user-id");
    c.set("authResolved", true);
    return next();
  }),
}));

vi.mock("../../platform/redis", () => ({
  checkRateLimitGeneric: vi.fn().mockResolvedValue({
    allowed: true,
    remaining: 119,
    resetIn: 60,
  }),
  RATE_LIMITS: {
    messageHistory: { maxAttempts: 120, windowSeconds: 60 },
  },
}));

import { messageRoutes } from "./routes";
import * as messageService from "./service";
import { checkRateLimitGeneric } from "../../platform/redis";

describe("Message routes — history rate limiting (RL-002)", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkRateLimitGeneric).mockResolvedValue({
      allowed: true,
      remaining: 119,
      resetIn: 60,
    });
    app = new Hono();
    app.route("/api/v1", messageRoutes);
  });

  it("returns 429 when GET /channels/:id/messages exceeds messageHistory limit", async () => {
    vi.mocked(checkRateLimitGeneric).mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetIn: 30,
    });

    const response = await app.request(
      "/api/v1/channels/ch_1/messages?limit=50",
    );

    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body).toMatchObject({ code: "RATE_LIMITED" });
    expect(checkRateLimitGeneric).toHaveBeenCalledWith(
      "test-user-id",
      "messageHistory",
      expect.objectContaining({ maxAttempts: 120 }),
    );
    expect(messageService.getMessages).not.toHaveBeenCalled();
  });

  it("passes through to the service when under the limit", async () => {
    vi.mocked(messageService.getMessages).mockResolvedValue({
      ok: true,
      value: [],
    } as never);

    const response = await app.request(
      "/api/v1/channels/ch_1/messages?limit=50",
    );

    expect(response.status).toBe(200);
    expect(messageService.getMessages).toHaveBeenCalledOnce();
  });
});
