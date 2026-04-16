// Embedding worker — consumes Redis queue and generates embeddings

import { getRedis } from "@commune/utils/redis";
import {
  db,
  embeddings,
  messages,
  artifacts,
  eq,
  and,
  sql,
  EMBEDDING_DIMENSIONS,
} from "@commune/db";
import {
  embed as embedBatch,
  getEmbeddingPrefix,
  EMBEDDING_MODEL,
} from "./embedding-client";
import { contentHash, chunkText, type EmbeddingJob } from "./embedding-service";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "embeddings"]);

const QUEUE_KEY = "embed:queue";
const FAILED_KEY = "embed:failed";
const BATCH_SIZE = 10;

/**
 * Start the embedding worker. Runs indefinitely, processing jobs from Redis queue.
 */
export async function startEmbeddingWorker(): Promise<void> {
  if (process.env.VECTOR_SEARCH_ENABLED !== "true") {
    log.info("Vector search disabled, worker not started");
    return;
  }

  log.info("Starting embedding worker");

  const redis = getRedis().duplicate();

  // Main processing loop
  while (true) {
    try {
      // Collect a batch of jobs
      const jobs: EmbeddingJob[] = [];

      // Block-wait for the first job (up to 5 seconds)
      const first = await redis.brpop(QUEUE_KEY, 5);
      if (!first) continue;

      try {
        jobs.push(JSON.parse(first[1]) as EmbeddingJob);
      } catch {
        continue;
      }

      // Try to grab more jobs (non-blocking) up to BATCH_SIZE
      while (jobs.length < BATCH_SIZE) {
        const next = await redis.rpop(QUEUE_KEY);
        if (!next) break;
        try {
          jobs.push(JSON.parse(next) as EmbeddingJob);
        } catch {
          // Skip malformed jobs
        }
      }

      await processBatch(jobs);
    } catch (error) {
      log.error("Error in processing loop", { error });
      // Back off on error
      await new Promise((r) => {
        setTimeout(r, 2000);
      });
    }
  }
}

/**
 * Process a batch of embedding jobs.
 */
async function processBatch(jobs: EmbeddingJob[]): Promise<void> {
  // 1. Fetch source content for each job
  const jobsWithContent: Array<{
    job: EmbeddingJob;
    text: string;
    chunks: string[];
  }> = [];

  for (const job of jobs) {
    try {
      const text = await fetchSourceContent(job);
      if (!text) continue;

      const chunks = job.sourceType === "artifact" ? chunkText(text) : [text];

      jobsWithContent.push({ job, text, chunks });
    } catch (error) {
      log.error("Failed to fetch content for embedding", {
        sourceType: job.sourceType,
        sourceId: job.sourceId,
        error,
      });
      await pushToFailed(job, String(error));
    }
  }

  if (jobsWithContent.length === 0) return;

  // 2. Flatten all chunks for batch embedding
  const allTexts: string[] = [];
  const chunkMap: Array<{ jobIdx: number; chunkIdx: number }> = [];

  for (let i = 0; i < jobsWithContent.length; i++) {
    // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
    const { chunks } = jobsWithContent[i]!;
    const prefix = getEmbeddingPrefix("document");

    for (let c = 0; c < chunks.length; c++) {
      // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
      allTexts.push(prefix + chunks[c]!);
      chunkMap.push({ jobIdx: i, chunkIdx: c });
    }
  }

  // 3. Generate embeddings
  let allEmbeddings: number[][];
  try {
    allEmbeddings = await embedBatch(allTexts);
  } catch (error) {
    log.error("Batch embedding failed", { error });
    // Push all jobs to failed queue
    for (const { job } of jobsWithContent) {
      await pushToFailed(job, String(error));
    }
    return;
  }

  // 4. Upsert embeddings into database

  for (let i = 0; i < chunkMap.length; i++) {
    // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
    const entry = chunkMap[i]!;
    const { job, chunks } = jobsWithContent[entry.jobIdx]!;
    // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
    const embeddingVector = allEmbeddings[i];
    const chunkContent = chunks[entry.chunkIdx]!;

    if (!embeddingVector) continue;

    const hash = contentHash(chunkContent);

    try {
      // Check if embedding already exists with same content hash
      const existing = await db
        .select({ contentHash: embeddings.contentHash })
        .from(embeddings)
        .where(
          and(
            eq(embeddings.sourceType, job.sourceType),
            eq(embeddings.sourceId, job.sourceId),
            eq(embeddings.chunkIndex, entry.chunkIdx),
          ),
        )
        .limit(1);

      // eslint-disable-next-line security/detect-possible-timing-attacks -- contentHash is a deduplication guard (SHA-256 of chunk text), not a secret/token. No timing oracle exists: an attacker cannot influence which branch is taken to gain information about a secret value.
      if (existing[0]?.contentHash === hash) {
        // Content unchanged, skip
        continue;
      }

      // Upsert: delete old + insert new (simpler than ON CONFLICT with vector)
      await db
        .delete(embeddings)
        .where(
          and(
            eq(embeddings.sourceType, job.sourceType),
            eq(embeddings.sourceId, job.sourceId),
            eq(embeddings.chunkIndex, entry.chunkIdx),
          ),
        );

      if (embeddingVector.length !== EMBEDDING_DIMENSIONS) {
        log.error("Embedding dimension mismatch", {
          expected: EMBEDDING_DIMENSIONS,
          got: embeddingVector.length,
          model: EMBEDDING_MODEL,
          sourceId: job.sourceId,
        });
        continue;
      }

      await db.insert(embeddings).values({
        sourceType: job.sourceType,
        sourceId: job.sourceId,
        chunkIndex: entry.chunkIdx,
        contentHash: hash,
        embedding: embeddingVector,
        model: EMBEDDING_MODEL,
      });
    } catch (error) {
      log.error("Failed to upsert embedding", {
        sourceType: job.sourceType,
        sourceId: job.sourceId,
        error,
      });
    }
  }

  // 5. Clean up stale chunks (if artifact was shortened)
  for (const { job, chunks } of jobsWithContent) {
    if (chunks.length > 1 || job.sourceType === "artifact") {
      try {
        await db
          .delete(embeddings)
          .where(
            and(
              eq(embeddings.sourceType, job.sourceType),
              eq(embeddings.sourceId, job.sourceId),
              sql`${embeddings.chunkIndex} >= ${chunks.length}`,
            ),
          );
      } catch {
        // Non-critical
      }
    }
  }
}

/**
 * Fetch the text content for a source item.
 */
async function fetchSourceContent(job: EmbeddingJob): Promise<string | null> {
  if (job.sourceType === "message") {
    const msg = await db.query.messages.findFirst({
      where: eq(messages.id, job.sourceId),
      columns: { content: true, deletedAt: true },
    });
    if (!msg || msg.deletedAt) return null;
    // Skip very short messages (not useful for semantic search)
    if (msg.content.length < 10) return null;
    return msg.content;
  }

  if (job.sourceType === "artifact") {
    const artifact = await db.query.artifacts.findFirst({
      where: eq(artifacts.id, job.sourceId),
      columns: { title: true, summary: true, content: true },
    });
    if (!artifact) return null;
    // Combine title + summary + content for embedding
    const parts = [artifact.title];
    if (artifact.summary) parts.push(artifact.summary);
    parts.push(artifact.content);
    return parts.join("\n\n");
  }

  return null;
}

/**
 * Push a failed job to the failed queue for later inspection.
 */
async function pushToFailed(job: EmbeddingJob, reason: string): Promise<void> {
  try {
    const redis = getRedis();
    await redis.lpush(
      FAILED_KEY,
      JSON.stringify({
        ...job,
        error: reason,
        failedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Last resort - just log
    log.error("Failed to push to failed queue", {
      sourceType: job.sourceType,
      sourceId: job.sourceId,
    });
  }
}
