/**
 * Embedding Guardrails
 *
 * Provides guardrails for the embedding pipeline to filter chunks
 * that would hurt retrieval quality. Ported from SetuHQ/docs.
 *
 * IMPORTANT: This module does NOT modify chunks.
 * It only provides decision logic for the embedding pipeline.
 */

/**
 * Embedding thresholds
 */
export const MIN_EMBEDDABLE_TOKENS = 50;    // Below this: too little semantic content
export const MAX_EMBEDDABLE_TOKENS = 1600;  // Above this: dominates vector search (Titan v2 supports 8192)
export const OVERSIZED_THRESHOLD = 1200;    // Flag for special handling

export interface EmbeddableChunk {
  content: string;
  tokenCount: number;
  metadata?: Record<string, unknown>;
}

export interface EmbeddingGuardrailConfig {
  minTokens?: number;
  maxTokens?: number;
  oversizedThreshold?: number;
  forceEmbedPatterns?: string[];
}

export interface ChunkCategory<T> {
  embeddable: T[];
  tooSmall: T[];
  tooLarge: T[];
  oversized: T[];
  stats: {
    total: number;
    embeddable: number;
    tooSmall: number;
    tooLarge: number;
    oversized: number;
  };
}

/**
 * Determines if a chunk should be embedded based on token thresholds.
 */
export function shouldEmbed(
  tokenCount: number,
  config: EmbeddingGuardrailConfig = {}
): boolean {
  const minTokens = config.minTokens ?? MIN_EMBEDDABLE_TOKENS;
  const maxTokens = config.maxTokens ?? MAX_EMBEDDABLE_TOKENS;

  if (tokenCount < minTokens) return false;
  if (tokenCount > maxTokens) return false;

  return true;
}

/**
 * Categorizes chunks by embeddability.
 */
export function categorizeChunks<T extends EmbeddableChunk>(
  chunks: T[],
  config: EmbeddingGuardrailConfig = {}
): ChunkCategory<T> {
  const minTokens = config.minTokens ?? MIN_EMBEDDABLE_TOKENS;
  const maxTokens = config.maxTokens ?? MAX_EMBEDDABLE_TOKENS;
  const oversized = config.oversizedThreshold ?? OVERSIZED_THRESHOLD;

  const result: ChunkCategory<T> = {
    embeddable: [],
    tooSmall: [],
    tooLarge: [],
    oversized: [],
    stats: { total: chunks.length, embeddable: 0, tooSmall: 0, tooLarge: 0, oversized: 0 }
  };

  for (const chunk of chunks) {
    const tc = chunk.tokenCount;

    if (tc < minTokens) {
      result.tooSmall.push(chunk);
      result.stats.tooSmall++;
    } else if (tc > maxTokens) {
      result.tooLarge.push(chunk);
      result.stats.tooLarge++;
    } else {
      result.embeddable.push(chunk);
      result.stats.embeddable++;
    }

    if (tc > oversized) {
      result.oversized.push(chunk);
      result.stats.oversized++;
    }
  }

  return result;
}

/**
 * Validates that a chunk has minimum required content for embedding.
 */
export function isValidForEmbedding(chunk: EmbeddableChunk): boolean {
  return !!(
    chunk.content &&
    chunk.content.trim().length > 0 &&
    chunk.tokenCount >= MIN_EMBEDDABLE_TOKENS
  );
}
