/**
 * Cleanup Deleted Servers Job Tests
 *
 * Tests for hard-deleting servers that were soft-deleted 30+ days ago,
 * including job metrics counter behavior.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../platform/logger", () => ({
  jobLog: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

vi.mock("@commune/db", () => ({
  db: {
    delete: vi.fn(),
  },
  servers: { id: "id", deletedAt: "deletedAt" },
}));

vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => args),
  isNotNull: vi.fn((col: string) => `isNotNull(${col})`),
  lt: vi.fn((col: string, val: unknown) => `lt(${col}, ${val})`),
}));

import {
  cleanupDeletedServers,
  setJobMetrics,
} from "./cleanup-deleted-servers";
import { db } from "@commune/db";

function setupDeleteChain(result: unknown[]) {
  const mockReturning = vi.fn().mockResolvedValue(result);
  const mockWhere = vi.fn().mockReturnValue({ returning: mockReturning });
  (db.delete as any).mockReturnValue({ where: mockWhere });
}

describe("cleanupDeletedServers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupDeleteChain([]);
  });

  it("should delete servers that were soft-deleted over 30 days ago", async () => {
    setupDeleteChain([{ id: "s1" }, { id: "s2" }]);

    await cleanupDeletedServers();

    expect(db.delete).toHaveBeenCalled();
  });

  it("should not throw on errors", async () => {
    (db.delete as any).mockReturnValue({
      where: vi.fn(() => {
        throw new Error("DB error");
      }),
    });

    await expect(cleanupDeletedServers()).resolves.toBeUndefined();
  });
});

describe("cleanupDeletedServers metrics", () => {
  const mockJobMetrics = {
    completed: { inc: vi.fn() },
    failed: { inc: vi.fn() },
    duration: { observe: vi.fn() },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setJobMetrics(mockJobMetrics);
    setupDeleteChain([]);
  });

  afterEach(() => {
    setJobMetrics(null as any);
  });

  it("increments completed counter on success", async () => {
    await cleanupDeletedServers();

    expect(mockJobMetrics.completed.inc).toHaveBeenCalledWith({
      type: "cleanup_deleted_servers",
    });
    expect(mockJobMetrics.failed.inc).not.toHaveBeenCalled();
  });

  it("increments completed counter when servers are deleted", async () => {
    setupDeleteChain([{ id: "s1" }, { id: "s2" }]);

    await cleanupDeletedServers();

    expect(mockJobMetrics.completed.inc).toHaveBeenCalledWith({
      type: "cleanup_deleted_servers",
    });
    expect(mockJobMetrics.failed.inc).not.toHaveBeenCalled();
  });

  it("increments failed counter on error", async () => {
    (db.delete as any).mockReturnValue({
      where: vi.fn(() => {
        throw new Error("DB error");
      }),
    });

    await cleanupDeletedServers();

    expect(mockJobMetrics.failed.inc).toHaveBeenCalledWith({
      type: "cleanup_deleted_servers",
    });
    expect(mockJobMetrics.completed.inc).not.toHaveBeenCalled();
  });

  it("observes duration on every successful run", async () => {
    await cleanupDeletedServers();

    expect(mockJobMetrics.duration.observe).toHaveBeenCalledWith(
      { type: "cleanup_deleted_servers" },
      expect.any(Number),
    );
  });

  it("observes duration even on failure", async () => {
    (db.delete as any).mockReturnValue({
      where: vi.fn(() => {
        throw new Error("DB error");
      }),
    });

    await cleanupDeletedServers();

    expect(mockJobMetrics.duration.observe).toHaveBeenCalledWith(
      { type: "cleanup_deleted_servers" },
      expect.any(Number),
    );
  });
});
