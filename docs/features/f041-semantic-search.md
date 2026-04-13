# F041: Semantic Search (Vector Search)

**Status**: ✅ Done | **Size**: XL | **Dependencies**: F038

## Summary

Vector embedding-based semantic search that finds messages and artifacts by meaning, not just exact keyword matching. Queries like "how to deploy" match messages saying "here are the deployment steps". Uses pgvector with a pluggable embedding backend (Ollama or Hugging Face TEI) and hybrid search (keyword + semantic) using Reciprocal Rank Fusion (RRF).

## Architecture

### Components

- **Embedding provider** — Either Ollama (local model server, default) or Hugging Face TEI (production-grade serving). Configured via `EMBEDDING_PROVIDER`.
- **pgvector** — PostgreSQL extension for vector storage and HNSW index
- **Embedding Worker** — Background Redis queue consumer that generates embeddings
- **Hybrid Search** — Combines FTS (tsvector) and vector (pgvector) results via RRF

### Data Flow

```
Message Created/Edited
        │
        ▼
  Redis Queue (embed:queue)
        │
        ▼
  Embedding Worker
        │ (batch up to 10)
        ▼
  Embedding provider API (Ollama or TEI)
        │
        ▼
  embeddings table (pgvector)
```

### Search Flow

```
Search Query
        │
        ├──► FTS (tsvector + GIN) → ranked keyword results (top 100)
        │
        ├──► Ollama embed query → pgvector cosine search → semantic results (top 100)
        │
        └──► RRF Fusion: 1/(60+rank) → combined, deduplicated results
```

## Implementation

### Files

| File                                                       | Purpose                                                    |
| ---------------------------------------------------------- | ---------------------------------------------------------- |
| `apps/gateway/src/modules/embeddings/embedding-client.ts`  | Provider-agnostic HTTP client (Ollama + TEI) with retry    |
| `apps/gateway/src/modules/embeddings/embedding-service.ts` | Queue API, content hashing, text chunking                  |
| `apps/gateway/src/modules/embeddings/embedding-worker.ts`  | Redis BRPOP consumer, batch processing                     |
| `apps/gateway/src/modules/search/service.ts`               | Hybrid search with RRF, semantic search, graceful fallback |
| `packages/db/migrations/0039_add_vector_search.sql`        | pgvector extension + embeddings table + HNSW index         |
| `packages/db/src/schema.ts`                                | Custom pgvector column type + embeddings table definition  |
| `infrastructure/scripts/backfill-embeddings.ts`            | Batch backfill script for existing messages/artifacts      |

### Search Modes

The `mode` query parameter controls search behavior:

| Mode               | Behavior                                             |
| ------------------ | ---------------------------------------------------- |
| `keyword`          | PostgreSQL full-text search only (original behavior) |
| `semantic`         | pgvector cosine similarity only                      |
| `hybrid` (default) | Both combined via RRF (~84% retrieval precision)     |

When `VECTOR_SEARCH_ENABLED=false` or the embedding provider is unavailable, all modes gracefully fall back to keyword search.

### Embedding Pipeline

- Messages are embedded on create/edit, embeddings removed on delete
- Artifacts are embedded on create/update, embeddings removed on delete
- All hooks are fire-and-forget (never block the main request)
- Worker deduplicates via SHA-256 content hash — skips re-embedding if content unchanged
- Artifacts with long content are chunked (~16K chars with 800-char overlap)

### Database Schema

```sql
CREATE TABLE embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type VARCHAR(20) NOT NULL,  -- 'message' | 'artifact'
  source_id UUID NOT NULL,
  chunk_index SMALLINT NOT NULL DEFAULT 0,
  content_hash VARCHAR(64) NOT NULL,
  embedding vector(768) NOT NULL,
  model VARCHAR(50) NOT NULL DEFAULT 'nomic-embed-text',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE(source_type, source_id, chunk_index)
);

-- HNSW index for fast cosine similarity search
CREATE INDEX idx_embeddings_hnsw ON embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

### Environment Variables

**Ollama (default):**

```bash
EMBEDDING_PROVIDER=ollama
OLLAMA_URL=http://localhost:11434
EMBEDDING_MODEL=nomic-embed-text
EMBEDDING_DIMENSIONS=768
VECTOR_SEARCH_ENABLED=true
```

**TEI + Qwen3-Embedding-0.6B:**

```bash
EMBEDDING_PROVIDER=tei
TEI_URL=http://localhost:8080
EMBEDDING_MODEL=Qwen/Qwen3-Embedding-0.6B
EMBEDDING_DIMENSIONS=1024
VECTOR_SEARCH_ENABLED=true
```

`EMBEDDING_PROVIDER` defaults to `ollama` — existing deployments require no changes.

## Deployment

**With Ollama:**

1. Start Ollama and pull the model: `docker exec commune-ollama ollama pull nomic-embed-text`
2. Set `EMBEDDING_PROVIDER=ollama`, `VECTOR_SEARCH_ENABLED=true`
3. Restart gateway

**With TEI:**

1. Start TEI: `docker run --rm -p 8080:80 ghcr.io/huggingface/text-embeddings-inference:cpu-1.6 --model-id Qwen/Qwen3-Embedding-0.6B`
2. Set `EMBEDDING_PROVIDER=tei`, `TEI_URL=http://localhost:8080`, `EMBEDDING_DIMENSIONS=1024`, `VECTOR_SEARCH_ENABLED=true`
3. Restart gateway

For both providers, backfill existing content after enabling:

```bash
bun run infrastructure/scripts/backfill-embeddings.ts
```

## API Changes

### Search endpoint (F010)

`GET /servers/:id/search` now accepts `mode` query parameter:

- `mode=keyword` — FTS only
- `mode=semantic` — vector only
- `mode=hybrid` (default) — both combined

### Agent search endpoint (F038)

`GET /servers/:id/agent/search` also accepts `mode` parameter. Agent search results now include optional `similarity` score (0-1) when using semantic/hybrid mode.

## Related

- [f010-message-search.md](f010-message-search.md) — Original keyword search
- [f038-agent-apis.md](f038-agent-apis.md) — Agent APIs (search endpoint)
- [docs/architecture/INTEGRATIONS.md](../architecture/INTEGRATIONS.md) — Ollama and TEI integration details
