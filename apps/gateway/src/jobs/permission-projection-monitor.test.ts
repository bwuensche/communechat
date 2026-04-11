import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const { mockError, mockWarn, mockInfo } = vi.hoisted(() => ({
  mockError: vi.fn(),
  mockWarn: vi.fn(),
  mockInfo: vi.fn(),
}));

vi.mock("../platform/logger", () => ({
  jobLog: {
    error: mockError,
    warn: mockWarn,
    info: mockInfo,
    debug: vi.fn(),
  },
}));

vi.mock("@commune/db", () => ({
  db: {
    execute: vi.fn(),
  },
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  }),
}));

import { db } from "@commune/db";
import {
  checkPermissionProjectionHealth,
  collectPermissionProjectionHealthSnapshot,
  startPermissionProjectionMonitor,
  stopPermissionProjectionMonitor,
} from "./permission-projection-monitor";

describe("permission projection monitor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  afterEach(() => {
    stopPermissionProjectionMonitor();
  });

  it("collects missing/stale counts and age metrics", async () => {
    const executeMock = db.execute as ReturnType<typeof vi.fn>;
    executeMock
      .mockResolvedValueOnce([{ count: "2" }])
      .mockResolvedValueOnce([{ count: "5" }])
      .mockResolvedValueOnce([{ count: "7" }])
      .mockResolvedValueOnce([{ count: "11" }])
      .mockResolvedValueOnce([{ age_minutes: "42.5" }])
      .mockResolvedValueOnce([{ age_minutes: "13.25" }]);

    const snapshot = await collectPermissionProjectionHealthSnapshot(30);

    expect(snapshot.missingServerRows).toBe(2);
    expect(snapshot.missingChannelRows).toBe(5);
    expect(snapshot.staleServerRows).toBe(7);
    expect(snapshot.staleChannelRows).toBe(11);
    expect(snapshot.oldestServerProjectionMinutes).toBe(42.5);
    expect(snapshot.oldestChannelProjectionMinutes).toBe(13.25);
    expect(snapshot.staleThresholdMinutes).toBe(30);
  });

  it("logs errors and warnings when projection health is degraded", async () => {
    const executeMock = db.execute as ReturnType<typeof vi.fn>;
    executeMock
      .mockResolvedValueOnce([{ count: "1" }])
      .mockResolvedValueOnce([{ count: "3" }])
      .mockResolvedValueOnce([{ count: "2" }])
      .mockResolvedValueOnce([{ count: "4" }])
      .mockResolvedValueOnce([{ age_minutes: "65" }])
      .mockResolvedValueOnce([{ age_minutes: "55" }]);

    const snapshot = await checkPermissionProjectionHealth();

    expect(snapshot).not.toBeNull();
    expect(mockError).toHaveBeenCalledWith(
      "Missing projection rows",
      expect.objectContaining({
        missingServerRows: 1,
        missingChannelRows: 3,
      }),
    );
    expect(mockWarn).toHaveBeenCalledWith(
      "Stale projection rows detected",
      expect.objectContaining({
        staleServerRows: 2,
        staleChannelRows: 4,
      }),
    );
  });

  it("starts and stops monitor interval exactly once", async () => {
    vi.useFakeTimers();
    const executeMock = db.execute as ReturnType<typeof vi.fn>;
    executeMock.mockResolvedValue([{ count: "0" }]);

    const setIntervalSpy = vi.spyOn(global, "setInterval");
    const clearIntervalSpy = vi.spyOn(global, "clearInterval");

    startPermissionProjectionMonitor();
    startPermissionProjectionMonitor();

    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(mockWarn).toHaveBeenCalledWith(
      "Permission projection monitor already running",
    );

    stopPermissionProjectionMonitor();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
  });
});
