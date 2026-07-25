import { describe, it, expect } from 'vitest';
import { HybridRetriever } from '../../src/retrieval/hybrid-retriever';
import { MemoryVectorStore } from '../../src/stores/vector/memory';
import { MemoryBM25Store } from '../../src/stores/keyword/memory-bm25';
import { ContentStore, EmbeddingProvider, Reranker, RerankCandidate } from '../../src/core/interfaces';
import { ContentHash, DocumentChunk, RetrievedChunk } from '../../src/core/types';

class InMemoryContentStore implements ContentStore {
  private content = new Map<ContentHash, string>();

  async store(chunk: DocumentChunk): Promise<void> {
    this.content.set(chunk.contentHash, chunk.content);
  }
  async retrieve(hash: ContentHash): Promise<string> {
    const value = this.content.get(hash);
    if (value === undefined) throw new Error(`missing content for ${hash}`);
    return value;
  }
  async retrieveMany(hashes: ContentHash[]): Promise<Map<ContentHash, string>> {
    const out = new Map<ContentHash, string>();
    for (const hash of hashes) {
      const value = this.content.get(hash);
      if (value !== undefined) out.set(hash, value);
    }
    return out;
  }
  async exists(hash: ContentHash): Promise<boolean> {
    return this.content.has(hash);
  }
  async delete(hash: ContentHash): Promise<void> {
    this.content.delete(hash);
  }
}

/** Hand-picked 2D embeddings so cosine similarity is exactly controllable. */
class FixedEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly vectors: Record<string, [number, number]>) {}
  dimensions(): number {
    return 2;
  }
  async embed(text: string): Promise<number[]> {
    const vec = this.vectors[text];
    if (!vec) throw new Error(`no fixed embedding for "${text}"`);
    return vec;
  }
  async embedMany(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map((t) => this.embed(t)));
  }
}

async function seed(vectorStore: MemoryVectorStore, keywordStore: MemoryBM25Store, contentStore: InMemoryContentStore) {
  const docs = [
    { id: 'sku', content: 'Product code XJ-4471-B is back in stock next week.', embedding: [0, 1] as [number, number] },
    { id: 'synonym', content: 'That component just became available again in our warehouse.', embedding: [0.99, 0.14] as [number, number] },
    { id: 'irrelevant', content: 'Our office hours are 9 to 5 on weekdays.', embedding: [-1, 0] as [number, number] },
  ];

  for (const doc of docs) {
    const chunk: DocumentChunk = {
      id: doc.id,
      documentId: doc.id,
      content: doc.content,
      contentHash: `hash-${doc.id}`,
      metadata: {},
      createdAt: new Date(),
    };
    await contentStore.store(chunk);
    await vectorStore.upsert({ id: doc.id, embedding: doc.embedding, contentHash: chunk.contentHash, metadata: { documentId: doc.id } });
    await keywordStore.index({ id: doc.id, documentId: doc.id, contentHash: chunk.contentHash, content: doc.content, metadata: {} });
  }
}

describe('HybridRetriever', () => {
  it('surfaces both an exact-keyword-only match and a vector-only semantic match together, ahead of an unrelated doc', async () => {
    const vectorStore = new MemoryVectorStore();
    const keywordStore = new MemoryBM25Store();
    const contentStore = new InMemoryContentStore();
    await seed(vectorStore, keywordStore, contentStore);

    const query = 'XJ-4471-B restock status';
    const embeddingProvider = new FixedEmbeddingProvider({ [query]: [1, 0] });

    const retriever = new HybridRetriever(
      vectorStore,
      keywordStore,
      embeddingProvider,
      contentStore,
      { topK: 2, vectorCandidates: 3, keywordCandidates: 3 }
    );

    const result = await retriever.retrieve(query);

    expect(result.chunks.map((c) => c.id)).toEqual(['sku', 'synonym']);
  });

  it('delegates final ordering and topK selection to a configured reranker', async () => {
    const vectorStore = new MemoryVectorStore();
    const keywordStore = new MemoryBM25Store();
    const contentStore = new InMemoryContentStore();
    await seed(vectorStore, keywordStore, contentStore);

    const query = 'XJ-4471-B restock status';
    const embeddingProvider = new FixedEmbeddingProvider({ [query]: [1, 0] });

    const reverseOrderReranker: Reranker = {
      async rerank(_query: string, candidates: RerankCandidate[], topK: number): Promise<RetrievedChunk[]> {
        return candidates
          .slice()
          .reverse()
          .slice(0, topK)
          .map((c) => c.chunk);
      },
    };

    const retriever = new HybridRetriever(
      vectorStore,
      keywordStore,
      embeddingProvider,
      contentStore,
      { topK: 2, vectorCandidates: 3, keywordCandidates: 3 },
      reverseOrderReranker
    );

    const plainRetriever = new HybridRetriever(vectorStore, keywordStore, embeddingProvider, contentStore, {
      topK: 3,
      vectorCandidates: 3,
      keywordCandidates: 3,
    });

    const rrfOrder = (await plainRetriever.retrieve(query)).chunks.map((c) => c.id);
    const rerankedOrder = (await retriever.retrieve(query)).chunks.map((c) => c.id);

    expect(rerankedOrder).toEqual(rrfOrder.slice().reverse().slice(0, 2));
  });
});
