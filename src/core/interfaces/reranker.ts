import { RetrievedChunk } from '../types';

export interface RerankCandidate {
  chunk: RetrievedChunk;
  /** Full chunk text, fetched from the ContentStore — a real cross-encoder scores query/passage pairs, not just metadata. */
  content: string;
}

/**
 * Stage-2 precision reranker, applied to the broad candidate set a hybrid
 * (or single) retrieval stage returns. BYO like LLMProvider/EmbeddingProvider —
 * plug in a real cross-encoder (Cohere Rerank, Bedrock, a local model) for
 * production; see LexicalOverlapReranker for a dependency-free reference
 * implementation that is NOT a substitute for one.
 */
export interface Reranker {
  rerank(query: string, candidates: RerankCandidate[], topK: number): Promise<RetrievedChunk[]>;
}
