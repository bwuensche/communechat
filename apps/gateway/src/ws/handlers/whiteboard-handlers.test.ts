// F066: Unit tests for the whiteboard WS handlers.
//
// Coverage:
//   • subscribe → seeds the perm cache with scope + perms
//   • subscribe with NOT_FOUND / NOT_WHITEBOARD / DENIED → emits an error frame
//   • op without a cache entry → silently dropped (no broadcast, no DB hit)
//   • op without canEdit → silently dropped
//   • op exceeding MAX_WB_UPDATE_BYTES → emits VALIDATION_ERROR
//   • op above the per-(user, artifact) rate limit → silently dropped
//   • op with cached scope → broadcasts using cached scope (no DB roundtrip)
//   • awareness without canView → silently dropped
//   • awareness with canView → broadcasts using cached scope
//   • invalidateWhiteboardPermCacheForUser drops the user's entries
//
// All tests mock the modules these handlers depend on (db, permissions, broadcast,
// realtime-service, rateLimit). Behavior is asserted via mock call counts.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@commune/db", () => ({
  db: {
    query: {
      artifacts: {
        findFirst: vi.fn(),
      },
    },
  },
  artifacts: { id: "id_col_marker" },
}));

vi.mock("../../platform/permissions", () => ({
  checkChannelEditArtifacts: vi.fn(),
  checkChannelViewArtifacts: vi.fn(),
  checkCategoryEditArtifacts: vi.fn(),
  checkCategoryViewArtifacts: vi.fn(),
  checkEditArtifactsPermission: vi.fn(),
  checkViewArtifactsPermission: vi.fn(),
}));

vi.mock("../../modules/agents/artifact-service", () => ({
  broadcastArtifactEvent: vi.fn(),
}));

vi.mock("../../modules/whiteboard/realtime-service", () => ({
  applyWhiteboardOp: vi.fn(() => true),
  base64ToBytes: vi.fn(
    (b64: string) => new Uint8Array(Buffer.from(b64, "base64")),
  ),
  bytesToBase64: vi.fn((bytes: Uint8Array) =>
    Buffer.from(bytes).toString("base64"),
  ),
  hasWhiteboardDoc: vi.fn(() => true),
  recordWhiteboardOpDirection: vi.fn(),
  resolveWhiteboardSync: vi.fn(),
  subscribeWhiteboard: vi.fn(),
  unsubscribeWhiteboard: vi.fn(),
}));

vi.mock("../../platform/logger", () => ({
  wsLog: {
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@commune/gateway-shared", () => ({
  rateLimit: vi.fn(async () => false),
}));

import {
  handleWbSubscribe,
  handleWbOp,
  handleWbAwareness,
  invalidateWhiteboardPermCacheForUser,
  clearWhiteboardPermCacheForUser,
} from "./whiteboard-handlers";
import { db } from "@commune/db";
import {
  checkChannelEditArtifacts,
  checkChannelViewArtifacts,
  checkViewArtifactsPermission,
} from "../../platform/permissions";
import { broadcastArtifactEvent } from "../../modules/agents/artifact-service";
import {
  applyWhiteboardOp,
  subscribeWhiteboard,
} from "../../modules/whiteboard/realtime-service";
import { rateLimit } from "@commune/gateway-shared";

const userId = "00000000-0000-0000-0000-000000000001";
const artifactId = "00000000-0000-0000-0000-00000000aaaa";
const serverId = "00000000-0000-0000-0000-000000000bbb";
const channelId = "00000000-0000-0000-0000-000000000ccc";

function makeWs() {
  const send = vi.fn();
  const ws = {
    data: { userId, username: "alice" },
    send,
  } as unknown as Parameters<typeof handleWbSubscribe>[0];
  return { ws, send };
}

beforeEach(() => {
  vi.clearAllMocks();
  // Wipe any state left over between tests.
  clearWhiteboardPermCacheForUser(userId);
  vi.mocked(rateLimit).mockResolvedValue(false);
});

describe("handleWbSubscribe", () => {
  it("seeds the perm cache with scope when channel-scoped + canEdit", async () => {
    vi.mocked(db.query.artifacts.findFirst).mockResolvedValue({
      id: artifactId,
      type: "whiteboard",
      serverId,
      channelId,
      categoryId: null,
    } as never);
    vi.mocked(checkChannelViewArtifacts).mockResolvedValue({
      ok: true,
      value: undefined,
    } as never);
    vi.mocked(checkChannelEditArtifacts).mockResolvedValue({
      ok: true,
      value: undefined,
    } as never);
    vi.mocked(subscribeWhiteboard).mockResolvedValue({
      ok: true,
      serverId,
    } as never);

    const { ws, send } = makeWs();
    await handleWbSubscribe(ws, { type: "artifact:wb_subscribe", artifactId });

    expect(subscribeWhiteboard).toHaveBeenCalledWith(artifactId, userId);
    expect(send).not.toHaveBeenCalled(); // no error frame
  });

  it("emits NOT_FOUND error when artifact missing", async () => {
    vi.mocked(db.query.artifacts.findFirst).mockResolvedValue(
      undefined as never,
    );

    const { ws, send } = makeWs();
    await handleWbSubscribe(ws, { type: "artifact:wb_subscribe", artifactId });

    expect(send).toHaveBeenCalledWith(
      expect.stringContaining('"code":"NOT_FOUND"'),
    );
    expect(subscribeWhiteboard).not.toHaveBeenCalled();
  });

  it("emits NOT_WHITEBOARD error when type is not whiteboard", async () => {
    vi.mocked(db.query.artifacts.findFirst).mockResolvedValue({
      id: artifactId,
      type: "markdown",
      serverId,
      channelId: null,
      categoryId: null,
    } as never);

    const { ws, send } = makeWs();
    await handleWbSubscribe(ws, { type: "artifact:wb_subscribe", artifactId });

    expect(send).toHaveBeenCalledWith(
      expect.stringContaining('"code":"NOT_WHITEBOARD"'),
    );
  });

  it("emits DENIED error when caller lacks VIEW_ARTIFACTS", async () => {
    vi.mocked(db.query.artifacts.findFirst).mockResolvedValue({
      id: artifactId,
      type: "whiteboard",
      serverId,
      channelId: null,
      categoryId: null,
    } as never);
    vi.mocked(checkViewArtifactsPermission).mockResolvedValue({
      ok: false,
      error: { code: "PERMISSION_DENIED", message: "denied" },
    } as never);

    const { ws, send } = makeWs();
    await handleWbSubscribe(ws, { type: "artifact:wb_subscribe", artifactId });

    expect(send).toHaveBeenCalledWith(
      expect.stringContaining('"code":"DENIED"'),
    );
  });
});

async function seedCache(canEdit: boolean): Promise<void> {
  vi.mocked(db.query.artifacts.findFirst).mockResolvedValue({
    id: artifactId,
    type: "whiteboard",
    serverId,
    channelId,
    categoryId: null,
  } as never);
  vi.mocked(checkChannelViewArtifacts).mockResolvedValue({
    ok: true,
    value: undefined,
  } as never);
  vi.mocked(checkChannelEditArtifacts).mockResolvedValue(
    canEdit
      ? ({ ok: true, value: undefined } as never)
      : ({
          ok: false,
          error: { code: "PERMISSION_DENIED", message: "no edit" },
        } as never),
  );
  vi.mocked(subscribeWhiteboard).mockResolvedValue({
    ok: true,
    serverId,
  } as never);
  const { ws } = makeWs();
  await handleWbSubscribe(ws, { type: "artifact:wb_subscribe", artifactId });
  // findFirst was consumed by subscribe; reset so op handlers fail loud if
  // they try to query the DB.
  vi.mocked(db.query.artifacts.findFirst).mockReset();
}

describe("handleWbOp", () => {
  it("silently drops when no perm cache entry", async () => {
    const { ws, send } = makeWs();
    await handleWbOp(ws, {
      type: "artifact:wb_op",
      artifactId,
      update: Buffer.from("hi").toString("base64"),
      originClientId: "abc",
    });
    expect(broadcastArtifactEvent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(db.query.artifacts.findFirst).not.toHaveBeenCalled();
  });

  it("silently drops when canEdit=false", async () => {
    await seedCache(false);
    const { ws, send } = makeWs();
    await handleWbOp(ws, {
      type: "artifact:wb_op",
      artifactId,
      update: Buffer.from("hi").toString("base64"),
      originClientId: "abc",
    });
    expect(broadcastArtifactEvent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("emits VALIDATION_ERROR when update exceeds MAX_WB_UPDATE_BYTES", async () => {
    await seedCache(true);
    const { ws, send } = makeWs();
    // 70 KB raw → > 64 KB cap.
    const oversized = Buffer.alloc(70 * 1024).toString("base64");
    await handleWbOp(ws, {
      type: "artifact:wb_op",
      artifactId,
      update: oversized,
      originClientId: "abc",
    });
    expect(send).toHaveBeenCalledWith(
      expect.stringContaining('"code":"VALIDATION_ERROR"'),
    );
    expect(broadcastArtifactEvent).not.toHaveBeenCalled();
  });

  it("silently drops when per-(user, artifact) rate limit fires", async () => {
    await seedCache(true);
    vi.mocked(rateLimit).mockResolvedValueOnce(true);
    const { ws, send } = makeWs();
    await handleWbOp(ws, {
      type: "artifact:wb_op",
      artifactId,
      update: Buffer.from("hi").toString("base64"),
      originClientId: "abc",
    });
    expect(broadcastArtifactEvent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("broadcasts using cached scope (no per-op DB roundtrip) and applies op locally", async () => {
    await seedCache(true);
    const { ws } = makeWs();
    await handleWbOp(ws, {
      type: "artifact:wb_op",
      artifactId,
      update: Buffer.from("payload").toString("base64"),
      originClientId: "client-xyz",
    });
    expect(db.query.artifacts.findFirst).not.toHaveBeenCalled();
    expect(applyWhiteboardOp).toHaveBeenCalledTimes(1);
    expect(applyWhiteboardOp).toHaveBeenCalledWith(
      artifactId,
      expect.any(Uint8Array),
      userId,
    );
    expect(broadcastArtifactEvent).toHaveBeenCalledTimes(1);
    expect(broadcastArtifactEvent).toHaveBeenCalledWith(
      serverId,
      channelId,
      null,
      expect.objectContaining({
        type: "artifact:wb_op",
        artifactId,
        editorId: userId,
        originClientId: "client-xyz",
      }),
    );
  });
});

describe("handleWbAwareness", () => {
  it("silently drops when no perm cache entry", () => {
    const { ws } = makeWs();
    handleWbAwareness(ws, {
      type: "artifact:wb_awareness",
      artifactId,
      clientId: "c1",
      state: Buffer.from("a").toString("base64"),
    });
    expect(broadcastArtifactEvent).not.toHaveBeenCalled();
  });

  it("broadcasts using cached scope", async () => {
    await seedCache(true);
    const { ws } = makeWs();
    handleWbAwareness(ws, {
      type: "artifact:wb_awareness",
      artifactId,
      clientId: "c1",
      state: Buffer.from("a").toString("base64"),
    });
    expect(db.query.artifacts.findFirst).not.toHaveBeenCalled();
    expect(broadcastArtifactEvent).toHaveBeenCalledWith(
      serverId,
      channelId,
      null,
      expect.objectContaining({
        type: "artifact:wb_awareness",
        artifactId,
        clientId: "c1",
        editorId: userId,
      }),
    );
  });
});

describe("invalidateWhiteboardPermCacheForUser", () => {
  it("drops the user's perm cache so subsequent ops require a fresh subscribe", async () => {
    await seedCache(true);
    invalidateWhiteboardPermCacheForUser(userId);

    const { ws } = makeWs();
    await handleWbOp(ws, {
      type: "artifact:wb_op",
      artifactId,
      update: Buffer.from("hi").toString("base64"),
      originClientId: "abc",
    });
    expect(broadcastArtifactEvent).not.toHaveBeenCalled();
  });
});
