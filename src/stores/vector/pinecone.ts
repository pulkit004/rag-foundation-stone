import { VectorStore } from '../../core/interfaces';
import { ChunkId, ContentHash, RetrievedChunk, VectorRecord, DocumentMetadata } from '../../core/types';

export interface PineconeConfig {
  indexName: string;
  namespace?: string;
  dimensions?: number;
}

export interface PineconeVector {
  id: string;
  values: number[];
  metadata: Record<string, unknown>;
}

export interface PineconeQueryResult {
  matches: Array<{
    id: string;
    score: number;
    metadata: Record<string, unknown>;
  }>;
}

export interface PineconeClient {
  upsert(vectors: PineconeVector[]): Promise<void>;
  query(params: {
    vector: number[];
    topK: number;
    filter?: Record<string, unknown>;
  }): Promise<PineconeQueryResult>;
  fetch(ids: string[]): Promise<{ vectors: Record<string, PineconeVector> }>;
  deleteOne(id: string): Promise<void>;
  deleteMany(ids: string[]): Promise<void>;
}

export class PineconeVectorStore implements VectorStore {
  constructor(
    private readonly config: PineconeConfig,
    private readonly client: PineconeClient
  ) {}

  async upsert(record: VectorRecord): Promise<void> {
    await this.upsertMany([record]);
  }

  async upsertMany(records: VectorRecord[]): Promise<void> {
    const vectors: PineconeVector[] = records.map((record) => ({
      id: record.id,
      values: record.embedding,
      metadata: {
        contentHash: record.contentHash,
        ...record.metadata,
      },
    }));

    await this.client.upsert(vectors);
  }

  async query(
    embedding: number[],
    topK: number,
    filter?: DocumentMetadata
  ): Promise<RetrievedChunk[]> {
    const result = await this.client.query({
      vector: embedding,
      topK,
      filter: filter as Record<string, unknown>,
    });

    return result.matches.map((match) => {
      const { contentHash, ...metadata } = match.metadata as {
        contentHash: string;
        [key: string]: unknown;
      };
      return {
        id: match.id,
        documentId: metadata.documentId as string,
        contentHash,
        metadata: metadata as DocumentMetadata,
        score: match.score,
      };
    });
  }

  async exists(contentHash: ContentHash): Promise<boolean> {
    const dims = this.config.dimensions ?? 1536;
    const result = await this.client.query({
      vector: new Array(dims).fill(0),
      topK: 1,
      filter: { contentHash },
    });
    return result.matches.length > 0;
  }

  async delete(id: ChunkId): Promise<void> {
    await this.client.deleteOne(id);
  }

  async deleteMany(ids: ChunkId[]): Promise<void> {
    await this.client.deleteMany(ids);
  }
}
