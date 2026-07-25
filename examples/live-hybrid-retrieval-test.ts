/**
 * Live validation of Layer 2 (hybrid retrieval): ConfluenceLoader ->
 * RAGPipeline with a real MemoryBM25Store alongside real Bedrock embeddings,
 * fused via RRF, against the "WeaveAI RAG Test Knowledge Base" page. Same
 * question set as live-confluence-rag-test.ts, plus one question chosen to
 * hinge on an exact lexical match (a proper noun) that dense-only retrieval
 * tends to under-rank relative to generic surrounding text.
 *
 * Run with: npx tsx examples/live-hybrid-retrieval-test.ts
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  RAGPipeline,
  FilesystemContentStore,
  MemoryVectorStore,
  MemoryBM25Store,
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

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hybrid-rag-'));

  const pipeline = new RAGPipeline({
    contentStore: new FilesystemContentStore(tmpDir),
    vectorStore: new MemoryVectorStore(),
    keywordStore: new MemoryBM25Store(),
    embeddingProvider: new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 }),
    llmProvider: new BedrockLLMProvider({ modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0' }),
    textSplitter: new RecursiveTokenSplitter({
      maxTokens: 100,
      overlapTokens: 20,
      tokenizer: new CharacterTokenizer(),
    }),
    hybridRetrieval: { topK: 5, vectorCandidates: 20, keywordCandidates: 20, scoreThreshold: 0 },
  });

  console.log('Ingesting Confluence space (vector + BM25 index)...');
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
    "What is Project Longbow's pricing model?", // expect refusal-style answer, no citations
    'Who is Tomas Reyes?', // exact proper-noun match — good BM25 test case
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
  console.error('Live hybrid retrieval test failed:', error);
  process.exit(1);
});
