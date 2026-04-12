#!/usr/bin/env bun
// F051: Backfill embeddings for existing messages and artifacts
//
// Usage:
//   cd /path/to/commune
//   bun run infrastructure/scripts/backfill-embeddings.ts [--batch-size=50] [--cursor=<uuid>] [--type=message|artifact]
//
// Prerequisites:
//   - Ollama running with nomic-embed-text model pulled
//   - VECTOR_SEARCH_ENABLED=true in environment
//   - DATABASE_URL set

import {
  db,
  messages,
  artifacts,
  embeddings,
  EMBEDDING_DIMENSIONS,
} from "@commune/db";
import { sql, eq, and, isNull, gt } from "drizzle-orm";
import crypto from "crypto";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "nomic-embed-text";
const BATCH_SIZE = parseInt(
  process.argv.find((a) => a.startsWith("--batch-size="))?.split("=")[1] ??
    "50",
);
const TYPE_FILTER = process.argv
  .find((a) => a.startsWith("--type="))
  ?.split("=")[1] as "message" | "artifact" | undefined;
const CURSOR = process.argv
  .find((a) => a.startsWith("--cursor="))
  ?.split("=")[1];

// Rate limit: ~20ms per embedding, batch of 10 = ~200ms per batch API call
const RATE_LIMIT_MS = 200;

interface OllamaEmbedResponse {
  embeddings: number[][];
}

async function embed(texts: string[]): Promise<number[][]> {
  const response = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: texts }),
  });

  if (!response.ok) {
    throw new Error(`Ollama embed failed: ${response.status}`);
  }

  const data = (await response.json()) as OllamaEmbedResponse;
  return data.embeddings;
}

function contentHash(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex");
}

async function backfillMessages(cursor?: string): Promise<void> {
  console.log("=== Backfilling message embeddings ===");
  let processedCount = 0;
  let skippedCount = 0;
  let currentCursor = cursor;

  while (true) {
    // Fetch batch of messages that don't have embeddings yet
    const conditions = [
      isNull(messages.deletedAt),
      sql`LENGTH(${messages.content}) >= 10`,
    ];

    if (currentCursor) {
      conditions.push(gt(messages.id, currentCursor));
    }

    const batch = await db
      .select({ id: messages.id, content: messages.content })
      .from(messages)
      .where(and(...conditions))
      .orderBy(messages.id)
      .limit(BATCH_SIZE);

    if (batch.length === 0) {
      break;
    }

    // Check which already have embeddings
    const ids = batch.map((m) => m.id);
    const existing = await db
      .select({ sourceId: embeddings.sourceId })
      .from(embeddings)
      .where(
        and(
          eq(embeddings.sourceType, "message"),
          sql`${embeddings.sourceId} = ANY(${ids})`,
        ),
      );
    const existingSet = new Set(existing.map((e) => e.sourceId));

    // Filter to only unembedded messages
    const toEmbed = batch.filter((m) => !existingSet.has(m.id));
    skippedCount += batch.length - toEmbed.length;

    if (toEmbed.length > 0) {
      // Process in sub-batches of 10 for the embedding API
      for (let i = 0; i < toEmbed.length; i += 10) {
        const subBatch = toEmbed.slice(i, i + 10);
        const texts = subBatch.map((m) => `search_document: ${m.content}`);

        try {
          const vectors = await embed(texts);

          // Insert embeddings
          for (let j = 0; j < subBatch.length; j++) {
            const msg = subBatch[j]!;
            const vector = vectors[j];
            if (!vector) continue;

            if (vector.length !== EMBEDDING_DIMENSIONS) {
              console.error(
                `Dimension mismatch: expected ${EMBEDDING_DIMENSIONS}, got ${vector.length} (message ${msg.id})`,
              );
              continue;
            }

            await db.insert(embeddings).values({
              sourceType: "message",
              sourceId: msg.id,
              chunkIndex: 0,
              contentHash: contentHash(msg.content),
              embedding: vector,
              model: EMBEDDING_MODEL,
            });
          }

          processedCount += subBatch.length;
        } catch (error) {
          console.error(`Failed to embed batch starting at index ${i}:`, error);
        }

        // Rate limit
        await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
      }
    }

    currentCursor = batch[batch.length - 1]!.id;

    if (processedCount % 500 === 0 || batch.length < BATCH_SIZE) {
      console.log(
        `Progress: ${processedCount} embedded, ${skippedCount} skipped, cursor: ${currentCursor}`,
      );
    }

    if (batch.length < BATCH_SIZE) break;
  }

  console.log(
    `Messages complete: ${processedCount} embedded, ${skippedCount} skipped`,
  );
}

async function backfillArtifacts(cursor?: string): Promise<void> {
  console.log("=== Backfilling artifact embeddings ===");
  let processedCount = 0;
  let skippedCount = 0;
  let currentCursor = cursor;

  while (true) {
    const conditions: any[] = [];
    if (currentCursor) {
      conditions.push(gt(artifacts.id, currentCursor));
    }

    const batch = await db
      .select({
        id: artifacts.id,
        title: artifacts.title,
        summary: artifacts.summary,
        content: artifacts.content,
      })
      .from(artifacts)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(artifacts.id)
      .limit(BATCH_SIZE);

    if (batch.length === 0) break;

    const ids = batch.map((a) => a.id);
    const existing = await db
      .select({ sourceId: embeddings.sourceId })
      .from(embeddings)
      .where(
        and(
          eq(embeddings.sourceType, "artifact"),
          sql`${embeddings.sourceId} = ANY(${ids})`,
        ),
      );
    const existingSet = new Set(existing.map((e) => e.sourceId));

    const toEmbed = batch.filter((a) => !existingSet.has(a.id));
    skippedCount += batch.length - toEmbed.length;

    if (toEmbed.length > 0) {
      for (let i = 0; i < toEmbed.length; i += 10) {
        const subBatch = toEmbed.slice(i, i + 10);
        const texts = subBatch.map((a) => {
          const parts = [a.title];
          if (a.summary) parts.push(a.summary);
          parts.push(a.content);
          return `search_document: ${parts.join("\n\n")}`;
        });

        try {
          const vectors = await embed(texts);

          for (let j = 0; j < subBatch.length; j++) {
            const artifact = subBatch[j]!;
            const vector = vectors[j];
            if (!vector) continue;

            const fullText = [
              artifact.title,
              artifact.summary,
              artifact.content,
            ]
              .filter(Boolean)
              .join("\n\n");

            if (vector.length !== EMBEDDING_DIMENSIONS) {
              console.error(
                `Dimension mismatch: expected ${EMBEDDING_DIMENSIONS}, got ${vector.length} (artifact ${artifact.id})`,
              );
              continue;
            }

            await db.insert(embeddings).values({
              sourceType: "artifact",
              sourceId: artifact.id,
              chunkIndex: 0,
              contentHash: contentHash(fullText),
              embedding: vector,
              model: EMBEDDING_MODEL,
            });
          }

          processedCount += subBatch.length;
        } catch (error) {
          console.error(`Failed to embed artifact batch:`, error);
        }

        await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
      }
    }

    currentCursor = batch[batch.length - 1]!.id;

    if (batch.length < BATCH_SIZE) break;
  }

  console.log(
    `Artifacts complete: ${processedCount} embedded, ${skippedCount} skipped`,
  );
}

async function main(): Promise<void> {
  console.log(
    `Backfill embeddings — model: ${EMBEDDING_MODEL}, batch: ${BATCH_SIZE}`,
  );

  // Verify Ollama is available
  try {
    const response = await fetch(`${OLLAMA_URL}/api/tags`);
    if (!response.ok) throw new Error(`Status ${response.status}`);
    console.log("Ollama is available");
  } catch {
    console.error("Ollama is not available at", OLLAMA_URL);
    process.exit(1);
  }

  if (!TYPE_FILTER || TYPE_FILTER === "message") {
    await backfillMessages(TYPE_FILTER === "message" ? CURSOR : undefined);
  }

  if (!TYPE_FILTER || TYPE_FILTER === "artifact") {
    await backfillArtifacts(TYPE_FILTER === "artifact" ? CURSOR : undefined);
  }

  console.log("Backfill complete!");
  process.exit(0);
}

main().catch((error) => {
  console.error("Backfill failed:", error);
  process.exit(1);
});
