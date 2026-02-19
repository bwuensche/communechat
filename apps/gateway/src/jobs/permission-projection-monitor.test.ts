import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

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

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const snapshot = await checkPermissionProjectionHealth();

    expect(snapshot).not.toBeNull();
    expect(errorSpy).toHaveBeenCalledWith(
      "[PermissionProjectionMonitor] Missing projection rows",
      expect.objectContaining({
        missingServerRows: 1,
        missingChannelRows: 3,
      }),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      "[PermissionProjectionMonitor] Stale projection rows detected",
      expect.objectContaining({
        staleServerRows: 2,
        staleChannelRows: 4,
      }),
    );

    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("starts and stops monitor interval exactly once", async () => {
    vi.useFakeTimers();
    const executeMock = db.execute as ReturnType<typeof vi.fn>;
    executeMock.mockResolvedValue([{ count: "0" }]);

    const setIntervalSpy = vi.spyOn(global, "setInterval");
    const clearIntervalSpy = vi.spyOn(global, "clearInterval");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    startPermissionProjectionMonitor();
    startPermissionProjectionMonitor();

    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "[PermissionProjectionMonitor] Already running",
    );

    stopPermissionProjectionMonitor();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    warnSpy.mockRestore();
  });
});
