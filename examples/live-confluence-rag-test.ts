/**
 * Live end-to-end: ConfluenceLoader -> RAGPipeline (real Bedrock) against
 * the real "WeaveAI RAG Test Knowledge Base" Confluence page created for
 * this test. Requires CONFLUENCE_* in .env.
 *
 * Run with: npx tsx examples/live-confluence-rag-test.ts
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
  ConfluenceLoader,
  RecursiveTokenSplitter,
  CharacterTokenizer,
} from '../src';

async function loadDotEnv() {
  const raw = await fs.readFile(path.join(__dirname, '../.env'), 'utf-8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

async function main() {
  await loadDotEnv();
  const baseUrl = process.env.CONFLUENCE_BASE_URL;
  if (!baseUrl) throw new Error('CONFLUENCE_BASE_URL not set in .env');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'confluence-rag-'));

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

  console.log('Ingesting Confluence space via ConfluenceLoader...');
  const loader = new ConfluenceLoader({
    baseUrl,
    spaceKey: '~7120205e384ebe52c241e8887d9d69e187268e',
  });
  const result = await pipeline.ingest(loader);
  console.log(`Ingested: chunksStored=${result.chunksStored} chunksSkipped=${result.chunksSkipped}\n`);

  const questions = [
    'Who is the engineering lead for Project Longbow?',
    'What is the support SLA first-response time for Severity 1 incidents in Project Longbow?',
    'How many dimensions does the default embedding model use?',
    "What is Project Longbow's pricing model?", // expect refusal — page deliberately omits this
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
  console.error('Live Confluence RAG test failed:', error);
  process.exit(1);
});
