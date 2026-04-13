// Embedding service — public API for queueing and querying embeddings

import { getRedis } from "@commune/utils/redis";
import { embedOne, getEmbeddingPrefix } from "./embedding-client";
import crypto from "crypto";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "embeddings"]);

const QUEUE_KEY = "embed:queue";

export interface EmbeddingJob {
  sourceType: "message" | "artifact";
  sourceId: string;
}

/**
 * Queue an item for embedding (fire-and-forget).
 */
export async function queueEmbedding(
  sourceType: "message" | "artifact",
  sourceId: string,
): Promise<void> {
  if (process.env.VECTOR_SEARCH_ENABLED !== "true") return;

  try {
    const redis = getRedis();
    const job: EmbeddingJob = { sourceType, sourceId };
    await redis.lpush(QUEUE_KEY, JSON.stringify(job));
  } catch (error) {
    log.error("Failed to queue embedding", { error });
  }
}

/**
 * Remove embeddings for a deleted source.
 */
export async function removeEmbedding(
  sourceType: "message" | "artifact",
  sourceId: string,
): Promise<void> {
  if (process.env.VECTOR_SEARCH_ENABLED !== "true") return;

  try {
    const { db, embeddings, and, eq } = await import("@commune/db");
    await db
      .delete(embeddings)
      .where(
        and(
          eq(embeddings.sourceType, sourceType),
          eq(embeddings.sourceId, sourceId),
        ),
      );
  } catch (error) {
    log.error("Failed to remove embedding", { error });
  }
}

/**
 * Embed a search query for vector comparison.
 */
export async function embedQuery(text: string): Promise<number[]> {
  return embedOne(`${getEmbeddingPrefix("query")}${text}`);
}

/**
 * Compute SHA-256 hash of content for deduplication.
 */
export function contentHash(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex");
}

/**
 * Chunk long text for embedding. For texts under maxChars, returns a single chunk.
 * For longer texts, splits at sentence boundaries with overlap.
 */
export function chunkText(
  text: string,
  maxChars: number = 16000,
  overlapChars: number = 800,
): string[] {
  if (text.length <= maxChars * 1.5) {
    return [text];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = start + maxChars;

    if (end < text.length) {
      // Try to break at sentence boundary
      const slice = text.slice(start, end + 200);
      const lastSentenceEnd = Math.max(
        slice.lastIndexOf(". "),
        slice.lastIndexOf(".\n"),
        slice.lastIndexOf("? "),
        slice.lastIndexOf("! "),
      );

      if (lastSentenceEnd > maxChars * 0.5) {
        end = start + lastSentenceEnd + 1;
      }
    } else {
      end = text.length;
    }

    chunks.push(text.slice(start, end));
    start = end - overlapChars;

    if (start >= text.length) break;
  }

  return chunks;
}
