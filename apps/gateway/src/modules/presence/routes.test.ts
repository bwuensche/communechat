import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { presenceRoutes } from "./routes";

vi.mock("./service", () => ({
  getPresence: vi.fn(),
  getUsersPresence: vi.fn(),
  updateStatus: vi.fn(),
  getUserServerIds: vi.fn(),
  getAllowedPresenceViewerIds: vi.fn(),
  getUsersPresenceVisibility: vi.fn(),
  getSharedServerUserIdsForRequester: vi.fn(),
  getDirectDmUserIdsForRequester: vi.fn(),
}));

vi.mock("../../platform/pubsub", () => ({
  publishPresenceEvent: vi.fn(),
}));

vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set("userId", "00000000-0000-4000-8000-000000000001");
    return next();
  }),
}));

import {
  getPresence,
  getUsersPresence,
  updateStatus,
  getUserServerIds,
  getAllowedPresenceViewerIds,
  getUsersPresenceVisibility,
  getSharedServerUserIdsForRequester,
  getDirectDmUserIdsForRequester,
} from "./service";
import { publishPresenceEvent } from "../../platform/pubsub";

describe("presence-routes privacy", () => {
  let app: Hono;
  const requesterId = "00000000-0000-4000-8000-000000000001";
  const targetId = "00000000-0000-4000-8000-000000000002";
  const user1 = "00000000-0000-4000-8000-000000000011";
  const user2 = "00000000-0000-4000-8000-000000000012";
  const user3 = "00000000-0000-4000-8000-000000000013";

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route("/api/v1", presenceRoutes);
  });

  it("returns offline placeholder when target visibility is nobody", async () => {
    vi.mocked(getUsersPresenceVisibility).mockResolvedValue(
      new Map([[targetId, "nobody"]]),
    );
    vi.mocked(getSharedServerUserIdsForRequester).mockResolvedValue(
      new Set([targetId]),
    );

    const res = await app.request(`/api/v1/users/${targetId}/presence`);
    const body = (await res.json()) as {
      status: string;
      lastSeen: number | null;
    };

    expect(res.status).toBe(200);
    expect(body.status).toBe("offline");
    expect(body.lastSeen).toBeNull();
  });

  it("returns target presence when visibility allows requester", async () => {
    vi.mocked(getUsersPresenceVisibility).mockResolvedValue(
      new Map([[targetId, "everyone"]]),
    );
    vi.mocked(getSharedServerUserIdsForRequester).mockResolvedValue(
      new Set([targetId]),
    );
    vi.mocked(getPresence).mockResolvedValue({
      status: "online",
      lastSeen: Date.now(),
    });

    const res = await app.request(`/api/v1/users/${targetId}/presence`);
    const body = (await res.json()) as { status: string };

    expect(res.status).toBe(200);
    expect(body.status).toBe("online");
  });

  it("filters batch presence by visibility", async () => {
    vi.mocked(getUsersPresenceVisibility).mockResolvedValue(
      new Map([
        [user1, "everyone"],
        [user2, "friends"],
        [user3, "nobody"],
      ]),
    );
    vi.mocked(getSharedServerUserIdsForRequester).mockResolvedValue(
      new Set([user1]),
    );
    vi.mocked(getDirectDmUserIdsForRequester).mockResolvedValue(new Set());
    vi.mocked(getUsersPresence).mockResolvedValue(
      new Map([[user1, { status: "online", lastSeen: Date.now() }]]),
    );

    const res = await app.request("/api/v1/users/presence/batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userIds: [user1, user2, user3] }),
    });

    const body = (await res.json()) as Record<string, { status: string }>;

    expect(res.status).toBe(200);
    // eslint-disable-next-line security/detect-object-injection -- test assertion on typed Record using const test fixture IDs
    expect(body[user1]?.status).toBe("online");
    // eslint-disable-next-line security/detect-object-injection -- test assertion on typed Record using const test fixture IDs
    expect(body[user2]?.status).toBe("offline");
    // eslint-disable-next-line security/detect-object-injection -- test assertion on typed Record using const test fixture IDs
    expect(body[user3]?.status).toBe("offline");
    expect(getUsersPresence).toHaveBeenCalledWith([user1]);
  });

  it("broadcasts presence updates with allowed recipients", async () => {
    vi.mocked(updateStatus).mockResolvedValue({
      ok: true,
      value: { status: "online", lastSeen: Date.now() },
    });
    vi.mocked(getUserServerIds).mockResolvedValue(["server-1"]);
    vi.mocked(getAllowedPresenceViewerIds).mockResolvedValue([
      requesterId,
      "00000000-0000-4000-8000-000000000099",
    ]);

    const res = await app.request("/api/v1/users/@me/presence", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "online" }),
    });

    expect(res.status).toBe(200);
    expect(publishPresenceEvent).toHaveBeenCalledWith(
      ["server-1"],
      expect.objectContaining({
        type: "presence:update",
        userId: requesterId,
        status: "online",
        allowedUserIds: [requesterId, "00000000-0000-4000-8000-000000000099"],
      }),
    );
  });
});
