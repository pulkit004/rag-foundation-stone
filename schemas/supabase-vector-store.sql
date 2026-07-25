-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- RAG content store (deduplication via content hash, scoped per tenant —
-- content_hash alone is not a safe key across tenants: two tenants ingesting
-- identical boilerplate text would otherwise collide on the same row).
CREATE TABLE IF NOT EXISTS rag_content (
  tenant_id TEXT NOT NULL,
  content_hash VARCHAR(64) NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (tenant_id, content_hash)
);

-- Enabled with no policy defined yet: this denies ALL access to the anon/
-- authenticated roles (i.e. any client using the publishable key or a user
-- JWT) by default, while leaving the server's service-role key unaffected —
-- service_role always bypasses RLS regardless of policies. Safe default:
-- closes off accidental direct client access without requiring the real
-- tenant-scoped policy below to exist yet.
ALTER TABLE rag_content ENABLE ROW LEVEL SECURITY;

-- Stronger isolation than the tenant_id column + app-code filtering above:
-- scope every row to the caller's tenant_id claim, so a query-code bug can't
-- leak another tenant's rows the way a forgotten WHERE clause could.
-- Requires the client to authenticate with a JWT carrying a tenant_id claim
-- (e.g. via Supabase Auth custom claims or a verified header forwarded from
-- your own auth layer) exposed as auth.jwt() ->> 'tenant_id'. Left commented
-- out — wire this up once real Supabase auth/JWT issuance is in place (this
-- only matters if something other than the server's service-role key is
-- ever allowed to query this table directly).
-- CREATE POLICY tenant_isolation ON rag_content
--   USING (tenant_id = auth.jwt() ->> 'tenant_id');

-- RAG vector embeddings. NOTE: unlike rag_content above, this table (and
-- SupabaseVectorStore/match_vectors below) has NOT been given the same
-- tenant_id scoping fix — the current server deployment uses Pinecone
-- (real per-tenant namespaces) as its VectorStore, not this table. If
-- SupabaseVectorStore is ever used as the production VectorStore instead of
-- Pinecone, it needs the same tenant_id column + filter treatment as
-- rag_content before it's safe for multi-tenant use — don't assume it's
-- isolated as-is.
CREATE TABLE IF NOT EXISTS rag_vectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_hash VARCHAR(64) NOT NULL,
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
