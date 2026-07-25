/**
 * Live end-to-end: ConfluenceLoader -> RAGPipeline -> real Pinecone (via
 * @pinecone-database/pinecone) + real Bedrock, against the "WeaveAI RAG
 * Test Knowledge Base" Confluence page. Same questions as
 * live-confluence-rag-test.ts, but backed by an actual Pinecone index
 * instead of MemoryVectorStore, to verify the PineconeVectorStore adapter
 * wiring end-to-end.
 *
 * Requires CONFLUENCE_* and PINECONE_API_KEY / PINECONE_INDEX (/
 * PINECONE_NAMESPACE) in .env. The index must be dense, 1024 dimensions,
 * cosine metric, with no integrated embedding model (this script sends
 * raw vector values computed by BedrockEmbeddingProvider).
 *
 * Run with: npx tsx examples/live-pinecone-rag-test.ts
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import { Pinecone } from '@pinecone-database/pinecone';
import {
  RAGPipeline,
  FilesystemContentStore,
  PineconeVectorStore,
  PineconeClient,
  PineconeVector,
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

/** Adapts the real Pinecone SDK's Index to this library's minimal PineconeClient interface. */
function makePineconeClient(indexName: string, namespace: string): PineconeClient {
  const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY! });
  const index = pc.index(indexName).namespace(namespace);

  return {
    async upsert(vectors: PineconeVector[]): Promise<void> {
      await index.upsert({
        records: vectors.map((v) => ({ id: v.id, values: v.values, metadata: v.metadata })),
      });
    },
    async query(params) {
      const result = await index.query({
        vector: params.vector,
        topK: params.topK,
        filter: params.filter,
        includeMetadata: true,
      });
      return {
        matches: result.matches.map((m) => ({
          id: m.id,
          score: m.score ?? 0,
          metadata: (m.metadata ?? {}) as Record<string, unknown>,
        })),
      };
    },
    async fetch(ids: string[]) {
      const result = await index.fetch({ ids });
      const vectors: Record<string, PineconeVector> = {};
      for (const [id, record] of Object.entries(result.records)) {
        vectors[id] = { id, values: record.values ?? [], metadata: (record.metadata ?? {}) as Record<string, unknown> };
      }
      return { vectors };
    },
    async deleteOne(id: string): Promise<void> {
      await index.deleteOne({ id });
    },
    async deleteMany(ids: string[]): Promise<void> {
      await index.deleteMany({ ids });
    },
  };
}

async function main() {
  await loadDotEnv();

  const baseUrl = process.env.CONFLUENCE_BASE_URL;
  if (!baseUrl) throw new Error('CONFLUENCE_BASE_URL not set in .env');
  const indexName = process.env.PINECONE_INDEX;
  if (!indexName) throw new Error('PINECONE_INDEX not set in .env');
  const namespace = process.env.PINECONE_NAMESPACE ?? 'default';

  const pipeline = new RAGPipeline({
    contentStore: new FilesystemContentStore('./data/content'),
    vectorStore: new PineconeVectorStore({ indexName, namespace, dimensions: 1024 }, makePineconeClient(indexName, namespace)),
    embeddingProvider: new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 }),
    llmProvider: new BedrockLLMProvider({ modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0' }),
    textSplitter: new RecursiveTokenSplitter({
      maxTokens: 100,
      overlapTokens: 20,
      tokenizer: new CharacterTokenizer(),
    }),
    retrieval: { topK: 5, scoreThreshold: 0.3 },
  });

  console.log('Ingesting Confluence space via ConfluenceLoader into Pinecone...');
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
  console.error('Live Pinecone RAG test failed:', error);
  process.exit(1);
});
