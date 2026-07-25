import { ChunkId, ContentHash, DocumentMetadata, KeywordRecord, RetrievedChunk } from '../types';

/** Sparse/lexical search counterpart to VectorStore — the "BM25" side of hybrid retrieval. */
export interface KeywordStore {
  index(record: KeywordRecord): Promise<void>;

  indexMany(records: KeywordRecord[]): Promise<void>;

  search(query: string, topK: number, filter?: DocumentMetadata): Promise<RetrievedChunk[]>;

  exists(contentHash: ContentHash): Promise<boolean>;

  delete(id: ChunkId): Promise<void>;

  deleteMany(ids: ChunkId[]): Promise<void>;
}
