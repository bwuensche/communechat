// Tests for the message nonces cleanup job (F062).

import { describe, it, expect, vi, beforeEach } from "vitest";

// Hoisted mocks so the vi.mock factory can reference them cleanly.
const mocks = vi.hoisted(() => {
  const state = {
    deleteResult: [] as Array<{ id: number }>,
    executeResults: [] as unknown[],
    deleteError: null as unknown,
    executeError: null as unknown,
  };
  const returningMock = vi.fn(async () => {
    if (state.deleteError !== null) throw state.deleteError;
    return state.deleteResult;
  });
  const whereMock = vi.fn(() => ({ returning: returningMock }));
  const deleteMock = vi.fn(() => ({ where: whereMock }));
  const executeMock = vi.fn(async () => {
    if (state.executeError !== null) throw state.executeError;
    return state.executeResults.shift() ?? [];
  });
  return { state, returningMock, whereMock, deleteMock, executeMock };
});

vi.mock("@commune/db", () => ({
  db: {
    delete: mocks.deleteMock,
    execute: mocks.executeMock,
  },
  messageNonces: {
    id: Symbol("id"),
    createdAt: Symbol("createdAt"),
  },
}));

vi.mock("../platform/logger", () => ({
  jobLog: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import {
  cleanupOldMessageNonces,
  cleanupOrphanedMessageNonces,
  DEFAULT_NONCE_RETENTION_DAYS,
} from "./cleanup-old-message-nonces";
import { jobLog } from "../platform/logger";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.deleteResult = [];
  mocks.state.executeResults = [];
  mocks.state.deleteError = null;
  mocks.state.executeError = null;
});

describe("cleanupOldMessageNonces", () => {
  it("exports a sane default retention window", () => {
    expect(DEFAULT_NONCE_RETENTION_DAYS).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_NONCE_RETENTION_DAYS).toBeLessThanOrEqual(90);
  });

  it("deletes rows older than retentionDays and returns the count", async () => {
    mocks.state.deleteResult = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const count = await cleanupOldMessageNonces(7);
    expect(count).toBe(3);
    expect(mocks.deleteMock).toHaveBeenCalledTimes(1);
    expect(mocks.whereMock).toHaveBeenCalledTimes(1);
    expect(mocks.returningMock).toHaveBeenCalledTimes(1);
  });

  it("logs info only when at least one row is deleted", async () => {
    mocks.state.deleteResult = [];
    const count = await cleanupOldMessageNonces(7);
    expect(count).toBe(0);
    // No info log when nothing was deleted (noisy log reduction).
    expect(jobLog.info).not.toHaveBeenCalled();
  });

  it("logs info when rows are deleted", async () => {
    mocks.state.deleteResult = [{ id: 1 }];
    await cleanupOldMessageNonces(7);
    expect(jobLog.info).toHaveBeenCalledWith(
      "Message nonces TTL cleanup completed",
      expect.objectContaining({ deleted: 1, retentionDays: 7 }),
    );
  });

  it("rejects retentionDays < 1 and returns 0 without touching the db", async () => {
    const count = await cleanupOldMessageNonces(0);
    expect(count).toBe(0);
    expect(mocks.deleteMock).not.toHaveBeenCalled();
    expect(jobLog.error).toHaveBeenCalledWith(
      "cleanupOldMessageNonces: retentionDays must be >= 1, refusing to run",
      expect.objectContaining({ retentionDays: 0 }),
    );
  });

  it("rejects negative retentionDays", async () => {
    const count = await cleanupOldMessageNonces(-1);
    expect(count).toBe(0);
    expect(mocks.deleteMock).not.toHaveBeenCalled();
  });

  it("uses the default retention window when no argument is supplied", async () => {
    mocks.state.deleteResult = [{ id: 1 }];
    await cleanupOldMessageNonces();
    expect(mocks.deleteMock).toHaveBeenCalledTimes(1);
  });

  it("returns 0 and logs error when the delete throws", async () => {
    mocks.state.deleteError = new Error("connection lost");
    const count = await cleanupOldMessageNonces(7);
    expect(count).toBe(0);
    expect(jobLog.error).toHaveBeenCalledWith(
      "Failed to run message nonces TTL cleanup",
      expect.objectContaining({ error: expect.any(Error) }),
    );
  });
});

describe("cleanupOrphanedMessageNonces", () => {
  it("runs three NOT EXISTS sweeps (channel, thread, dm)", async () => {
    // Each execute returns an array of length N for the number of orphans.
    mocks.state.executeResults = [
      [{ id: 1 }], // channel orphans
      [{ id: 2 }, { id: 3 }], // thread orphans
      [], // dm orphans
    ];
    const total = await cleanupOrphanedMessageNonces();
    expect(total).toBe(3);
    expect(mocks.executeMock).toHaveBeenCalledTimes(3);
    expect(jobLog.info).toHaveBeenCalledWith(
      "Message nonces orphan sweep completed",
      expect.objectContaining({
        channelOrphans: 1,
        threadOrphans: 2,
        dmOrphans: 0,
      }),
    );
  });

  it("returns 0 and does not log when there are no orphans", async () => {
    mocks.state.executeResults = [[], [], []];
    const total = await cleanupOrphanedMessageNonces();
    expect(total).toBe(0);
    expect(jobLog.info).not.toHaveBeenCalled();
  });

  it("returns 0 and logs error when an execute throws", async () => {
    mocks.state.executeError = new Error("bad query");
    const total = await cleanupOrphanedMessageNonces();
    expect(total).toBe(0);
    expect(jobLog.error).toHaveBeenCalledWith(
      "Failed to run message nonces orphan sweep",
      expect.objectContaining({ error: expect.any(Error) }),
    );
  });
});
