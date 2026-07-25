/**
 * Captures fresh live data (real Confluence + real Bedrock) for the
 * hybrid-retrieval (Layer 2) and cost-control (Layer 4) scenarios, in the
 * exact JSON shape the Citation Ledger artifact expects, and writes it to
 * a file for manual splicing into the artifact's data array.
 *
 * Run with: npx tsx examples/capture-artifact-data.ts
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
  LexicalOverlapReranker,
  ModelRouter,
  SpendLedger,
  MemorySemanticCache,
} from '../src';
import { AnswerResult } from '../src/core/types';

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

interface CapturedSource {
  citedAs: number;
  source: string;
  url?: string;
  score: number;
  snippet: string;
}

interface CapturedQuery {
  question: string;
  refused: boolean;
  refusalReason?: string;
  answer?: string;
  flags: string[];
  sources: CapturedSource[];
}

async function captureQuery(
  pipeline: RAGPipeline,
  contentStore: FilesystemContentStore,
  question: string
): Promise<CapturedQuery> {
  const result: AnswerResult = await pipeline.query(question);

  if (result.refused) {
    return { question, refused: true, refusalReason: result.refusalReason, flags: result.flags, sources: [] };
  }

  const citedNumbers = [...new Set([...result.answer.matchAll(/\[(\d+)\]/g)].map((m) => parseInt(m[1], 10)))].sort(
    (a, b) => a - b
  );

  const sources: CapturedSource[] = [];
  for (let i = 0; i < result.sources.length; i++) {
    const chunk = result.sources[i];
    const snippet = await contentStore.retrieve(chunk.contentHash);
    sources.push({
      citedAs: citedNumbers[i] ?? i + 1,
      source: (chunk.metadata.source as string) ?? chunk.documentId,
      url: chunk.metadata.url as string | undefined,
      score: chunk.score,
      snippet,
    });
  }

  return { question, refused: false, answer: result.answer, flags: result.flags, sources };
}

async function main() {
  await loadDotEnv();
  const baseUrl = process.env.CONFLUENCE_BASE_URL;
  if (!baseUrl) throw new Error('CONFLUENCE_BASE_URL not set in .env');

  const embeddingProvider = new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 });
  const llmProvider = new BedrockLLMProvider({ modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0' });
  const splitter = new RecursiveTokenSplitter({ maxTokens: 100, overlapTokens: 20, tokenizer: new CharacterTokenizer() });

  // ---- Hybrid retrieval (Layer 2) ----
  const hybridTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-hybrid-'));
  const hybridContentStore = new FilesystemContentStore(hybridTmp);
  const hybridPipeline = new RAGPipeline({
    contentStore: hybridContentStore,
    vectorStore: new MemoryVectorStore(),
    keywordStore: new MemoryBM25Store(),
    embeddingProvider,
    llmProvider,
    textSplitter: splitter,
    hybridRetrieval: { topK: 5, vectorCandidates: 20, keywordCandidates: 20, scoreThreshold: 0.3 },
    reranker: new LexicalOverlapReranker(),
  });
  const hybridIngest = await hybridPipeline.ingest(
    new ConfluenceLoader({ baseUrl, spaceKey: '~7120205e384ebe52c241e8887d9d69e187268e' })
  );

  const hybridQuestions = [
    'Who is the engineering lead for Project Longbow?',
    "What is Project Longbow's pricing model?",
    'Who is Tomas Reyes?',
  ];
  const hybridQueries: CapturedQuery[] = [];
  for (const q of hybridQuestions) hybridQueries.push(await captureQuery(hybridPipeline, hybridContentStore, q));

  // ---- Cost control (Layer 4) ----
  const costTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-cost-'));
  const costContentStore = new FilesystemContentStore(costTmp);
  const costRouter = new ModelRouter({
    tiers: [
      { label: 'simple', maxScore: 0.25, provider: llmProvider, costPerMillionTokens: 0.165 },
      { label: 'standard', maxScore: 0.65, provider: llmProvider, costPerMillionTokens: 5 },
      { label: 'complex', maxScore: Infinity, provider: llmProvider, costPerMillionTokens: 15 },
    ],
  });
  const spendLedger = new SpendLedger({ hourlyLimitUsd: 1 });
  const semanticCache = new MemorySemanticCache(embeddingProvider, { similarityThreshold: 0.95 });
  const costPipeline = new RAGPipeline({
    contentStore: costContentStore,
    vectorStore: new MemoryVectorStore(),
    embeddingProvider,
    llmProvider,
    textSplitter: splitter,
    retrieval: { topK: 5, scoreThreshold: 0.3 },
    costRouter,
    spendLedger,
    semanticCache,
  });
  const costIngest = await costPipeline.ingest(
    new ConfluenceLoader({ baseUrl, spaceKey: '~7120205e384ebe52c241e8887d9d69e187268e' })
  );

  const costQueries: CapturedQuery[] = [];
  costQueries.push(await captureQuery(costPipeline, costContentStore, 'Who is the QA lead?'));
  costQueries.push(
    await captureQuery(
      costPipeline,
      costContentStore,
      'Can you explain and compare the engineering lead, the QA lead, and the support SLA for Project Longbow, and analyze how they relate?'
    )
  );
  costQueries.push(await captureQuery(costPipeline, costContentStore, 'Who is the engineering lead for Project Longbow?'));
  costQueries.push(await captureQuery(costPipeline, costContentStore, 'Who is the engineering lead for Project Longbow?')); // exact repeat -> cache_hit
  costQueries.push(await captureQuery(costPipeline, costContentStore, 'Who leads engineering on Project Longbow?')); // paraphrase -> cache_hit

  spendLedger.recordSpend(999); // force past hourly limit
  costQueries.push(await captureQuery(costPipeline, costContentStore, 'Any question at all — should be blocked pre-LLM-call.'));

  const output = [
    {
      id: 'hybrid-retrieval',
      label: 'Hybrid Retrieval',
      backend: 'MemoryVectorStore + MemoryBM25Store (RRF fusion)',
      loaderKind: 'ConfluenceLoader',
      docTitle: 'WeaveAI RAG Test Knowledge Base (Layer 2: BM25 + vector + RRF + reranker)',
      chunksStored: hybridIngest.chunksStored,
      chunksSkipped: hybridIngest.chunksSkipped,
      queries: hybridQueries,
    },
    {
      id: 'cost-control',
      label: 'Cost Control',
      backend: 'MemoryVectorStore + ModelRouter + SpendLedger + MemorySemanticCache',
      loaderKind: 'ConfluenceLoader',
      docTitle: 'WeaveAI RAG Test Knowledge Base (Layer 4: routing + caching + circuit breaker)',
      chunksStored: costIngest.chunksStored,
      chunksSkipped: costIngest.chunksSkipped,
      queries: costQueries,
    },
  ];

  const outPath = path.join(os.tmpdir(), 'artifact-capture.json');
  await fs.writeFile(outPath, JSON.stringify(output, null, 2), 'utf-8');
  console.log('Wrote', outPath);

  await fs.rm(hybridTmp, { recursive: true, force: true });
  await fs.rm(costTmp, { recursive: true, force: true });
}

main().catch((error) => {
  console.error('Capture failed:', error);
  process.exit(1);
});
