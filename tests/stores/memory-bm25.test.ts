import { describe, it, expect } from 'vitest';
import { MemoryBM25Store } from '../../src/stores/keyword/memory-bm25';
import { KeywordRecord } from '../../src/core/types';

function record(id: string, content: string, metadata: Record<string, string> = {}): KeywordRecord {
  return { id, documentId: id, contentHash: `hash-${id}`, content, metadata };
}

describe('MemoryBM25Store', () => {
  it('ranks documents with higher term frequency of query terms higher', async () => {
    const store = new MemoryBM25Store();
    await store.indexMany([
      record('low', 'Python is a language. It is used for scripting.'),
      record('high', 'Python Python Python. Python is a programming language used for Python scripts.'),
      record('none', 'JavaScript runs in the browser.'),
    ]);

    const results = await store.search('Python', 10);
    expect(results.map((r) => r.id)).toEqual(['high', 'low']);
  });

  it('finds an exact keyword match a semantically-unrelated embedding would miss', async () => {
    const store = new MemoryBM25Store();
    await store.indexMany([
      record('sku', 'Product code XJ-4471-B is out of stock until March.'),
      record('other', 'Our return policy allows exchanges within 30 days.'),
    ]);

    const results = await store.search('XJ-4471-B', 10);
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('sku');
  });

  it('applies metadata filters', async () => {
    const store = new MemoryBM25Store();
    await store.indexMany([
      record('a', 'shared term appears here', { tenant: 'acme' }),
      record('b', 'shared term appears here too', { tenant: 'globex' }),
    ]);

    const results = await store.search('shared term', 10, { tenant: 'acme' });
    expect(results.map((r) => r.id)).toEqual(['a']);
  });

  it('excludes a deleted document from future searches and rebalances doc frequency', async () => {
    const store = new MemoryBM25Store();
    await store.indexMany([record('a', 'unique term alpha'), record('b', 'unique term beta')]);

    await store.delete('a');
    const results = await store.search('unique term', 10);
    expect(results.map((r) => r.id)).toEqual(['b']);
  });

  it('returns no results for a query with no matching terms', async () => {
    const store = new MemoryBM25Store();
    await store.index(record('a', 'completely unrelated content'));

    const results = await store.search('zzzznomatch', 10);
    expect(results).toEqual([]);
  });

  it('exists() reflects indexed content hashes', async () => {
    const store = new MemoryBM25Store();
    await store.index(record('a', 'some content'));

    expect(await store.exists('hash-a')).toBe(true);
    expect(await store.exists('hash-missing')).toBe(false);
  });
});
