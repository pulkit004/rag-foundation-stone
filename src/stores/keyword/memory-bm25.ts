import { KeywordStore } from '../../core/interfaces';
import { ChunkId, ContentHash, DocumentMetadata, KeywordRecord, RetrievedChunk } from '../../core/types';

export interface MemoryBM25Config {
  /** Term-frequency saturation. Higher lets repeated terms keep contributing; standard range 1.2-2.0. */
  k1?: number;
  /** Length-normalization strength, 0 (off) to 1 (full). Standard default 0.75. */
  b?: number;
}

interface IndexedDoc {
  record: KeywordRecord;
  termFreq: Map<string, number>;
  length: number;
}

const TOKEN_PATTERN = /[a-z0-9]+/g;

function tokenize(text: string): string[] {
  return text.toLowerCase().match(TOKEN_PATTERN) ?? [];
}

/**
 * Reference in-memory BM25 (Okapi) implementation — the sparse/lexical half
 * of hybrid retrieval, meant to sit alongside a VectorStore the same way
 * MemoryVectorStore does for the dense half. Swap for a real search backend
 * (Elasticsearch, OpenSearch, Postgres full-text) in production; this one
 * doesn't persist or scale beyond what fits in memory.
 */
export class MemoryBM25Store implements KeywordStore {
  private readonly k1: number;
  private readonly b: number;
  private docs: Map<ChunkId, IndexedDoc> = new Map();
  private docFreq: Map<string, number> = new Map();
  private hashIndex: Map<ContentHash, ChunkId> = new Map();
  private totalLength = 0;

  constructor(config: MemoryBM25Config = {}) {
    this.k1 = config.k1 ?? 1.5;
    this.b = config.b ?? 0.75;
  }

  async index(record: KeywordRecord): Promise<void> {
    if (this.docs.has(record.id)) {
      await this.delete(record.id);
    }

    const tokens = tokenize(record.content);
    const termFreq = new Map<string, number>();
    for (const token of tokens) {
      termFreq.set(token, (termFreq.get(token) ?? 0) + 1);
    }

    for (const term of termFreq.keys()) {
      this.docFreq.set(term, (this.docFreq.get(term) ?? 0) + 1);
    }

    this.docs.set(record.id, { record, termFreq, length: tokens.length });
    this.hashIndex.set(record.contentHash, record.id);
    this.totalLength += tokens.length;
  }

  async indexMany(records: KeywordRecord[]): Promise<void> {
    for (const record of records) {
      await this.index(record);
    }
  }

  async search(query: string, topK: number, filter?: DocumentMetadata): Promise<RetrievedChunk[]> {
    const queryTerms = [...new Set(tokenize(query))];
    if (queryTerms.length === 0 || this.docs.size === 0) return [];

    const avgLength = this.totalLength / this.docs.size;
    const scored: Array<{ chunk: RetrievedChunk; score: number }> = [];

    for (const doc of this.docs.values()) {
      if (filter && !this.matchesFilter(doc.record.metadata, filter)) continue;

      let score = 0;
      for (const term of queryTerms) {
        const freq = doc.termFreq.get(term);
        if (!freq) continue;

        const docFreq = this.docFreq.get(term) ?? 0;
        const idf = Math.log(1 + (this.docs.size - docFreq + 0.5) / (docFreq + 0.5));
        const numerator = freq * (this.k1 + 1);
        const denominator = freq + this.k1 * (1 - this.b + (this.b * doc.length) / avgLength);
        score += idf * (numerator / denominator);
      }

      if (score > 0) {
        scored.push({
          chunk: {
            id: doc.record.id,
            documentId: doc.record.documentId,
            contentHash: doc.record.contentHash,
            metadata: doc.record.metadata,
            score,
          },
          score,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map((item) => item.chunk);
  }

  async exists(contentHash: ContentHash): Promise<boolean> {
    return this.hashIndex.has(contentHash);
  }

  async delete(id: ChunkId): Promise<void> {
    const doc = this.docs.get(id);
    if (!doc) return;

    for (const term of doc.termFreq.keys()) {
      const count = this.docFreq.get(term) ?? 0;
      if (count <= 1) this.docFreq.delete(term);
      else this.docFreq.set(term, count - 1);
    }

    this.totalLength -= doc.length;
    this.docs.delete(id);
    this.hashIndex.delete(doc.record.contentHash);
  }

  async deleteMany(ids: ChunkId[]): Promise<void> {
    for (const id of ids) {
      await this.delete(id);
    }
  }

  private matchesFilter(metadata: DocumentMetadata, filter: DocumentMetadata): boolean {
    for (const [key, value] of Object.entries(filter)) {
      if (metadata[key] !== value) return false;
    }
    return true;
  }
}
