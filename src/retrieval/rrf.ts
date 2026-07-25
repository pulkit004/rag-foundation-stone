import { ChunkId, RetrievedChunk } from '../core/types';

export interface RRFConfig {
  /**
   * Rank-fusion constant. Lower (30-40) favors top-1 precision — a document
   * ranked #1 in one list dominates. Higher (80-100) favors consensus —
   * documents ranked moderately well across multiple lists win out. 60 is
   * the standard default (Cormack et al. 2009), sitting in between.
   */
  k?: number;
}

/**
 * Reciprocal Rank Fusion: merges ranked lists from incomparable scoring
 * systems (BM25's unbounded term-frequency scores vs. a vector store's
 * bounded cosine similarities) by rank position rather than raw score,
 * which cannot be normalized against each other without distorting one or
 * the other. Raw scores are discarded entirely — the fused RetrievedChunk's
 * `score` is the RRF score, not a similarity or relevance measure.
 */
export function reciprocalRankFusion(rankedLists: RetrievedChunk[][], config: RRFConfig = {}): RetrievedChunk[] {
  const k = config.k ?? 60;
  const fusedScore = new Map<ChunkId, number>();
  const chunkById = new Map<ChunkId, RetrievedChunk>();

  for (const list of rankedLists) {
    list.forEach((chunk, index) => {
      const rank = index + 1;
      const contribution = 1 / (k + rank);
      fusedScore.set(chunk.id, (fusedScore.get(chunk.id) ?? 0) + contribution);
      if (!chunkById.has(chunk.id)) chunkById.set(chunk.id, chunk);
    });
  }

  return [...fusedScore.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, score]) => ({ ...chunkById.get(id)!, score }));
}
