export type ContentHash = string;

export type DocumentId = string;

export type ChunkId = string;

/**
 * A validated tenant identifier (see tenancy/tenant-id.ts for construction).
 * Doubles as the Pinecone namespace and the content-store scoping segment for
 * that tenant — the two boundaries are kept in lockstep by construction
 * rather than passed around separately.
 */
export type TenantId = string;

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

export interface KeywordRecord {
  id: ChunkId;
  documentId: DocumentId;
  contentHash: ContentHash;
  /** Raw chunk text — BM25 needs the actual terms, unlike VectorStore which only ever sees an embedding. */
  content: string;
  metadata: DocumentMetadata;
}

export interface QueryResult {
  chunks: RetrievedChunk[];
  query: string;
}

export interface AuditRetrievedEntry {
  documentId: DocumentId;
  contentHash: ContentHash;
  score: number;
}

/**
 * The prototype ancestor of a future SIEM schema (mirrors rag-prototype's
 * audit.jsonl): who asked what, what was retrieved, what was answered.
 * Field names are meant to stay stable — consumers may build dashboards or
 * alerting off of them.
 */
export interface AuditRecord {
  requestId: string;
  ts: string;
  query: string;
  retrieved: AuditRetrievedEntry[];
  refused: boolean;
  refusalReason?: string;
  answer?: string;
  flags: string[];
  latencyMs: number;
}

/**
 * One record per query() call, meant for a metrics backend (CloudWatch,
 * Datadog, Prometheus) rather than the line-per-event audit log — a
 * dashboard/alerting surface for cost, cache effectiveness, and routing,
 * not a forensic trail.
 */
export interface CostMetricEvent {
  requestId: string;
  ts: string;
  latencyMs: number;
  refused: boolean;
  refusalReason?: string;
  /** True when answered entirely from the semantic cache (no retrieval, no LLM call). */
  cacheHit: boolean;
  /** True when refused pre-retrieval by the spend-ledger circuit breaker. */
  circuitBreakerTripped: boolean;
  /** Present only when a costRouter is configured. */
  modelTier?: string;
  /** Present only when a spendLedger is configured and the query actually reached the LLM. */
  estimatedCostUsd?: number;
}

export interface AnswerResult {
  answer: string;
  /** Chunks the answer actually cited, filtered from the retrieved set — not every chunk that was retrieved. */
  sources: RetrievedChunk[];
  refused: boolean;
  refusalReason?: string;
  /**
   * Citation-integrity signals, e.g. "stripped_invalid_citations:[3,5]" when the LLM cited a
   * bracket number outside the context it was given, or "answer_has_no_citations" when a
   * non-refused answer cited nothing. Always present; empty when the answer is clean.
   */
  flags: string[];
}
