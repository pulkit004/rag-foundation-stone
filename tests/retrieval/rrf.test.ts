import { describe, it, expect } from 'vitest';
import { reciprocalRankFusion } from '../../src/retrieval/rrf';
import { RetrievedChunk } from '../../src/core/types';

function chunk(id: string, score: number): RetrievedChunk {
  return { id, documentId: id, contentHash: `hash-${id}`, metadata: {}, score };
}

describe('reciprocalRankFusion', () => {
  it('ranks a document appearing near the top of both lists above one appearing in only one list', () => {
    const vectorList = [chunk('a', 0.9), chunk('b', 0.5)];
    const keywordList = [chunk('a', 12.3), chunk('c', 8.1)];

    const fused = reciprocalRankFusion([vectorList, keywordList]);

    expect(fused[0].id).toBe('a');
    expect(fused.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  it('computes the exact RRF score with the default k=60', () => {
    const vectorList = [chunk('a', 0.9)];
    const keywordList = [chunk('a', 12.3)];

    const fused = reciprocalRankFusion([vectorList, keywordList]);

    // rank 1 in both lists: 1/(60+1) + 1/(60+1)
    expect(fused[0].score).toBeCloseTo(2 / 61, 10);
  });

  it('discards the original raw scores entirely', () => {
    const vectorList = [chunk('a', 0.9999)];
    const fused = reciprocalRankFusion([vectorList]);

    expect(fused[0].score).not.toBe(0.9999);
    expect(fused[0].score).toBeCloseTo(1 / 61, 10);
  });

  it('respects a custom k', () => {
    const vectorList = [chunk('a', 1)];
    const fused = reciprocalRankFusion([vectorList], { k: 30 });

    expect(fused[0].score).toBeCloseTo(1 / 31, 10);
  });

  it('handles an empty list gracefully', () => {
    expect(reciprocalRankFusion([[], []])).toEqual([]);
  });
});
