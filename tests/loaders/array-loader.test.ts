import { describe, it, expect } from 'vitest';
import { ArrayLoader } from '../../src/loaders/array-loader';

describe('ArrayLoader', () => {
  it('yields all documents', async () => {
    const docs = [
      { id: 'doc1', content: 'Hello', metadata: {} },
      { id: 'doc2', content: 'World', metadata: { tag: 'test' } },
    ];
    const loader = new ArrayLoader(docs);
    const result = [];
    for await (const doc of loader.load()) {
      result.push(doc);
    }
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('doc1');
    expect(result[1].content).toBe('World');
  });

  it('handles empty array', async () => {
    const loader = new ArrayLoader([]);
    const result = [];
    for await (const doc of loader.load()) {
      result.push(doc);
    }
    expect(result).toHaveLength(0);
  });
});
