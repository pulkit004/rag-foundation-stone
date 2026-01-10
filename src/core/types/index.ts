export type ContentHash = string;

export type DocumentId = string;

export type ChunkId = string;

export interface DocumentMetadata {
  [key: string]: string | number | boolean | string[];
}

export interface DocumentChunk {
  id: ChunkId;
  documentId: DocumentId;
  content: string;
  contentHash: ContentHash;
  metadata: DocumentMetadata;
  createdAt: Date;
}

export interface RetrievedChunk {
  id: ChunkId;
  documentId: DocumentId;
  contentHash: ContentHash;
  metadata: DocumentMetadata;
  score: number;
}

export interface VectorRecord {
  id: ChunkId;
  embedding: number[];
  contentHash: ContentHash;
  metadata: DocumentMetadata;
}

export interface QueryResult {
  chunks: RetrievedChunk[];
  query: string;
}

export interface AnswerResult {
  answer: string;
  sources: RetrievedChunk[];
  refused: boolean;
  refusalReason?: string;
}
