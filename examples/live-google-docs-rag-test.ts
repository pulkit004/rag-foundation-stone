/**
 * Live end-to-end: GoogleDocsLoader -> RAGPipeline (real Bedrock) against
 * a real Google Doc ("Vector Databases & Indexing Techniques – Summary
 * Notes"). Requires credentials.json + token.json (see
 * setup-google-oauth.ts).
 *
 * Run with: npx tsx examples/live-google-docs-rag-test.ts <documentId>
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  RAGPipeline,
  FilesystemContentStore,
  MemoryVectorStore,
  BedrockEmbeddingProvider,
  BedrockLLMProvider,
  GoogleDocsLoader,
  RecursiveTokenSplitter,
  CharacterTokenizer,
} from '../src';

async function main() {
  const documentId = process.argv[2];
  if (!documentId) throw new Error('Usage: tsx examples/live-google-docs-rag-test.ts <documentId>');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'google-docs-rag-'));

  const pipeline = new RAGPipeline({
    contentStore: new FilesystemContentStore(tmpDir),
    vectorStore: new MemoryVectorStore(),
    embeddingProvider: new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 }),
    llmProvider: new BedrockLLMProvider({ modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0' }),
    textSplitter: new RecursiveTokenSplitter({
      maxTokens: 100,
      overlapTokens: 20,
      tokenizer: new CharacterTokenizer(),
    }),
    retrieval: { topK: 5, scoreThreshold: 0.3 },
  });

  console.log('Ingesting Google Doc via GoogleDocsLoader...');
  const loader = new GoogleDocsLoader({ documentIds: [documentId] });
  const result = await pipeline.ingest(loader);
  console.log(`Ingested: chunksStored=${result.chunksStored} chunksSkipped=${result.chunksSkipped}\n`);

  const questions = [
    'What are the three main indexing techniques for vector databases described in these notes?',
    'What is the main trade-off of HNSW indexing?',
    'What does IVF stand for and how does it reduce the search space?',
    'What pricing plans does Pinecone offer according to these notes?', // expect refusal — notes never mention pricing
  ];

  for (const question of questions) {
    console.log(`=== Query: "${question}" ===`);
    const answer = await pipeline.query(question);
    if (answer.refused) {
      console.log('refused:', true, '| reason:', answer.refusalReason);
    } else {
      console.log('answer:', answer.answer);
      console.log('flags:', answer.flags);
      console.log('sources:', answer.sources.map((s) => s.metadata.source));
    }
    console.log();
  }
}

main().catch((error) => {
  console.error('Live Google Docs RAG test failed:', error);
  process.exit(1);
});
