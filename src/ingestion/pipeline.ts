import { ContentStore, VectorStore, EmbeddingProvider, KeywordStore } from '../core/interfaces';
import { DocumentChunk, VectorRecord, KeywordRecord } from '../core/types';
import { computeContentHash } from '../utils/hash';

export interface IngestionResult {
  chunksProcessed: number;
  chunksSkipped: number;
  chunksStored: number;
  chunksEmbedded: number;
}

export class IngestionPipeline {
  constructor(
    private readonly contentStore: ContentStore,
    private readonly vectorStore: VectorStore,
    private readonly embeddingProvider: EmbeddingProvider,
    private readonly keywordStore?: KeywordStore
  ) {}

  async ingest(chunks: DocumentChunk[]): Promise<IngestionResult> {
    const result: IngestionResult = {
      chunksProcessed: 0,
      chunksSkipped: 0,
      chunksStored: 0,
      chunksEmbedded: 0,
    };

    for (const chunk of chunks) {
      result.chunksProcessed++;

      const contentHash = computeContentHash(chunk.content);
      const normalizedChunk = { ...chunk, contentHash };

      const existsInVector = await this.vectorStore.exists(contentHash);
      if (existsInVector) {
        result.chunksSkipped++;
        continue;
      }

      await this.contentStore.store(normalizedChunk);
      result.chunksStored++;

      const embedding = await this.embeddingProvider.embed(chunk.content);

      const vectorRecord: VectorRecord = {
        id: chunk.id,
        embedding,
        contentHash,
        metadata: {
          ...chunk.metadata,
          documentId: chunk.documentId,
        },
      };

      await this.vectorStore.upsert(vectorRecord);

      if (this.keywordStore) {
        const keywordRecord: KeywordRecord = {
          id: chunk.id,
          documentId: chunk.documentId,
          contentHash,
          content: chunk.content,
          metadata: chunk.metadata,
        };
        await this.keywordStore.index(keywordRecord);
      }

      result.chunksEmbedded++;
    }

    return result;
  }

  async ingestBatch(chunks: DocumentChunk[], batchSize: number = 100): Promise<IngestionResult> {
    const result: IngestionResult = {
      chunksProcessed: 0,
      chunksSkipped: 0,
      chunksStored: 0,
      chunksEmbedded: 0,
    };

    for (let i = 0; i < chunks.length; i += batchSize) {
      const batch = chunks.slice(i, i + batchSize);
      const batchResult = await this.ingest(batch);

      result.chunksProcessed += batchResult.chunksProcessed;
      result.chunksSkipped += batchResult.chunksSkipped;
      result.chunksStored += batchResult.chunksStored;
      result.chunksEmbedded += batchResult.chunksEmbedded;
    }

    return result;
  }
}
