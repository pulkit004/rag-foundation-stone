import { VectorStore, EmbeddingProvider } from '../core/interfaces';
import { QueryResult, DocumentMetadata } from '../core/types';

export interface RetrievalConfig {
  topK: number;
  scoreThreshold?: number;
}

export class Retriever {
  constructor(
    private readonly vectorStore: VectorStore,
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly config: RetrievalConfig
  ) {}

  async retrieve(query: string, filter?: DocumentMetadata): Promise<QueryResult> {
    const embedding = await this.embeddingProvider.embed(query);

    let chunks = await this.vectorStore.query(embedding, this.config.topK, filter);

    if (this.config.scoreThreshold !== undefined) {
      chunks = chunks.filter((chunk) => chunk.score >= this.config.scoreThreshold!);
    }

    return {
      chunks,
      query,
    };
  }
}
