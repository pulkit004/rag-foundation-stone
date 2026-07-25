import { ContentStore, VectorStore, EmbeddingProvider, LLMProvider, AuditSink, KeywordStore, Reranker, SemanticCache, MetricsSink } from '../core/interfaces';
import { DocumentChunk, DocumentMetadata, QueryResult, AnswerResult } from '../core/types';
import { IngestionPipeline, IngestionResult } from '../ingestion/pipeline';
import { Retriever, RetrievalConfig } from '../retrieval/retriever';
import { HybridRetriever, HybridRetrievalConfig } from '../retrieval/hybrid-retriever';
import { AnswerGenerator, AnswerConfig } from '../answer/generator';
import { TextSplitter, TextChunk } from '../splitting/text-splitter';
import { SimpleSplitter } from '../splitting/simple-splitter';
import { DocumentLoader, RawDocument } from '../loaders/document-loader';
import { ArrayLoader } from '../loaders/array-loader';
import { computeContentHash } from '../utils/hash';
import { newRequestId } from '../audit/request-id';
import { ModelRouter } from '../cost/model-router';
import { SpendLedger } from '../cost/spend-ledger';
import { estimateTokens, estimateCostUsd } from '../cost/estimate-cost';

export interface RAGPipelineConfig {
  contentStore: ContentStore;
  vectorStore: VectorStore;
  embeddingProvider: EmbeddingProvider;
  llmProvider: LLMProvider;
  textSplitter?: TextSplitter;
  retrieval?: RetrievalConfig;
  answer?: AnswerConfig;
  batchSize?: number;
  auditSink?: AuditSink;
  /**
   * When set, ingestion also indexes chunks into BM25 and retrieval becomes
   * hybrid (sparse + dense, fused via RRF) instead of vector-only.
   */
  keywordStore?: KeywordStore;
  /** Stage-2 precision reranker applied after RRF fusion. Only takes effect when keywordStore is also set. */
  reranker?: Reranker;
  hybridRetrieval?: HybridRetrievalConfig;
  /** Complexity-scored model routing (Layer 4). When set, overrides llmProvider per-query based on query complexity. */
  costRouter?: ModelRouter;
  /** Circuit breaker: blocks LLM calls outright once the current window's spend hits the limit. */
  spendLedger?: SpendLedger;
  /** Checked before retrieval; a hit skips both retrieval and generation entirely. */
  semanticCache?: SemanticCache;
  /** Used to price spendLedger entries when costRouter isn't set (or a tier omits its own price). Default $5/1M tokens. */
  defaultCostPerMillionTokens?: number;
  /** Cost/cache/routing metrics, one event per query() call — a dashboard/alerting feed, separate from auditSink's forensic log. */
  metricsSink?: MetricsSink;
}

export class RAGPipeline {
  private readonly ingestion: IngestionPipeline;
  private readonly retriever: Retriever | HybridRetriever;
  private readonly answerGenerator: AnswerGenerator;
  private readonly textSplitter: TextSplitter;
  private readonly batchSize: number;
  private readonly auditSink?: AuditSink;
  private readonly contentStore: ContentStore;
  private readonly answerConfig?: AnswerConfig;
  private readonly costRouter?: ModelRouter;
  private readonly spendLedger?: SpendLedger;
  private readonly semanticCache?: SemanticCache;
  private readonly defaultCostPerMillionTokens: number;
  private readonly metricsSink?: MetricsSink;

  constructor(config: RAGPipelineConfig) {
    this.ingestion = new IngestionPipeline(
      config.contentStore,
      config.vectorStore,
      config.embeddingProvider,
      config.keywordStore
    );
    this.retriever = config.keywordStore
      ? new HybridRetriever(
          config.vectorStore,
          config.keywordStore,
          config.embeddingProvider,
          config.contentStore,
          config.hybridRetrieval ?? {
            topK: config.retrieval?.topK ?? 5,
            scoreThreshold: config.retrieval?.scoreThreshold ?? 0.7,
          },
          config.reranker
        )
      : new Retriever(
          config.vectorStore,
          config.embeddingProvider,
          config.retrieval ?? { topK: 5, scoreThreshold: 0.7 }
        );
    this.answerGenerator = new AnswerGenerator(
      config.contentStore,
      config.llmProvider,
      config.answer
    );
    this.textSplitter = config.textSplitter ?? new SimpleSplitter({ maxTokens: 500 });
    this.batchSize = config.batchSize ?? 100;
    this.auditSink = config.auditSink;
    this.contentStore = config.contentStore;
    this.answerConfig = config.answer;
    this.costRouter = config.costRouter;
    this.spendLedger = config.spendLedger;
    this.semanticCache = config.semanticCache;
    this.defaultCostPerMillionTokens = config.defaultCostPerMillionTokens ?? 5;
    this.metricsSink = config.metricsSink;
  }

  async ingest(loader: DocumentLoader): Promise<IngestionResult> {
    const allChunks: DocumentChunk[] = [];

    for await (const doc of loader.load()) {
      const textChunks = this.textSplitter.split(doc.content, doc.metadata);
      const docChunks = this.textChunksToDocumentChunks(textChunks, doc);
      allChunks.push(...docChunks);
    }

    return this.ingestion.ingestBatch(allChunks, this.batchSize);
  }

  async ingestChunks(chunks: DocumentChunk[]): Promise<IngestionResult> {
    return this.ingestion.ingestBatch(chunks, this.batchSize);
  }

  async ingestText(
    text: string,
    documentId: string,
    metadata?: Record<string, unknown>
  ): Promise<IngestionResult> {
    const doc: RawDocument = {
      id: documentId,
      content: text,
      metadata: metadata ?? {},
    };
    const loader = new ArrayLoader([doc]);
    return this.ingest(loader);
  }

  async query(question: string, filter?: DocumentMetadata): Promise<AnswerResult> {
    const requestId = newRequestId();
    const startedAt = Date.now();

    if (this.semanticCache) {
      const cached = await this.semanticCache.get(question);
      if (cached) {
        const result: AnswerResult = { ...cached, flags: [...cached.flags, 'cache_hit'] };
        const latencyMs = Date.now() - startedAt;
        if (this.auditSink) {
          await this.auditSink.log({
            requestId,
            query: question,
            retrieved: [],
            refused: result.refused,
            refusalReason: result.refusalReason,
            answer: result.refused ? undefined : result.answer,
            flags: result.flags,
            latencyMs,
          });
        }
        if (this.metricsSink) {
          await this.metricsSink.record({
            requestId,
            ts: new Date().toISOString(),
            latencyMs,
            refused: result.refused,
            refusalReason: result.refusalReason,
            cacheHit: true,
            circuitBreakerTripped: false,
            modelTier: this.extractModelTier(result.flags),
          });
        }
        return result;
      }
    }

    if (this.spendLedger?.isTripped()) {
      const blocked: AnswerResult = {
        answer: '',
        sources: [],
        refused: true,
        refusalReason: 'Hourly spend limit reached; request blocked before calling the LLM.',
        flags: ['circuit_breaker_tripped'],
      };
      const latencyMs = Date.now() - startedAt;
      if (this.auditSink) {
        await this.auditSink.log({
          requestId,
          query: question,
          retrieved: [],
          refused: true,
          refusalReason: blocked.refusalReason,
          flags: blocked.flags,
          latencyMs,
        });
      }
      if (this.metricsSink) {
        await this.metricsSink.record({
          requestId,
          ts: new Date().toISOString(),
          latencyMs,
          refused: true,
          refusalReason: blocked.refusalReason,
          cacheHit: false,
          circuitBreakerTripped: true,
        });
      }
      return blocked;
    }

    const queryResult = await this.retrieve(question, filter);
    const result = await this.answer(queryResult);

    let estimatedCostUsd: number | undefined;
    if (this.spendLedger && !result.refused) {
      const costPerMillion =
        (this.costRouter && this.costRouter.route(question).tier.costPerMillionTokens) ??
        this.defaultCostPerMillionTokens;
      // No real token-usage telemetry from LLMProvider — approximate from what's observable here.
      const estimatedTokens =
        estimateTokens(question) + estimateTokens(result.answer) + queryResult.chunks.length * 100;
      estimatedCostUsd = estimateCostUsd(estimatedTokens, costPerMillion);
      this.spendLedger.recordSpend(estimatedCostUsd);
    }

    if (this.semanticCache && !result.refused) {
      await this.semanticCache.set(question, result);
    }

    const latencyMs = Date.now() - startedAt;

    if (this.auditSink) {
      await this.auditSink.log({
        requestId,
        query: question,
        retrieved: queryResult.chunks.map((chunk) => ({
          documentId: chunk.documentId,
          contentHash: chunk.contentHash,
          score: chunk.score,
        })),
        refused: result.refused,
        refusalReason: result.refusalReason,
        answer: result.refused ? undefined : result.answer,
        flags: result.flags,
        latencyMs,
      });
    }

    if (this.metricsSink) {
      await this.metricsSink.record({
        requestId,
        ts: new Date().toISOString(),
        latencyMs,
        refused: result.refused,
        refusalReason: result.refusalReason,
        cacheHit: false,
        circuitBreakerTripped: false,
        modelTier: this.extractModelTier(result.flags),
        estimatedCostUsd,
      });
    }

    return result;
  }

  private extractModelTier(flags: string[]): string | undefined {
    const flag = flags.find((f) => f.startsWith('model_tier:'));
    return flag?.slice('model_tier:'.length);
  }

  async retrieve(question: string, filter?: DocumentMetadata): Promise<QueryResult> {
    return this.retriever.retrieve(question, filter);
  }

  async answer(queryResult: QueryResult): Promise<AnswerResult> {
    if (this.costRouter) {
      const decision = this.costRouter.route(queryResult.query);
      const generator = new AnswerGenerator(this.contentStore, decision.tier.provider, this.answerConfig);
      const result = await generator.generate(queryResult.query, queryResult);
      return { ...result, flags: [...result.flags, `model_tier:${decision.tier.label}`] };
    }
    return this.answerGenerator.generate(queryResult.query, queryResult);
  }

  private textChunksToDocumentChunks(textChunks: TextChunk[], doc: RawDocument): DocumentChunk[] {
    return textChunks.map((chunk, index) => {
      const contentHash = computeContentHash(chunk.text);
      return {
        id: `${doc.id}-chunk-${index}`,
        documentId: doc.id,
        content: chunk.text,
        contentHash,
        metadata: {
          ...doc.metadata,
          chunkIndex: index,
          startIndex: chunk.startIndex,
          endIndex: chunk.endIndex,
          tokenCount: chunk.tokenCount,
        },
        createdAt: new Date(),
      };
    });
  }
}
