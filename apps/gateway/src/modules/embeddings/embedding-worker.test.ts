// Embedding worker tests — structured log emission verification
//
// The worker uses an infinite loop (startEmbeddingWorker), so we test it by:
// 1. Letting the first brpop return a job
// 2. Making the second brpop hang forever (never resolve)
// 3. Racing the worker against a short timer, then asserting logs

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Mock logger before other mocks
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@commune/utils/logger", () => ({
  getLogger: () => mockLogger,
  createLogger: () => mockLogger,
}));

// Mock embedding client
const mockEmbedBatch = vi.hoisted(() => vi.fn());
vi.mock("./embedding-client", () => ({
  embed: (...args: unknown[]) => mockEmbedBatch(...args),
  embedOne: vi.fn(),
  // `getEmbeddingPrefix` is called by the worker before every embed; stub as
  // a no-op so tests don't need to track the nomic-embed task prefix.
  getEmbeddingPrefix: vi.fn(() => ""),
  EMBEDDING_PROVIDER: "tei",
  EMBEDDING_MODEL: "tei-model",
}));

// Mock embedding service helpers
vi.mock("./embedding-service", () => ({
  contentHash: (text: string) => `hash-${text.slice(0, 8)}`,
  chunkText: (text: string) => [text],
}));

// Mock Redis
const mockDuplicatedRedis = vi.hoisted(() => ({
  brpop: vi.fn(),
  rpop: vi.fn(),
  lpush: vi.fn(),
}));
const mockRedis = vi.hoisted(() => ({
  duplicate: () => mockDuplicatedRedis,
  lpush: vi.fn(),
}));
vi.mock("@commune/utils/redis", () => ({
  getRedis: () => mockRedis,
}));

// Mock DB — use vi.hoisted() so these are available in the vi.mock factory
const {
  mockDbSelect,
  mockDbInsert,
  mockDbDelete,
  mockDbQueryMessages,
  mockDbQueryArtifacts,
} = vi.hoisted(() => ({
  mockDbSelect: vi.fn(),
  mockDbInsert: vi.fn(),
  mockDbDelete: vi.fn(),
  mockDbQueryMessages: { findFirst: vi.fn() },
  mockDbQueryArtifacts: { findFirst: vi.fn() },
}));
vi.mock("@commune/db", () => ({
  db: {
    query: {
      messages: mockDbQueryMessages,
      artifacts: mockDbQueryArtifacts,
    },
    select: mockDbSelect,
    insert: mockDbInsert,
    delete: mockDbDelete,
  },
  embeddings: {
    sourceType: "sourceType",
    sourceId: "sourceId",
    chunkIndex: "chunkIndex",
    contentHash: "contentHash",
  },
  messages: { id: "id" },
  artifacts: { id: "id" },
  eq: vi.fn(),
  and: vi.fn(),
  sql: vi.fn(),
  EMBEDDING_DIMENSIONS: 768,
}));

import { startEmbeddingWorker } from "./embedding-worker";

const QUEUE_KEY = "embed:queue";

/**
 * Helper: run the worker and wait until the first batch is processed.
 * The second brpop call hangs forever; we race the worker against a short timer.
 */
async function runWorkerForOneBatch(job: object): Promise<void> {
  let brpopCallCount = 0;
  mockDuplicatedRedis.brpop.mockImplementation(
    () =>
      new Promise((resolve) => {
        brpopCallCount++;
        if (brpopCallCount === 1) {
          resolve([QUEUE_KEY, JSON.stringify(job)]);
        }
        // Second+ calls: never resolve (hangs the worker in its loop)
      }),
  );
  mockDuplicatedRedis.rpop.mockResolvedValue(null);

  // Race: worker runs indefinitely, but we only need the first batch
  await Promise.race([
    startEmbeddingWorker(),
    new Promise<void>((resolve) => setTimeout(resolve, 200)),
  ]);
}

describe("embedding-worker — structured log emission", () => {
  const originalEnv = process.env.VECTOR_SEARCH_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.VECTOR_SEARCH_ENABLED = "true";
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.VECTOR_SEARCH_ENABLED;
    } else {
      process.env.VECTOR_SEARCH_ENABLED = originalEnv;
    }
  });

  it("should emit 'Embedding dimension mismatch' error log when embedding has wrong dimensions", async () => {
    const job = { sourceType: "message", sourceId: "msg-1" };

    // Mock message content fetch
    mockDbQueryMessages.findFirst.mockResolvedValue({
      content: "This is a test message for embedding",
      deletedAt: null,
    });

    // Mock existing embedding check (none found)
    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    });

    // Mock delete (for upsert)
    mockDbDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });

    // Return embedding with WRONG dimensions (should be 768, return 512)
    mockEmbedBatch.mockResolvedValue([new Array(512).fill(0.1)]);

    await runWorkerForOneBatch(job);

    expect(mockLogger.error).toHaveBeenCalledWith(
      "Embedding dimension mismatch",
      expect.objectContaining({
        expected: 768,
        got: 512,
        sourceId: "msg-1",
      }),
    );
  });

  it("should NOT emit dimension mismatch log when dimensions are correct", async () => {
    const job = { sourceType: "message", sourceId: "msg-2" };

    mockDbQueryMessages.findFirst.mockResolvedValue({
      content: "Another test message for embedding",
      deletedAt: null,
    });

    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    });

    mockDbDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    });

    mockDbInsert.mockReturnValue({
      values: vi.fn().mockResolvedValue(undefined),
    });

    // Return embedding with CORRECT dimensions (768)
    mockEmbedBatch.mockResolvedValue([new Array(768).fill(0.1)]);

    await runWorkerForOneBatch(job);

    expect(mockLogger.error).not.toHaveBeenCalledWith(
      "Embedding dimension mismatch",
      expect.anything(),
    );
  });
});
