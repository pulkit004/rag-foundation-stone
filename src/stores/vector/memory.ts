import { VectorStore } from '../../core/interfaces';
import { ChunkId, ContentHash, RetrievedChunk, VectorRecord, DocumentMetadata } from '../../core/types';

interface StoredRecord extends VectorRecord {
  norm: number;
}

export class MemoryVectorStore implements VectorStore {
  private records: Map<ChunkId, StoredRecord> = new Map();
  private hashIndex: Map<ContentHash, ChunkId> = new Map();

  async upsert(record: VectorRecord): Promise<void> {
    const norm = this.computeNorm(record.embedding);
    this.records.set(record.id, { ...record, norm });
    this.hashIndex.set(record.contentHash, record.id);
  }

  async upsertMany(records: VectorRecord[]): Promise<void> {
    await Promise.all(records.map((record) => this.upsert(record)));
  }

  async query(
    embedding: number[],
    topK: number,
    filter?: DocumentMetadata
  ): Promise<RetrievedChunk[]> {
    const queryNorm = this.computeNorm(embedding);
    const scored: Array<{ chunk: RetrievedChunk; score: number }> = [];

    for (const record of this.records.values()) {
      if (filter && !this.matchesFilter(record.metadata, filter)) {
        continue;
      }

      const dotProduct = this.dotProduct(embedding, record.embedding);
      const similarity = dotProduct / (queryNorm * record.norm);

      scored.push({
        chunk: {
          id: record.id,
          documentId: record.metadata.documentId as string,
          contentHash: record.contentHash,
          metadata: record.metadata,
          score: similarity,
        },
        score: similarity,
      });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map((item) => item.chunk);
  }

  async exists(contentHash: ContentHash): Promise<boolean> {
    return this.hashIndex.has(contentHash);
  }

  async delete(id: ChunkId): Promise<void> {
    const record = this.records.get(id);
    if (record) {
      this.records.delete(id);
      this.hashIndex.delete(record.contentHash);
    }
  }

  async deleteMany(ids: ChunkId[]): Promise<void> {
    await Promise.all(ids.map((id) => this.delete(id)));
  }

  private computeNorm(vector: number[]): number {
    return Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
  }

  private dotProduct(a: number[], b: number[]): number {
    return a.reduce((sum, val, i) => sum + val * b[i], 0);
  }

  private matchesFilter(metadata: DocumentMetadata, filter: DocumentMetadata): boolean {
    for (const [key, value] of Object.entries(filter)) {
      if (metadata[key] !== value) {
        return false;
      }
    }
    return true;
  }
}
