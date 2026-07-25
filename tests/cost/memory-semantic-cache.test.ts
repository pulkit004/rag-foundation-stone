import { describe, it, expect } from 'vitest';
import { MemorySemanticCache } from '../../src/cost/memory-semantic-cache';
import { EmbeddingProvider } from '../../src/core/interfaces';
import { AnswerResult } from '../../src/core/types';

class FixedEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly vectors: Record<string, number[]>) {}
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

function answer(text: string): AnswerResult {
  return { answer: text, sources: [], refused: false, flags: [] };
}

describe('MemorySemanticCache', () => {
  it('returns null on a cold cache', async () => {
    const cache = new MemorySemanticCache(new FixedEmbeddingProvider({}));
    expect(await cache.get('anything')).toBeNull();
  });

  it('hits on an exact repeated query without needing an embedding call', async () => {
    const cache = new MemorySemanticCache(new FixedEmbeddingProvider({ 'capital of france': [1, 0] }));
    await cache.set('capital of france', answer('Paris'));

    const hit = await cache.get('capital of france');
    expect(hit?.answer).toBe('Paris');
  });

  it('is case- and whitespace-insensitive for the exact-match layer', async () => {
    const cache = new MemorySemanticCache(new FixedEmbeddingProvider({ 'capital of france': [1, 0] }));
    await cache.set('capital of france', answer('Paris'));

    const hit = await cache.get('  Capital Of France  ');
    expect(hit?.answer).toBe('Paris');
  });

  it('hits on a near-paraphrase above the similarity threshold via the embedding layer', async () => {
    const cache = new MemorySemanticCache(
      new FixedEmbeddingProvider({
        'what is the capital of france': [1, 0],
        'tell me france capital': [0.999, 0.045],
      }),
      { similarityThreshold: 0.95 }
    );
    await cache.set('what is the capital of france', answer('Paris'));

    const hit = await cache.get('tell me france capital');
    expect(hit?.answer).toBe('Paris');
  });

  it('does not hit on a semantically distant query even if somewhat similar, per the strict threshold', async () => {
    const cache = new MemorySemanticCache(
      new FixedEmbeddingProvider({
        'capital of france': [1, 0],
        'capital of germany': [0.9, 0.44], // deliberately below 0.95 cosine similarity
      }),
      { similarityThreshold: 0.95 }
    );
    await cache.set('capital of france', answer('Paris'));

    const hit = await cache.get('capital of germany');
    expect(hit).toBeNull();
  });

  it('evicts entries older than the configured TTL', async () => {
    let now = 0;
    const cache = new MemorySemanticCache(new FixedEmbeddingProvider({ 'capital of france': [1, 0] }), {
      ttlMs: 1000,
      now: () => now,
    });
    await cache.set('capital of france', answer('Paris'));

    now = 500;
    expect((await cache.get('capital of france'))?.answer).toBe('Paris');

    now = 1500;
    expect(await cache.get('capital of france')).toBeNull();
  });
});
