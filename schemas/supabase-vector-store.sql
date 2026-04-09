-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- RAG content store (deduplication via content hash)
CREATE TABLE IF NOT EXISTS rag_content (
  content_hash VARCHAR(64) PRIMARY KEY,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- RAG vector embeddings
CREATE TABLE IF NOT EXISTS rag_vectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_hash VARCHAR(64) NOT NULL REFERENCES rag_content(content_hash) ON DELETE CASCADE,
  embedding vector(1536) NOT NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- HNSW index for fast cosine similarity search
CREATE INDEX IF NOT EXISTS rag_vectors_embedding_idx
  ON rag_vectors USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS rag_vectors_content_hash_idx
  ON rag_vectors (content_hash);

-- RPC function for cosine similarity search
CREATE OR REPLACE FUNCTION match_vectors(
  query_embedding vector(1536),
  match_count int DEFAULT 5,
  filter_metadata jsonb DEFAULT NULL
)
RETURNS TABLE (id uuid, content_hash varchar, metadata jsonb, similarity float)
LANGUAGE plpgsql STABLE
AS $$
BEGIN
  RETURN QUERY
    SELECT
      rv.id,
      rv.content_hash,
      rv.metadata,
      (1 - (rv.embedding <=> query_embedding))::float AS similarity
    FROM rag_vectors rv
    WHERE (filter_metadata IS NULL OR rv.metadata @> filter_metadata)
    ORDER BY rv.embedding <=> query_embedding
    LIMIT match_count;
END;
$$;
