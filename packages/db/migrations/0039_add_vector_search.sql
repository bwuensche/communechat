-- F051: Vector search support using pgvector
-- Adds embeddings table for storing document vectors (messages + artifacts)

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type VARCHAR(20) NOT NULL,
  source_id UUID NOT NULL,
  chunk_index SMALLINT NOT NULL DEFAULT 0,
  content_hash VARCHAR(64) NOT NULL,
  embedding vector(768) NOT NULL,
  model VARCHAR(50) NOT NULL DEFAULT 'nomic-embed-text',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE(source_type, source_id, chunk_index)
);

-- HNSW index for cosine similarity search
CREATE INDEX idx_embeddings_hnsw ON embeddings
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Lookup index for source references (cascade deletes, dedup checks)
CREATE INDEX idx_embeddings_source ON embeddings (source_type, source_id);
