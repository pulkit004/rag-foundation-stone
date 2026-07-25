import { describe, it, expect, vi } from 'vitest';
import { RAGPipeline } from '../../src/pipeline/rag-pipeline';
import { MemoryVectorStore } from '../../src/stores/vector/memory';
import { MemoryBM25Store } from '../../src/stores/keyword/memory-bm25';
import { FilesystemContentStore } from '../../src/stores/content/filesystem';
import { ModelRouter } from '../../src/cost/model-router';
import { SpendLedger } from '../../src/cost/spend-ledger';
import { MemorySemanticCache } from '../../src/cost/memory-semantic-cache';
import { MemoryMetricsSink } from '../../src/observability/memory-metrics-sink';
import { EmbeddingProvider, LLMProvider, LLMMessage, AuditSink } from '../../src/core/interfaces';
import { AuditRecord } from '../../src/core/types';
import { ArrayLoader } from '../../src/loaders/array-loader';
import { SimpleSplitter } from '../../src/splitting/simple-splitter';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';

class MockEmbeddingProvider implements EmbeddingProvider {
  dimensions(): number {
    return 3;
  }
  async embed(text: string): Promise<number[]> {
    // Simple deterministic embedding: hash-like based on char codes
    const sum = text.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return [Math.sin(sum), Math.cos(sum), Math.sin(sum * 2)];
  }
  async embedMany(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map((t) => this.embed(t)));
  }
}

class MockLLMProvider implements LLMProvider {
  async complete(messages: LLMMessage[], temperature: number): Promise<string> {
    const userMsg = messages.find((m) => m.role === 'user');
    if (userMsg?.content.includes('Context:')) {
      return 'Based on the provided context, the answer is: Paris is the capital of France. [1]';
    }
    return 'No context provided.';
  }
}

describe('RAGPipeline E2E', () => {
  let tmpDir: string;

  async function createPipeline(auditSink?: AuditSink) {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const embeddingProvider = new MockEmbeddingProvider();
    const llmProvider = new MockLLMProvider();
    const textSplitter = new SimpleSplitter({ maxTokens: 200 });

    return new RAGPipeline({
      contentStore,
      vectorStore,
      embeddingProvider,
      llmProvider,
      textSplitter,
      retrieval: { topK: 3, scoreThreshold: -1 }, // low threshold for mock embeddings
      auditSink,
    });
  }

  it('ingests text and queries successfully', async () => {
    const pipeline = await createPipeline();

    const result = await pipeline.ingestText(
      'The capital of France is Paris. Paris is known for the Eiffel Tower.',
      'geography-doc'
    );

    expect(result.chunksProcessed).toBeGreaterThan(0);
    expect(result.chunksStored).toBeGreaterThan(0);

    const answer = await pipeline.query('What is the capital of France?');
    expect(answer.answer).toContain('Paris');
    expect(answer.refused).toBe(false);
    expect(answer.sources.length).toBeGreaterThan(0);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('ingests via loader', async () => {
    const pipeline = await createPipeline();

    const loader = new ArrayLoader([
      { id: 'doc1', content: 'Python is a programming language.', metadata: { topic: 'tech' } },
      { id: 'doc2', content: 'JavaScript runs in browsers.', metadata: { topic: 'tech' } },
    ]);

    const result = await pipeline.ingest(loader);
    expect(result.chunksProcessed).toBe(2);
    expect(result.chunksStored).toBe(2);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('skips duplicate chunks on re-ingestion', async () => {
    const pipeline = await createPipeline();

    await pipeline.ingestText('Duplicate content test.', 'dup-doc');
    const result2 = await pipeline.ingestText('Duplicate content test.', 'dup-doc-2');

    expect(result2.chunksSkipped).toBeGreaterThan(0);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('retrieves without generating answer', async () => {
    const pipeline = await createPipeline();

    await pipeline.ingestText('Machine learning uses data to train models.', 'ml-doc');
    const queryResult = await pipeline.retrieve('What is machine learning?');

    expect(queryResult.chunks.length).toBeGreaterThan(0);
    expect(queryResult.query).toBe('What is machine learning?');

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('ingests pre-built chunks directly', async () => {
    const pipeline = await createPipeline();

    const result = await pipeline.ingestChunks([
      {
        id: 'manual-1',
        documentId: 'manual',
        content: 'Manual chunk content.',
        contentHash: '',
        metadata: {},
        createdAt: new Date(),
      },
    ]);

    expect(result.chunksStored).toBe(1);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('logs an audit record on query() when an auditSink is configured', async () => {
    const logged: Array<Omit<AuditRecord, 'ts'> & { ts?: string }> = [];
    const auditSink: AuditSink = { log: vi.fn(async (record) => { logged.push(record); }) };
    const pipeline = await createPipeline(auditSink);

    await pipeline.ingestText('The capital of France is Paris. Paris is known for the Eiffel Tower.', 'geography-doc');
    const answer = await pipeline.query('What is the capital of France?');

    expect(logged).toHaveLength(1);
    expect(logged[0].query).toBe('What is the capital of France?');
    expect(logged[0].refused).toBe(false);
    expect(logged[0].answer).toBe(answer.answer);
    expect(logged[0].flags).toEqual(answer.flags);
    expect(logged[0].retrieved.length).toBeGreaterThan(0);
    expect(typeof logged[0].requestId).toBe('string');
    expect(logged[0].latencyMs).toBeGreaterThanOrEqual(0);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('indexes into the keyword store and answers via hybrid retrieval when one is configured', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-hybrid-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const keywordStore = new MemoryBM25Store();

    const pipeline = new RAGPipeline({
      contentStore,
      vectorStore,
      keywordStore,
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: new MockLLMProvider(),
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      hybridRetrieval: { topK: 3, vectorCandidates: 10, keywordCandidates: 10, scoreThreshold: -Infinity },
    });

    await pipeline.ingestText(
      'The capital of France is Paris. Paris is known for the Eiffel Tower.',
      'geography-doc'
    );

    // Proves ingestion actually indexed into the keyword store, not just the vector store.
    const keywordHits = await keywordStore.search('Paris capital France', 5);
    expect(keywordHits.length).toBeGreaterThan(0);

    const answer = await pipeline.query('What is the capital of France?');
    expect(answer.answer).toContain('Paris');
    expect(answer.refused).toBe(false);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('does not log the answer text when refused', async () => {
    const logged: Array<Omit<AuditRecord, 'ts'> & { ts?: string }> = [];
    const auditSink: AuditSink = { log: vi.fn(async (record) => { logged.push(record); }) };
    const pipeline = await createPipeline(auditSink);

    await pipeline.query('Anything, corpus is empty');

    expect(logged).toHaveLength(1);
    expect(logged[0].refused).toBe(true);
    expect(logged[0].answer).toBeUndefined();

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('routes to a model tier via costRouter and tags the result with which tier answered', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-cost-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const cheapProvider = new MockLLMProvider();
    const premiumProvider = new MockLLMProvider();
    const costRouter = new ModelRouter({
      tiers: [
        { label: 'simple', maxScore: 0.5, provider: cheapProvider },
        { label: 'complex', maxScore: Infinity, provider: premiumProvider },
      ],
    });

    const pipeline = new RAGPipeline({
      contentStore,
      vectorStore,
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: cheapProvider,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
      costRouter,
    });

    await pipeline.ingestText('The capital of France is Paris. Paris is known for the Eiffel Tower.', 'geography-doc');
    const answer = await pipeline.query('What is the capital of France?');

    expect(answer.flags.some((f) => f.startsWith('model_tier:'))).toBe(true);
    expect(answer.flags).toContain('model_tier:simple');

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('blocks the LLM call outright once the spend ledger is tripped', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-circuit-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const llmProvider = new MockLLMProvider();
    const completeSpy = vi.spyOn(llmProvider, 'complete');
    const spendLedger = new SpendLedger({ hourlyLimitUsd: 10, now: () => 0 });
    spendLedger.recordSpend(10); // already at the limit before any query runs

    const pipeline = new RAGPipeline({
      contentStore,
      vectorStore,
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
      spendLedger,
    });

    await pipeline.ingestText('The capital of France is Paris.', 'geography-doc');
    const answer = await pipeline.query('What is the capital of France?');

    expect(answer.refused).toBe(true);
    expect(answer.flags).toContain('circuit_breaker_tripped');
    expect(completeSpy).not.toHaveBeenCalled();

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('answers a semantically-cached repeat query without retrieving or calling the LLM again', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-cache-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const embeddingProvider = new MockEmbeddingProvider();
    const llmProvider = new MockLLMProvider();
    const completeSpy = vi.spyOn(llmProvider, 'complete');
    const semanticCache = new MemorySemanticCache(embeddingProvider, { similarityThreshold: 0.99 });

    const pipeline = new RAGPipeline({
      contentStore,
      vectorStore,
      embeddingProvider,
      llmProvider,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
      semanticCache,
    });

    await pipeline.ingestText('The capital of France is Paris. Paris is known for the Eiffel Tower.', 'geography-doc');

    const first = await pipeline.query('What is the capital of France?');
    expect(completeSpy).toHaveBeenCalledTimes(1);

    const second = await pipeline.query('What is the capital of France?');
    expect(completeSpy).toHaveBeenCalledTimes(1); // no new LLM call on the cache hit
    expect(second.answer).toBe(first.answer);
    expect(second.flags).toContain('cache_hit');

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('records a metrics event with cost/tier on a normal (non-cached) query', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-metrics-normal-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const cheapProvider = new MockLLMProvider();
    const costRouter = new ModelRouter({
      tiers: [{ label: 'simple', maxScore: Infinity, provider: cheapProvider, costPerMillionTokens: 1 }],
    });
    const spendLedger = new SpendLedger({ hourlyLimitUsd: 10 });
    const metricsSink = new MemoryMetricsSink();

    const pipeline = new RAGPipeline({
      contentStore,
      vectorStore,
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: cheapProvider,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
      costRouter,
      spendLedger,
      metricsSink,
    });

    await pipeline.ingestText('The capital of France is Paris. Paris is known for the Eiffel Tower.', 'geography-doc');
    await pipeline.query('What is the capital of France?');

    const events = metricsSink.getEvents();
    expect(events).toHaveLength(1);
    expect(events[0].cacheHit).toBe(false);
    expect(events[0].circuitBreakerTripped).toBe(false);
    expect(events[0].refused).toBe(false);
    expect(events[0].modelTier).toBe('simple');
    expect(events[0].estimatedCostUsd).toBeGreaterThan(0);
    expect(events[0].latencyMs).toBeGreaterThanOrEqual(0);
    expect(typeof events[0].requestId).toBe('string');

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('records a cacheHit metrics event without an estimatedCostUsd on a cached repeat query', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-metrics-cache-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const embeddingProvider = new MockEmbeddingProvider();
    const llmProvider = new MockLLMProvider();
    const semanticCache = new MemorySemanticCache(embeddingProvider, { similarityThreshold: 0.99 });
    const metricsSink = new MemoryMetricsSink();

    const pipeline = new RAGPipeline({
      contentStore,
      vectorStore,
      embeddingProvider,
      llmProvider,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
      semanticCache,
      metricsSink,
    });

    await pipeline.ingestText('The capital of France is Paris. Paris is known for the Eiffel Tower.', 'geography-doc');
    await pipeline.query('What is the capital of France?');
    await pipeline.query('What is the capital of France?');

    const events = metricsSink.getEvents();
    expect(events).toHaveLength(2);
    expect(events[0].cacheHit).toBe(false);
    expect(events[1].cacheHit).toBe(true);
    expect(events[1].estimatedCostUsd).toBeUndefined();

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('records a circuitBreakerTripped metrics event pre-retrieval when the ledger is tripped', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-pipeline-metrics-circuit-'));
    const contentStore = new FilesystemContentStore(tmpDir);
    const vectorStore = new MemoryVectorStore();
    const spendLedger = new SpendLedger({ hourlyLimitUsd: 10, now: () => 0 });
    spendLedger.recordSpend(10);
    const metricsSink = new MemoryMetricsSink();

    const pipeline = new RAGPipeline({
      contentStore,
      vectorStore,
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: new MockLLMProvider(),
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
      spendLedger,
      metricsSink,
    });

    await pipeline.ingestText('The capital of France is Paris.', 'geography-doc');
    await pipeline.query('What is the capital of France?');

    const events = metricsSink.getEvents();
    expect(events).toHaveLength(1);
    expect(events[0].circuitBreakerTripped).toBe(true);
    expect(events[0].refused).toBe(true);
    expect(events[0].cacheHit).toBe(false);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });
});
