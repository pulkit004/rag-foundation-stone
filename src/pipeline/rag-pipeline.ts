import { ContentStore, VectorStore, EmbeddingProvider, LLMProvider } from '../core/interfaces';
import { DocumentChunk, DocumentMetadata, QueryResult, AnswerResult } from '../core/types';
import { IngestionPipeline, IngestionResult } from '../ingestion/pipeline';
import { Retriever, RetrievalConfig } from '../retrieval/retriever';
import { AnswerGenerator, AnswerConfig } from '../answer/generator';
import { TextSplitter, TextChunk } from '../splitting/text-splitter';
import { SimpleSplitter } from '../splitting/simple-splitter';
import { DocumentLoader, RawDocument } from '../loaders/document-loader';
import { ArrayLoader } from '../loaders/array-loader';
import { computeContentHash } from '../utils/hash';

export interface RAGPipelineConfig {
  contentStore: ContentStore;
  vectorStore: VectorStore;
  embeddingProvider: EmbeddingProvider;
  llmProvider: LLMProvider;
  textSplitter?: TextSplitter;
  retrieval?: RetrievalConfig;
  answer?: AnswerConfig;
  batchSize?: number;
}

export class RAGPipeline {
  private readonly ingestion: IngestionPipeline;
  private readonly retriever: Retriever;
  private readonly answerGenerator: AnswerGenerator;
  private readonly textSplitter: TextSplitter;
  private readonly batchSize: number;

  constructor(config: RAGPipelineConfig) {
    this.ingestion = new IngestionPipeline(
      config.contentStore,
      config.vectorStore,
      config.embeddingProvider
    );
    this.retriever = new Retriever(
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
    const queryResult = await this.retriever.retrieve(question, filter);
    return this.answerGenerator.generate(question, queryResult);
  }

  async retrieve(question: string, filter?: DocumentMetadata): Promise<QueryResult> {
    return this.retriever.retrieve(question, filter);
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
