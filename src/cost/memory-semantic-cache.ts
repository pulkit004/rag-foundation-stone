import { createHash } from 'crypto';
import { SemanticCache, EmbeddingProvider } from '../core/interfaces';
import { AnswerResult } from '../core/types';
import { cosineSimilarity } from '../utils/similarity';

export interface MemorySemanticCacheConfig {
  /**
   * Cosine-similarity threshold for a Layer-2 hit. Deliberately strict
   * (blueprint default 0.95) — a looser threshold risks answering "capital
   * of France" from a cached "capital of Germany" entry, since those two
   * queries sit close together in embedding space despite being about
   * different entities.
   */
  similarityThreshold?: number;
  ttlMs?: number;
  now?: () => number;
}

interface CacheEntry {
  hash: string;
  embedding: number[];
  result: AnswerResult;
  cachedAt: number;
}

/**
 * Two-layer cache: Layer 1 is an exact-match hash lookup (sub-ms, no
 * embedding call). Layer 2 falls back to embedding-similarity search over
 * everything cached so far, only reached on a Layer-1 miss. Reference
 * in-memory implementation — swap for Redis (Layer 1) + a vector store
 * (Layer 2) at scale; this doesn't persist or bound its own size.
 */
export class MemorySemanticCache implements SemanticCache {
  private readonly threshold: number;
  private readonly ttlMs?: number;
  private readonly now: () => number;
  private byHash = new Map<string, CacheEntry>();
  private entries: CacheEntry[] = [];

  constructor(
    private readonly embeddingProvider: EmbeddingProvider,
    config: MemorySemanticCacheConfig = {}
  ) {
    this.threshold = config.similarityThreshold ?? 0.95;
    this.ttlMs = config.ttlMs;
    this.now = config.now ?? Date.now;
  }

  async get(query: string): Promise<AnswerResult | null> {
    this.evictExpired();

    const hash = this.hashQuery(query);
    const exact = this.byHash.get(hash);
    if (exact) return exact.result;

    if (this.entries.length === 0) return null;

    const embedding = await this.embeddingProvider.embed(query);
    let best: { entry: CacheEntry; similarity: number } | null = null;
    for (const entry of this.entries) {
      const similarity = cosineSimilarity(embedding, entry.embedding);
      if (!best || similarity > best.similarity) best = { entry, similarity };
    }

    return best && best.similarity >= this.threshold ? best.entry.result : null;
  }

  async set(query: string, result: AnswerResult): Promise<void> {
    const hash = this.hashQuery(query);
    const embedding = await this.embeddingProvider.embed(query);
    const entry: CacheEntry = { hash, embedding, result, cachedAt: this.now() };

    const existingIndex = this.entries.findIndex((e) => e.hash === hash);
    if (existingIndex >= 0) this.entries.splice(existingIndex, 1);

    this.byHash.set(hash, entry);
    this.entries.push(entry);
  }

  private hashQuery(query: string): string {
    return createHash('sha256').update(query.trim().toLowerCase()).digest('hex');
  }

  private evictExpired(): void {
    if (!this.ttlMs) return;
    const cutoff = this.now() - this.ttlMs;
    const expired = this.entries.filter((e) => e.cachedAt < cutoff);
    if (expired.length === 0) return;

    for (const entry of expired) this.byHash.delete(entry.hash);
    this.entries = this.entries.filter((e) => e.cachedAt >= cutoff);
  }
}
