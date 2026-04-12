// Tests for orphaned file cleanup job

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(() => ({ from: vi.fn() })),
    delete: vi.fn(() => ({ where: vi.fn() })),
  },
  files: {
    id: "id",
    s3Key: "s3Key",
    thumbnailKey: "thumbnailKey",
    messageId: "messageId",
  },
  messages: { id: "id", deletedAt: "deletedAt" },
  isNotNull: vi.fn((col: string) => `isNotNull(${col})`),
  eq: vi.fn((a: string, b: string) => `eq(${a}, ${b})`),
  inArray: vi.fn(
    (col: string, vals: string[]) => `inArray(${col}, ${JSON.stringify(vals)})`,
  ),
}));

vi.mock("../platform/s3", () => ({
  deleteFile: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../platform/logger", () => ({
  jobLog: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { cleanupOrphanedFiles, setJobMetrics } from "./cleanup-orphaned-files";
import { db } from "@commune/db";
import { deleteFile as deleteFromS3 } from "../platform/s3";

function setupSelectChain(result: unknown[]) {
  const mockLimit = vi.fn().mockResolvedValue(result);
  const mockWhere = vi.fn().mockReturnValue({ limit: mockLimit });
  const mockInnerJoin = vi.fn().mockReturnValue({ where: mockWhere });
  const mockFrom = vi.fn().mockReturnValue({ innerJoin: mockInnerJoin });
  (db.select as any).mockReturnValue({ from: mockFrom });
}

describe("cleanupOrphanedFiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupSelectChain([]);
  });

  it("should do nothing when no orphaned files exist", async () => {
    await cleanupOrphanedFiles();

    expect(deleteFromS3).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("should delete S3 objects and DB records for orphaned files", async () => {
    setupSelectChain([
      {
        id: "f1",
        s3Key: "files/ch1/a.png",
        thumbnailKey: "thumbnails/ch1/a.jpg",
      },
      { id: "f2", s3Key: "files/ch1/b.pdf", thumbnailKey: null },
    ]);
    (db.delete as any).mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });

    await cleanupOrphanedFiles();

    expect(deleteFromS3).toHaveBeenCalledTimes(3);
    expect(deleteFromS3).toHaveBeenCalledWith("files/ch1/a.png");
    expect(deleteFromS3).toHaveBeenCalledWith("thumbnails/ch1/a.jpg");
    expect(deleteFromS3).toHaveBeenCalledWith("files/ch1/b.pdf");

    expect(db.delete).toHaveBeenCalled();
  });

  it("should not throw on errors", async () => {
    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn(() => {
          throw new Error("DB error");
        }),
      }),
    });

    await expect(cleanupOrphanedFiles()).resolves.toBeUndefined();
  });
});

describe("cleanupOrphanedFiles metrics", () => {
  const mockJobMetrics = {
    completed: { inc: vi.fn() },
    failed: { inc: vi.fn() },
    duration: { observe: vi.fn() },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setJobMetrics(mockJobMetrics);
    setupSelectChain([]);
  });

  afterEach(() => {
    setJobMetrics(null as any);
  });

  it("increments completed counter on success", async () => {
    await cleanupOrphanedFiles();

    expect(mockJobMetrics.completed.inc).toHaveBeenCalledWith({
      type: "cleanup_orphaned_files",
    });
    expect(mockJobMetrics.failed.inc).not.toHaveBeenCalled();
  });

  it("increments completed counter when orphaned files are cleaned", async () => {
    setupSelectChain([
      { id: "f1", s3Key: "files/ch1/a.png", thumbnailKey: null },
    ]);
    (db.delete as any).mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });

    await cleanupOrphanedFiles();

    expect(mockJobMetrics.completed.inc).toHaveBeenCalledWith({
      type: "cleanup_orphaned_files",
    });
    expect(mockJobMetrics.failed.inc).not.toHaveBeenCalled();
  });

  it("increments failed counter on error", async () => {
    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn(() => {
          throw new Error("DB error");
        }),
      }),
    });

    await cleanupOrphanedFiles();

    expect(mockJobMetrics.failed.inc).toHaveBeenCalledWith({
      type: "cleanup_orphaned_files",
    });
    expect(mockJobMetrics.completed.inc).not.toHaveBeenCalled();
  });

  it("observes duration on every successful run", async () => {
    await cleanupOrphanedFiles();

    expect(mockJobMetrics.duration.observe).toHaveBeenCalledWith(
      { type: "cleanup_orphaned_files" },
      expect.any(Number),
    );
  });

  it("observes duration even on failure", async () => {
    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn(() => {
          throw new Error("DB error");
        }),
      }),
    });

    await cleanupOrphanedFiles();

    expect(mockJobMetrics.duration.observe).toHaveBeenCalledWith(
      { type: "cleanup_orphaned_files" },
      expect.any(Number),
    );
  });
});
