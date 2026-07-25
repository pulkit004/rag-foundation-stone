import { describe, it, expect } from 'vitest';
import { LexicalOverlapReranker } from '../../src/retrieval/lexical-overlap-reranker';
import { RerankCandidate } from '../../src/core/interfaces';
import { RetrievedChunk } from '../../src/core/types';

function candidate(id: string, content: string): RerankCandidate {
  const chunk: RetrievedChunk = { id, documentId: id, contentHash: `hash-${id}`, metadata: {}, score: 0.5 };
  return { chunk, content };
}

describe('LexicalOverlapReranker', () => {
  it('promotes a shorter, more query-dense passage over a longer, diluted one', async () => {
    const reranker = new LexicalOverlapReranker();
    const candidates = [
      candidate('diluted', 'The quarterly report covers many topics including revenue, headcount, office moves, and eventually mentions the embedding model dimensions in passing near the end of a long document.'),
      candidate('dense', 'The embedding model uses 1024 dimensions.'),
    ];

    const results = await reranker.rerank('embedding model dimensions', candidates, 2);
    expect(results[0].id).toBe('dense');
  });

  it('respects topK', async () => {
    const reranker = new LexicalOverlapReranker();
    const candidates = [candidate('a', 'alpha'), candidate('b', 'alpha beta'), candidate('c', 'alpha beta gamma')];

    const results = await reranker.rerank('alpha', candidates, 1);
    expect(results).toHaveLength(1);
  });

  it('falls back to input order (truncated to topK) for an empty query', async () => {
    const reranker = new LexicalOverlapReranker();
    const candidates = [candidate('a', 'alpha'), candidate('b', 'beta')];

    const results = await reranker.rerank('', candidates, 2);
    expect(results.map((r) => r.id)).toEqual(['a', 'b']);
  });
});
