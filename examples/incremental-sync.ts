import {
  IncrementalSync,
  IngestionPipeline,
  MarkdownLoader,
  RecursiveTokenSplitter,
  CharacterTokenizer,
  FilesystemContentStore,
  MemoryVectorStore,
  EmbeddingProvider,
  LLMMessage,
} from '../src';

// Mock embedding provider for demonstration
class MockEmbeddingProvider implements EmbeddingProvider {
  dimensions(): number { return 3; }
  async embed(text: string): Promise<number[]> {
    const sum = text.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return [Math.sin(sum), Math.cos(sum), Math.sin(sum * 2)];
  }
  async embedMany(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map((t) => this.embed(t)));
  }
}

async function main() {
  const contentStore = new FilesystemContentStore('./data/content');
  const vectorStore = new MemoryVectorStore();
  const embeddingProvider = new MockEmbeddingProvider();

  const ingestion = new IngestionPipeline(contentStore, vectorStore, embeddingProvider);

  const sync = new IncrementalSync({
    contentStore,
    vectorStore,
    textSplitter: new RecursiveTokenSplitter({
      maxTokens: 500,
      overlapTokens: 50,
      tokenizer: new CharacterTokenizer(),
    }),
    onChunkReady: async (chunks) => {
      await ingestion.ingestBatch(chunks);
      console.log(`  Ingested ${chunks.length} new chunks`);
    },
  });

  // First sync — everything is new
  console.log('First sync:');
  const loader1 = new MarkdownLoader({ directory: './docs' });
  const result1 = await sync.sync(loader1);
  console.log(`  Added: ${result1.added}, Skipped: ${result1.skipped}`);

  // Second sync — unchanged docs are skipped
  console.log('\nSecond sync (no changes):');
  const loader2 = new MarkdownLoader({ directory: './docs' });
  const result2 = await sync.sync(loader2);
  console.log(`  Added: ${result2.added}, Skipped: ${result2.skipped}`);
}

main().catch(console.error);
