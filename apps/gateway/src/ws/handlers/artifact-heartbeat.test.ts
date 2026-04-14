// F063: Unit tests for the artifact:heartbeat WS handler.
//
// The handler is intentionally tiny — these tests pin the critical behaviors:
//   • match → extends TTL, no throw, no return value
//   • mismatch/not-held → silently dropped (no throw)
//   • redis error → swallowed, no throw (must not tear down WS)
//   • malformed payload → silently dropped without calling Redis

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../modules/agents/artifact-lock-redis", () => ({
  extendArtifactLockTTL: vi.fn(),
}));

vi.mock("../../platform/logger", () => ({
  wsLog: {
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { handleArtifactHeartbeat } from "./artifact-heartbeat";
import { extendArtifactLockTTL } from "../../modules/agents/artifact-lock-redis";
import { wsLog } from "../../platform/logger";

const userId = "00000000-0000-0000-0000-000000000001";
const artifactId = "00000000-0000-0000-0000-00000000aaaa";

describe("handleArtifactHeartbeat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls extendArtifactLockTTL with the caller's userId (Lua CAS holder check)", async () => {
    vi.mocked(extendArtifactLockTTL).mockResolvedValue({
      status: "extended",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    await handleArtifactHeartbeat(userId, { artifactId });

    expect(extendArtifactLockTTL).toHaveBeenCalledTimes(1);
    expect(extendArtifactLockTTL).toHaveBeenCalledWith(artifactId, userId);
  });

  it("returns void (no response) on a successful TTL extend", async () => {
    vi.mocked(extendArtifactLockTTL).mockResolvedValue({
      status: "extended",
      expiresAt: new Date().toISOString(),
    });

    const result = await handleArtifactHeartbeat(userId, { artifactId });

    expect(result).toBeUndefined();
    expect(wsLog.warn).not.toHaveBeenCalled();
  });

  it("silently drops when caller is not the lock holder (I-003)", async () => {
    vi.mocked(extendArtifactLockTTL).mockResolvedValue({
      status: "not_holder",
    });

    await expect(
      handleArtifactHeartbeat(userId, { artifactId }),
    ).resolves.toBeUndefined();

    // No warn/error log — this is a normal "stale client" path, not an incident.
    expect(wsLog.warn).not.toHaveBeenCalled();
    expect(wsLog.error).not.toHaveBeenCalled();
    // Debug is fine — operators may want to see these during investigation.
    expect(wsLog.debug).toHaveBeenCalled();
  });

  it("silently drops when lock does not exist", async () => {
    vi.mocked(extendArtifactLockTTL).mockResolvedValue({
      status: "not_held",
    });

    await expect(
      handleArtifactHeartbeat(userId, { artifactId }),
    ).resolves.toBeUndefined();
    expect(wsLog.warn).not.toHaveBeenCalled();
  });

  it("silently drops without calling Redis when artifactId is missing", async () => {
    await handleArtifactHeartbeat(userId, {
      artifactId: undefined as unknown as string,
    });

    expect(extendArtifactLockTTL).not.toHaveBeenCalled();
  });

  it("silently drops without calling Redis when artifactId is not a string", async () => {
    await handleArtifactHeartbeat(userId, {
      artifactId: 123 as unknown as string,
    });

    expect(extendArtifactLockTTL).not.toHaveBeenCalled();
  });

  it("swallows Redis errors and logs at warn (must not tear down the WS)", async () => {
    vi.mocked(extendArtifactLockTTL).mockRejectedValue(new Error("redis down"));

    await expect(
      handleArtifactHeartbeat(userId, { artifactId }),
    ).resolves.toBeUndefined();

    expect(wsLog.warn).toHaveBeenCalledTimes(1);
    expect(wsLog.warn).toHaveBeenCalledWith(
      "Artifact heartbeat failed",
      expect.objectContaining({ userId, artifactId }),
    );
  });
});
