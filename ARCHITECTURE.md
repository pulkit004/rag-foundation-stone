# Architecture

## Overview

This system implements a 3-layer RAG architecture with strict separation of concerns to eliminate hallucination and enable production-grade reliability.

## Core Principle: References Over Content

The fundamental architectural constraint is that **retrieval returns references only**.

The `content_hash` serves as the immutable contract between layers. The vector store never sees full content. The LLM never receives content from the retrieval layer. Content is fetched separately, on-demand, using the hash as the lookup key.

This separation enables:
- Independent scaling of content storage and vector search
- Content encryption without re-embedding
- Content updates without vector store changes
- Clear audit trail of what content was used

## Three Layers

### Layer 1: Ingestion

**Purpose**: Transform documents into searchable chunks and store them durably.

**Components**:
- `IngestionPipeline`: Orchestrates the ingestion process
- `ContentStore`: Stores full content indexed by hash
- `VectorStore`: Stores embeddings and metadata
- `EmbeddingProvider`: Generates embeddings from text

**Flow**:
```
Document → Chunk → Hash → Store Content → Embed → Store Vector
```

**Key Properties**:
- **Idempotent**: Running twice with same input produces same result
- **Incremental**: Only processes changed content
- **Hash-based**: Uses SHA-256 of content as deduplication key

**Implementation**:
```typescript
const contentHash = computeContentHash(chunk.content);

// Skip if already embedded
if (await vectorStore.exists(contentHash)) {
  continue;
}

// Store content separately
await contentStore.store(chunk);

// Store vector with metadata only
await vectorStore.upsert({
  id: chunk.id,
  embedding: await embeddingProvider.embed(chunk.content),
  contentHash,
  metadata: chunk.metadata
});
```

**Why This Avoids Hallucination**:
- Source content is immutably stored before embedding
- No transformation applied to source content
- Hash ensures content integrity

### Layer 2: Retrieval

**Purpose**: Find relevant chunks and return their references.

**Components**:
- `Retriever`: Queries vector store with embedded query
- `VectorStore`: Returns scored matches
- `EmbeddingProvider`: Embeds the query

**Flow**:
```
Query → Embed → Vector Search → RetrievedChunk[]
```

**Key Properties**:
- **Reference-only**: Returns `content_hash`, never full content
- **Deterministic**: Same query returns same results (cosine similarity)
- **Filtered**: Supports metadata filtering for multi-tenancy

**Implementation**:
```typescript
const embedding = await embeddingProvider.embed(query);
const chunks = await vectorStore.query(embedding, topK, filter);

// chunks contain only: id, contentHash, metadata, score
// NO full content
```

**Why This Avoids Hallucination**:
- Vector store cannot inject content
- Retrieval layer has no access to LLM
- References are cryptographically verifiable

### Layer 3: Answer Generation

**Purpose**: Generate answers using retrieved content.

**Components**:
- `AnswerGenerator`: Orchestrates answer generation
- `ContentStore`: Fetches full content by hash
- `LLMProvider`: Generates answer from context

**Flow**:
```
Query + RetrievedChunk[] → Fetch Content → Prompt LLM → Answer
```

**Key Properties**:
- **Refusal-first**: Empty retrieval triggers immediate refusal
- **Deterministic**: Temperature set to 0
- **Traceable**: Returns source references with answer

**Implementation**:
```typescript
// Refuse if no chunks
if (queryResult.chunks.length === 0) {
  return {
    refused: true,
    refusalReason: 'No relevant chunks found'
  };
}

// Fetch content by hash
const contentMap = await contentStore.retrieveMany(
  queryResult.chunks.map(c => c.contentHash)
);

// Verify all content exists
if (missingContent.length > 0) {
  return {
    refused: true,
    refusalReason: `Content missing`
  };
}

// Generate with temperature=0
const answer = await llmProvider.complete(messages, 0);
```

**Why This Avoids Hallucination**:
- No retrieval = automatic refusal
- Missing content = automatic refusal
- Temperature=0 = deterministic output
- System prompt enforces "context only" rule
- No retry logic that could introduce variance

## Separation of Concerns

### Vector Store Responsibilities
- Store embeddings
- Store metadata (for filtering)
- Store content_hash (for reference)
- Execute similarity search

**NOT responsible for**:
- Storing full content
- Understanding document structure
- Content transformation

### Content Store Responsibilities
- Store full content indexed by hash
- Retrieve content by hash
- Handle content lifecycle

**NOT responsible for**:
- Searchability
- Embeddings
- Metadata indexing

### Why This Matters

1. **Independent Scaling**: Content and vectors scale differently
2. **Storage Optimization**: Vectors need fast retrieval, content can be cold storage
3. **Security**: Can encrypt content without re-embedding
4. **Cost**: Separate retention policies for vectors vs content
5. **Migration**: Can change vector DB without moving content

## Content Hash as Contract

The `content_hash` is the immutable identifier that binds the system together.

```
┌─────────────┐
│   Chunk     │
│  content:   │ ──┐
│  "The..."   │   │
└─────────────┘   │
                  ▼
              SHA-256
                  │
                  ▼
            content_hash: "a3f7..."
                  │
         ┌────────┴────────┐
         ▼                 ▼
   ┌──────────┐      ┌──────────┐
   │ Content  │      │  Vector  │
   │  Store   │      │  Store   │
   ├──────────┤      ├──────────┤
   │ a3f7...  │      │ a3f7...  │
   │ → "The"  │      │ → [0.1,] │
   └──────────┘      └──────────┘
```

**Properties**:
- Immutable: Content never changes for a given hash
- Deterministic: Same content always produces same hash
- Verifiable: Can detect content corruption
- Unique: Collision probability negligible (SHA-256)

## Determinism

Every layer is designed for deterministic behavior:

1. **Ingestion**: Same content → same hash → idempotent
2. **Retrieval**: Same query → same embeddings → same results
3. **Answer**: Same context + temp=0 → deterministic completion

**Why Determinism Matters**:
- Reproducible results for auditing
- Easier debugging and testing
- Predictable costs (no retry storms)
- Trust through consistency

## Empty Retrieval Handling

The system treats empty retrieval as a first-class failure mode:

```typescript
if (chunks.length === 0) {
  return {
    answer: "I cannot answer this question...",
    sources: [],
    refused: true,
    refusalReason: "No relevant chunks found"
  };
}
```

**This is not an error**—it's expected behavior when the knowledge base doesn't contain relevant information.

**Benefits**:
- No hallucinated answers when knowledge is missing
- Clear signal to users about knowledge gaps
- Measurable coverage metric (refusal rate)
- Prevents user distrust from fabricated responses

## Incremental Ingestion

Content hashing enables efficient incremental updates:

```typescript
const contentHash = computeContentHash(chunk.content);

if (await vectorStore.exists(contentHash)) {
  // Already embedded, skip
  continue;
}

// New content, process it
await contentStore.store(chunk);
await vectorStore.upsert(vectorRecord);
```

**Benefits**:
- Fast re-ingestion of large document sets
- Pay only for changed content
- Enables continuous document updates
- Supports "upsert" semantics at document level

## Cloud Agnostic Design

All external dependencies are abstracted behind interfaces:

```typescript
interface ContentStore {
  store(chunk: DocumentChunk): Promise<void>;
  retrieve(hash: ContentHash): Promise<string>;
}

interface VectorStore {
  upsert(record: VectorRecord): Promise<void>;
  query(embedding: number[], topK: number): Promise<RetrievedChunk[]>;
}

interface EmbeddingProvider {
  embed(text: string): Promise<number[]>;
}

interface LLMProvider {
  complete(messages: LLMMessage[], temperature: number): Promise<string>;
}
```

**Implementations can swap**:
- ContentStore: Filesystem → S3 → Azure Blob → GCS
- VectorStore: Memory → Pinecone → Weaviate → Qdrant
- EmbeddingProvider: OpenAI → Cohere → Vertex AI
- LLMProvider: OpenAI → Anthropic → Azure OpenAI

No vendor lock-in. Choose best-of-breed components.

## Extension Points for SaaS

### Multi-Tenancy

Add `tenant_id` to metadata, filter in retrieval:

```typescript
const chunks = await retriever.retrieve(query, {
  tenant_id: request.tenantId
});
```

### Access Control

Implement permission checking before content fetch:

```typescript
const accessible = await acl.check(user, chunk.documentId);
if (!accessible) {
  // Exclude from results
}
```

### Usage Tracking

Wrap components with metering:

```typescript
class MeteredRetriever extends Retriever {
  async retrieve(query: string) {
    const result = await super.retrieve(query);
    await metrics.record('retrieval', { chunks: result.chunks.length });
    return result;
  }
}
```

### Async Ingestion

Replace direct ingestion with queue-based workers:

```typescript
// API endpoint
await queue.publish('ingest', { documentId, chunks });

// Worker
queue.subscribe('ingest', async (job) => {
  await ingestion.ingest(job.chunks);
});
```

## Testing Strategy

### Unit Tests
- Test each component in isolation
- Mock all interfaces
- Verify idempotency of ingestion
- Verify refusal behavior of answer generation

### Integration Tests
- Test layer interactions
- Use in-memory implementations
- Verify content_hash contract
- Test empty retrieval handling

### End-to-End Tests
- Test full flow with real providers
- Measure determinism (same query → same answer)
- Test incremental ingestion
- Verify no hallucination under adversarial queries

## Performance Considerations

### Ingestion
- Batch embedding calls (reduce API overhead)
- Parallel content storage and vector upsert
- Use streaming for large documents

### Retrieval
- Cache embeddings for common queries
- Use metadata filters to reduce search space
- Consider approximate nearest neighbor for scale

### Answer Generation
- Batch content fetches
- Limit context size to avoid token limits
- Consider streaming for long answers

## Migration Path

This foundation is designed to evolve:

1. **Phase 1**: Local development (Filesystem + Memory stores)
2. **Phase 2**: Single-tenant MVP (S3 + Pinecone)
3. **Phase 3**: Multi-tenant SaaS (+ metadata filtering)
4. **Phase 4**: Enterprise (+ custom embedding models, fine-tuned LLMs)

Each phase builds on the foundation without architectural rewrites.
