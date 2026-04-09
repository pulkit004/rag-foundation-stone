import { describe, it, expect } from 'vitest';
import { RAGPipeline } from '../../src/pipeline/rag-pipeline';
import { MemoryVectorStore } from '../../src/stores/vector/memory';
import { FilesystemContentStore } from '../../src/stores/content/filesystem';
import { EmbeddingProvider, LLMProvider, LLMMessage } from '../../src/core/interfaces';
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
      return 'Based on the provided context, the answer is: Paris is the capital of France.';
    }
    return 'No context provided.';
  }
}

describe('RAGPipeline E2E', () => {
  let tmpDir: string;

  async function createPipeline() {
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
});
