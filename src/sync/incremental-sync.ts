import { ContentStore, VectorStore } from '../core/interfaces';
import { DocumentChunk, ContentHash } from '../core/types';
import { computeContentHash } from '../utils/hash';
import { TextSplitter, TextChunk } from '../splitting/text-splitter';
import { DocumentLoader, RawDocument } from '../loaders/document-loader';

export interface SyncResult {
  added: number;
  updated: number;
  skipped: number;
  deleted: number;
  errors: number;
  /** Content hashes that were deduplicated within the same sync run */
  deduplicatedInRun: number;
}

export interface IncrementalSyncConfig {
  contentStore: ContentStore;
  vectorStore: VectorStore;
  textSplitter: TextSplitter;
  onChunkReady: (chunks: DocumentChunk[]) => Promise<void>;
}

export class IncrementalSync {
  private readonly contentStore: ContentStore;
  private readonly vectorStore: VectorStore;
  private readonly textSplitter: TextSplitter;
  private readonly onChunkReady: (chunks: DocumentChunk[]) => Promise<void>;

  constructor(config: IncrementalSyncConfig) {
    this.contentStore = config.contentStore;
    this.vectorStore = config.vectorStore;
    this.textSplitter = config.textSplitter;
    this.onChunkReady = config.onChunkReady;
  }

  async sync(loader: DocumentLoader): Promise<SyncResult> {
    const result: SyncResult = {
      added: 0, updated: 0, skipped: 0, deleted: 0, errors: 0, deduplicatedInRun: 0
    };

    // Track hashes seen in this run to deduplicate across documents
    const seenInRun = new Set<ContentHash>();

    for await (const doc of loader.load()) {
      try {
        const textChunks = this.textSplitter.split(doc.content, doc.metadata);
        const docChunks = this.toDocumentChunks(textChunks, doc);
        const newChunks: DocumentChunk[] = [];

        for (const chunk of docChunks) {
          // Deduplicate within the same sync run first
          if (seenInRun.has(chunk.contentHash)) {
            result.deduplicatedInRun++;
            continue;
          }
          seenInRun.add(chunk.contentHash);

          // Then check vector store for existing content
          const exists = await this.vectorStore.exists(chunk.contentHash);
          if (exists) {
            result.skipped++;
          } else {
            newChunks.push(chunk);
            result.added++;
          }
        }

        if (newChunks.length > 0) {
          await this.onChunkReady(newChunks);
        }
      } catch (error) {
        console.error(`Failed to sync document ${doc.id}:`, error);
        result.errors++;
      }
    }

    return result;
  }

  private toDocumentChunks(textChunks: TextChunk[], doc: RawDocument): DocumentChunk[] {
    return textChunks.map((chunk, index) => ({
      id: `${doc.id}-chunk-${index}`,
      documentId: doc.id,
      content: chunk.text,
      contentHash: computeContentHash(chunk.text),
      metadata: {
        ...doc.metadata,
        chunkIndex: index,
      },
      createdAt: new Date(),
    }));
  }
}
