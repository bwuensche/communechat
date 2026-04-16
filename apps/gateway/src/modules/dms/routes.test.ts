// RL-001: DM mutation rate limiting.
// Asserts that write endpoints return 429 when the rate limiter is tripped,
// and that reads (GET) remain unaffected.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";

vi.mock("./service", () => ({
  getUserConversations: vi.fn(),
  createConversation: vi.fn(),
  findOrCreateDM: vi.fn(),
  getConversation: vi.fn(),
  updateGroupName: vi.fn(),
  getDMMessages: vi.fn(),
  sendDMMessage: vi.fn(),
  editDMMessage: vi.fn(),
  deleteDMMessage: vi.fn(),
  addParticipant: vi.fn(),
  removeParticipant: vi.fn(),
}));

vi.mock("../reactions/dm-service", () => ({
  addDMReaction: vi.fn(),
  removeDMReaction: vi.fn(),
  getDMReactions: vi.fn(),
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
    remaining: 59,
    resetIn: 60,
  }),
  RATE_LIMITS: {
    dmMutation: { maxAttempts: 60, windowSeconds: 60 },
  },
}));

import { dmRoutes } from "./routes";
import * as dmService from "./service";
import { checkRateLimitGeneric } from "../../platform/redis";

describe("DM routes — rate limiting (RL-001)", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkRateLimitGeneric).mockResolvedValue({
      allowed: true,
      remaining: 59,
      resetIn: 60,
    });
    app = new Hono();
    app.route("/api/v1/dms", dmRoutes);
  });

  it("returns 429 when createConversation exceeds dmMutation limit", async () => {
    vi.mocked(checkRateLimitGeneric).mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetIn: 42,
    });

    const response = await app.request("/api/v1/dms/conversations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ participantIds: ["u_a"] }),
    });

    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body).toMatchObject({ code: "RATE_LIMITED" });
    expect(checkRateLimitGeneric).toHaveBeenCalledWith(
      "test-user-id",
      "dmMutation",
      expect.objectContaining({ maxAttempts: 60 }),
    );
  });

  it("returns 429 when sendDMMessage exceeds dmMutation limit", async () => {
    vi.mocked(checkRateLimitGeneric).mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetIn: 10,
    });

    const response = await app.request(
      "/api/v1/dms/conversations/conv_1/messages",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: "hi" }),
      },
    );

    expect(response.status).toBe(429);
    expect(dmService.sendDMMessage).not.toHaveBeenCalled();
  });

  it("does NOT apply the dmMutation limit to GET /conversations", async () => {
    vi.mocked(checkRateLimitGeneric).mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetIn: 60,
    });
    vi.mocked(dmService.getUserConversations).mockResolvedValue({
      ok: true,
      value: { conversations: [], hasMore: false },
    } as never);

    const response = await app.request("/api/v1/dms/conversations");

    // Read must pass regardless of the mutation bucket.
    expect(response.status).toBe(200);
  });
});
