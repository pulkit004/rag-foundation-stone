/**
 * Live validation of Layer 4 (cost control): ConfluenceLoader -> RAGPipeline
 * with a real ModelRouter (routing between two real Bedrock calls by
 * complexity), a real MemorySemanticCache (real Bedrock embeddings), and a
 * SpendLedger circuit breaker, against the "WeaveAI RAG Test Knowledge
 * Base" page.
 *
 * The router uses the SAME underlying Bedrock model for both tiers here —
 * the point of this run is to prove the routing/caching/circuit-breaker
 * *mechanics* work end-to-end against real services, not to demonstrate a
 * cost difference between models (that's a caller configuration choice,
 * already covered by tests/cost/model-router.test.ts with distinct stub
 * providers).
 *
 * Run with: npx tsx examples/live-cost-control-test.ts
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
  ModelRouter,
  SpendLedger,
  MemorySemanticCache,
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

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cost-control-rag-'));
  const embeddingProvider = new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 });
  const llmProvider = new BedrockLLMProvider({ modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0' });

  const costRouter = new ModelRouter({
    tiers: [
      { label: 'simple', maxScore: 0.25, provider: llmProvider, costPerMillionTokens: 0.165 },
      { label: 'standard', maxScore: 0.65, provider: llmProvider, costPerMillionTokens: 5 },
      { label: 'complex', maxScore: Infinity, provider: llmProvider, costPerMillionTokens: 15 },
    ],
  });
  const spendLedger = new SpendLedger({ hourlyLimitUsd: 1 });
  const semanticCache = new MemorySemanticCache(embeddingProvider, { similarityThreshold: 0.95 });

  const pipeline = new RAGPipeline({
    contentStore: new FilesystemContentStore(tmpDir),
    vectorStore: new MemoryVectorStore(),
    embeddingProvider,
    llmProvider,
    textSplitter: new RecursiveTokenSplitter({ maxTokens: 100, overlapTokens: 20, tokenizer: new CharacterTokenizer() }),
    retrieval: { topK: 5, scoreThreshold: 0.3 },
    costRouter,
    spendLedger,
    semanticCache,
  });

  console.log('Ingesting Confluence space...');
  const result = await pipeline.ingest(
    new ConfluenceLoader({ baseUrl, spaceKey: '~7120205e384ebe52c241e8887d9d69e187268e' })
  );
  console.log(`Ingested: chunksStored=${result.chunksStored} chunksSkipped=${result.chunksSkipped}\n`);

  console.log('=== Round 1: complexity-based routing ===');
  const questions = [
    'Who is the QA lead?', // short, simple -> expect "simple" tier
    'Can you explain and compare the engineering lead, the QA lead, and the support SLA for Project Longbow, and analyze how they relate?', // long, entity-heavy, reasoning-heavy -> expect "complex" tier
  ];
  for (const question of questions) {
    const answer = await pipeline.query(question);
    const tier = answer.flags.find((f) => f.startsWith('model_tier:'));
    console.log(`Q: "${question}"`);
    console.log(`   tier=${tier}  refused=${answer.refused}  spendSoFar=$${spendLedger.currentSpend().toFixed(6)}`);
  }

  console.log('\n=== Round 2: semantic cache (repeat + paraphrase) ===');
  const original = 'Who is the engineering lead for Project Longbow?';
  const paraphrase = 'Who leads engineering on Project Longbow?';

  const first = await pipeline.query(original);
  console.log(`First call  -> refused=${first.refused} flags=${JSON.stringify(first.flags)}`);

  const repeat = await pipeline.query(original);
  console.log(`Exact repeat -> flags=${JSON.stringify(repeat.flags)} (expect cache_hit)`);

  const near = await pipeline.query(paraphrase);
  console.log(`Paraphrase  -> flags=${JSON.stringify(near.flags)} (cache_hit only if embedding similarity >= 0.95)`);

  console.log('\n=== Round 3: circuit breaker ===');
  console.log(`Spend before trip: $${spendLedger.currentSpend().toFixed(6)}`);
  spendLedger.recordSpend(999); // force past the $1 hourly limit
  const blocked = await pipeline.query('Any question at all — should be blocked pre-LLM-call.');
  console.log(`refused=${blocked.refused} flags=${JSON.stringify(blocked.flags)} reason="${blocked.refusalReason}"`);
}

main().catch((error) => {
  console.error('Live cost control test failed:', error);
  process.exit(1);
});
