import { ChunkId, ContentHash, RetrievedChunk, VectorRecord, DocumentMetadata } from '../types';

export interface VectorStore {
  upsert(record: VectorRecord): Promise<void>;

  upsertMany(records: VectorRecord[]): Promise<void>;

  query(embedding: number[], topK: number, filter?: DocumentMetadata): Promise<RetrievedChunk[]>;

  exists(contentHash: ContentHash): Promise<boolean>;

  delete(id: ChunkId): Promise<void>;

  deleteMany(ids: ChunkId[]): Promise<void>;
}
