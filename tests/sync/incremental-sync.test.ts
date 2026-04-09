import { describe, it, expect, vi } from 'vitest';
import { IncrementalSync } from '../../src/sync/incremental-sync';
import { SimpleSplitter } from '../../src/splitting/simple-splitter';
import { ArrayLoader } from '../../src/loaders/array-loader';
import { ContentHash, DocumentChunk } from '../../src/core/types';

function createMockStores() {
  const contentHashes = new Set<ContentHash>();
  const vectorHashes = new Set<ContentHash>();

  return {
    contentStore: {
      store: vi.fn(async (chunk: DocumentChunk) => {
        contentHashes.add(chunk.contentHash);
      }),
      retrieve: vi.fn(async () => ''),
      retrieveMany: vi.fn(async () => new Map()),
      exists: vi.fn(async (hash: ContentHash) => contentHashes.has(hash)),
      delete: vi.fn(async () => {}),
    },
    vectorStore: {
      upsert: vi.fn(async () => {}),
      upsertMany: vi.fn(async () => {}),
      query: vi.fn(async () => []),
      exists: vi.fn(async (hash: ContentHash) => vectorHashes.has(hash)),
      delete: vi.fn(async () => {}),
      deleteMany: vi.fn(async () => {}),
    },
    _vectorHashes: vectorHashes,
  };
}

describe('IncrementalSync', () => {
  it('detects new documents and calls onChunkReady', async () => {
    const stores = createMockStores();
    const receivedChunks: DocumentChunk[] = [];

    const sync = new IncrementalSync({
      contentStore: stores.contentStore,
      vectorStore: stores.vectorStore,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      onChunkReady: async (chunks) => {
        receivedChunks.push(...chunks);
      },
    });

    const loader = new ArrayLoader([
      { id: 'doc1', content: 'New content here.', metadata: {} },
    ]);

    const result = await sync.sync(loader);
    expect(result.added).toBe(1);
    expect(result.skipped).toBe(0);
    expect(receivedChunks).toHaveLength(1);
  });

  it('skips unchanged documents', async () => {
    const stores = createMockStores();
    // Pre-populate vector store with existing hash
    const { computeContentHash } = await import('../../src/utils/hash');
    const hash = computeContentHash('Existing content.');
    stores._vectorHashes.add(hash);

    const sync = new IncrementalSync({
      contentStore: stores.contentStore,
      vectorStore: stores.vectorStore,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      onChunkReady: async () => {},
    });

    const loader = new ArrayLoader([
      { id: 'doc1', content: 'Existing content.', metadata: {} },
    ]);

    const result = await sync.sync(loader);
    expect(result.skipped).toBe(1);
    expect(result.added).toBe(0);
  });

  it('handles mix of new and existing', async () => {
    const stores = createMockStores();
    const { computeContentHash } = await import('../../src/utils/hash');
    stores._vectorHashes.add(computeContentHash('Old content.'));

    const sync = new IncrementalSync({
      contentStore: stores.contentStore,
      vectorStore: stores.vectorStore,
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      onChunkReady: async () => {},
    });

    const loader = new ArrayLoader([
      { id: 'old', content: 'Old content.', metadata: {} },
      { id: 'new', content: 'Brand new content.', metadata: {} },
    ]);

    const result = await sync.sync(loader);
    expect(result.skipped).toBe(1);
    expect(result.added).toBe(1);
  });
});
