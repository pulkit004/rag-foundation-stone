import { VectorStore, KeywordStore, EmbeddingProvider, ContentStore, Reranker, RerankCandidate } from '../core/interfaces';
import { QueryResult, DocumentMetadata, RetrievedChunk } from '../core/types';
import { reciprocalRankFusion, RRFConfig } from './rrf';

export interface HybridRetrievalConfig {
  /** Final number of chunks returned (post-fusion, post-rerank if a reranker is set). */
  topK: number;
  scoreThreshold?: number;
  /** Stage-1 broad-recall candidate count from the dense side. Default 20. */
  vectorCandidates?: number;
  /** Stage-1 broad-recall candidate count from the sparse (BM25) side. Default 20. */
  keywordCandidates?: number;
  rrf?: RRFConfig;
}

/**
 * Two-stage retrieval: BM25 (sparse) + vector (dense) run in parallel, fused
 * by Reciprocal Rank Fusion into one broad candidate set, optionally
 * narrowed by a Reranker. Same `.retrieve()` shape as the plain Retriever so
 * either can be handed to RAGPipeline interchangeably.
 */
export class HybridRetriever {
  constructor(
    private readonly vectorStore: VectorStore,
    private readonly keywordStore: KeywordStore,
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly contentStore: ContentStore,
    private readonly config: HybridRetrievalConfig,
    private readonly reranker?: Reranker
  ) {}

  async retrieve(query: string, filter?: DocumentMetadata): Promise<QueryResult> {
    const embedding = await this.embeddingProvider.embed(query);
    const vectorCandidates = this.config.vectorCandidates ?? 20;
    const keywordCandidates = this.config.keywordCandidates ?? 20;

    const [vectorHits, keywordHits] = await Promise.all([
      this.vectorStore.query(embedding, vectorCandidates, filter),
      this.keywordStore.search(query, keywordCandidates, filter),
    ]);

    const fused = reciprocalRankFusion([vectorHits, keywordHits], this.config.rrf);

    let results: RetrievedChunk[];
    if (this.reranker) {
      const candidates: RerankCandidate[] = await Promise.all(
        fused.map(async (chunk) => ({ chunk, content: await this.contentStore.retrieve(chunk.contentHash) }))
      );
      results = await this.reranker.rerank(query, candidates, this.config.topK);
    } else {
      results = fused.slice(0, this.config.topK);
    }

    if (this.config.scoreThreshold !== undefined) {
      results = results.filter((chunk) => chunk.score >= this.config.scoreThreshold!);
    }

    return { chunks: results, query };
  }
}
