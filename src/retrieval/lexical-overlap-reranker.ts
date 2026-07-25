import { Reranker, RerankCandidate } from '../core/interfaces';
import { RetrievedChunk } from '../core/types';

const TOKEN_PATTERN = /[a-z0-9]+/g;

function tokenize(text: string): string[] {
  return text.toLowerCase().match(TOKEN_PATTERN) ?? [];
}

/**
 * Dependency-free reference Reranker: scores each candidate by the density
 * of query terms actually present in its text (query-term hits / passage
 * length), independent of whatever score got it into the candidate set.
 *
 * This is NOT a cross-encoder and does not evaluate token-to-token semantic
 * interaction the way the blueprint's Stage-2 reranker is meant to — it's a
 * cheap, deterministic second opinion, useful for tests and as a wiring
 * reference. Swap in a real cross-encoder (Cohere Rerank, a hosted Bedrock
 * reranker, a local model) for production precision gains.
 */
export class LexicalOverlapReranker implements Reranker {
  async rerank(query: string, candidates: RerankCandidate[], topK: number): Promise<RetrievedChunk[]> {
    const queryTerms = [...new Set(tokenize(query))];
    if (queryTerms.length === 0) {
      return candidates.slice(0, topK).map((c) => c.chunk);
    }

    const scored = candidates.map(({ chunk, content }) => {
      const passageTerms = tokenize(content);
      if (passageTerms.length === 0) return { chunk, score: 0 };

      const passageTermSet = new Set(passageTerms);
      const hits = queryTerms.filter((term) => passageTermSet.has(term)).length;
      const density = hits / Math.sqrt(passageTerms.length);
      const coverage = hits / queryTerms.length;
      const score = density * coverage;

      return { chunk: { ...chunk, score }, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map((item) => item.chunk);
  }
}
