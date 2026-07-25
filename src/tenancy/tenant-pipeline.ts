import { ContentStore, VectorStore, EmbeddingProvider, LLMProvider, AuditSink, KeywordStore, Reranker, SemanticCache, MetricsSink } from '../core/interfaces';
import { TenantId } from '../core/types';
import { RAGPipeline } from '../pipeline/rag-pipeline';
import { FilesystemContentStore } from '../stores/content/filesystem';
import { HybridRetrievalConfig } from '../retrieval/hybrid-retriever';
import { TextSplitter } from '../splitting/text-splitter';
import { RetrievalConfig } from '../retrieval/retriever';
import { AnswerConfig } from '../answer/generator';
import { ModelRouter } from '../cost/model-router';
import { SpendLedger } from '../cost/spend-ledger';
import { tenantNamespace, tenantContentPath } from './tenant-id';

export interface TenantPipelineConfig {
  tenantId: TenantId;
  /**
   * Base directory all tenants' content is scoped under, e.g. "./data/content".
   * Only used as a fallback when createContentStore isn't given; required in
   * that case (falls back to a local FilesystemContentStore per tenant).
   */
  contentBasePath?: string;
  /**
   * Builds this tenant's vector store, given its namespace. A callback rather
   * than a fixed Pinecone config so the isolation boundary (one namespace per
   * tenant, never shared) is enforced by construction — the namespace can't
   * be forgotten or hardcoded wrong at a call site — while staying agnostic
   * to which VectorStore backend is behind it.
   */
  createVectorStore: (namespace: string) => VectorStore;
  /**
   * Builds this tenant's content store, given its tenant id — e.g. a
   * SupabaseContentStore scoped to that tenant. Falls back to a local
   * FilesystemContentStore under contentBasePath when omitted (fine for
   * local dev/single-instance use, not for a multi-server deployment).
   */
  createContentStore?: (tenantId: TenantId) => ContentStore;
  embeddingProvider: EmbeddingProvider;
  llmProvider: LLMProvider;
  textSplitter?: TextSplitter;
  retrieval?: RetrievalConfig;
  answer?: AnswerConfig;
  batchSize?: number;
  auditSink?: AuditSink;
  keywordStore?: KeywordStore;
  reranker?: Reranker;
  hybridRetrieval?: HybridRetrievalConfig;
  costRouter?: ModelRouter;
  spendLedger?: SpendLedger;
  semanticCache?: SemanticCache;
  defaultCostPerMillionTokens?: number;
  metricsSink?: MetricsSink;
}

/** Builds a RAGPipeline scoped to one tenant's namespace and content store. */
export function createTenantPipeline(config: TenantPipelineConfig): RAGPipeline {
  const vectorStore = config.createVectorStore(tenantNamespace(config.tenantId));

  let contentStore: ContentStore;
  if (config.createContentStore) {
    contentStore = config.createContentStore(config.tenantId);
  } else {
    if (!config.contentBasePath) {
      throw new Error('createTenantPipeline requires either createContentStore or contentBasePath.');
    }
    contentStore = new FilesystemContentStore(tenantContentPath(config.contentBasePath, config.tenantId));
  }

  return new RAGPipeline({
    contentStore,
    vectorStore,
    embeddingProvider: config.embeddingProvider,
    llmProvider: config.llmProvider,
    textSplitter: config.textSplitter,
    retrieval: config.retrieval,
    answer: config.answer,
    batchSize: config.batchSize,
    auditSink: config.auditSink,
    keywordStore: config.keywordStore,
    reranker: config.reranker,
    hybridRetrieval: config.hybridRetrieval,
    costRouter: config.costRouter,
    spendLedger: config.spendLedger,
    semanticCache: config.semanticCache,
    defaultCostPerMillionTokens: config.defaultCostPerMillionTokens,
    metricsSink: config.metricsSink,
  });
}
