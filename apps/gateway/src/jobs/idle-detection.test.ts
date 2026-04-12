/**
 * Idle Detection Job Tests
 *
 * Tests for the background job that transitions online users to idle,
 * including job metrics counter behavior.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../platform/logger", () => ({
  jobLog: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock("../modules/presence/service", () => ({
  checkIdleUsers: vi.fn(),
  transitionToIdle: vi.fn(),
  getUserServerIds: vi.fn(),
  getAllowedPresenceViewerIds: vi.fn(),
}));

vi.mock("../platform/pubsub", () => ({
  publishPresenceEvent: vi.fn(),
}));

import {
  startIdleDetection,
  stopIdleDetection,
  setJobMetrics,
} from "./idle-detection";
import {
  checkIdleUsers,
  transitionToIdle,
  getUserServerIds,
  getAllowedPresenceViewerIds,
} from "../modules/presence/service";

describe("idle detection metrics", () => {
  const mockJobMetrics = {
    completed: { inc: vi.fn() },
    failed: { inc: vi.fn() },
    duration: { observe: vi.fn() },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    setJobMetrics(mockJobMetrics);
    // Default: no idle users
    (checkIdleUsers as any).mockResolvedValue([]);
  });

  afterEach(() => {
    stopIdleDetection();
    setJobMetrics(null as any);
    vi.useRealTimers();
  });

  it("increments completed counter on success", async () => {
    startIdleDetection();
    await vi.advanceTimersByTimeAsync(0);

    expect(mockJobMetrics.completed.inc).toHaveBeenCalledWith({
      type: "idle_detection",
    });
    expect(mockJobMetrics.failed.inc).not.toHaveBeenCalled();
  });

  it("increments completed counter when users are transitioned", async () => {
    (checkIdleUsers as any).mockResolvedValue(["user-1", "user-2"]);
    (transitionToIdle as any).mockResolvedValue(undefined);
    (getUserServerIds as any).mockResolvedValue(["server-1"]);
    (getAllowedPresenceViewerIds as any).mockResolvedValue(["user-3"]);

    startIdleDetection();
    await vi.advanceTimersByTimeAsync(0);

    expect(transitionToIdle).toHaveBeenCalledTimes(2);
    expect(mockJobMetrics.completed.inc).toHaveBeenCalledWith({
      type: "idle_detection",
    });
    expect(mockJobMetrics.failed.inc).not.toHaveBeenCalled();
  });

  it("increments failed counter on error", async () => {
    (checkIdleUsers as any).mockRejectedValue(new Error("Redis error"));

    startIdleDetection();
    await vi.advanceTimersByTimeAsync(0);

    expect(mockJobMetrics.failed.inc).toHaveBeenCalledWith({
      type: "idle_detection",
    });
    expect(mockJobMetrics.completed.inc).not.toHaveBeenCalled();
  });

  it("observes duration on every successful run", async () => {
    startIdleDetection();
    await vi.advanceTimersByTimeAsync(0);

    expect(mockJobMetrics.duration.observe).toHaveBeenCalledWith(
      { type: "idle_detection" },
      expect.any(Number),
    );
  });

  it("observes duration even on failure", async () => {
    (checkIdleUsers as any).mockRejectedValue(new Error("Redis error"));

    startIdleDetection();
    await vi.advanceTimersByTimeAsync(0);

    expect(mockJobMetrics.duration.observe).toHaveBeenCalledWith(
      { type: "idle_detection" },
      expect.any(Number),
    );
  });

  it("does not run duplicate intervals", async () => {
    startIdleDetection();
    await vi.advanceTimersByTimeAsync(0);

    // Second call should be a no-op (warns and returns)
    startIdleDetection();
    await vi.advanceTimersByTimeAsync(0);

    // Only one immediate invocation should have happened
    expect(checkIdleUsers).toHaveBeenCalledTimes(1);
  });
});
