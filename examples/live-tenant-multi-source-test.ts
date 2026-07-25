/**
 * Live validation of the tenancy layer (src/tenancy/) against real services,
 * with TWO data sources sharing one tenant's namespace: ConfluenceLoader +
 * GoogleDocsLoader both ingested through the same createTenantPipeline
 * instance, into the same real Pinecone namespace and the same tenant
 * content-store path. This is the "one tenant, multiple sources" case —
 * distinct from tenant-to-tenant isolation (already covered by
 * tests/tenancy/tenant-pipeline.test.ts) — proving sources can be combined
 * on purpose within a tenant while still being fully isolated from other
 * tenants' namespaces.
 *
 * Requires CONFLUENCE_*, credentials.json + token.json (see
 * setup-google-oauth.ts), and PINECONE_API_KEY / PINECONE_INDEX in .env.
 *
 * Run with: npx tsx examples/live-tenant-multi-source-test.ts <googleDocId>
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import { Pinecone } from '@pinecone-database/pinecone';
import {
  createTenantPipeline,
  toTenantId,
  tenantNamespace,
  PineconeVectorStore,
  PineconeClient,
  PineconeVector,
  BedrockEmbeddingProvider,
  BedrockLLMProvider,
  ConfluenceLoader,
  GoogleDocsLoader,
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

function makePineconeClient(indexName: string, namespace: string): PineconeClient {
  const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY! });
  const index = pc.index(indexName).namespace(namespace);
  return {
    async upsert(vectors: PineconeVector[]) {
      await index.upsert({ records: vectors.map((v) => ({ id: v.id, values: v.values, metadata: v.metadata })) });
    },
    async query(params) {
      const result = await index.query({ vector: params.vector, topK: params.topK, filter: params.filter, includeMetadata: true });
      return { matches: result.matches.map((m) => ({ id: m.id, score: m.score ?? 0, metadata: (m.metadata ?? {}) as Record<string, unknown> })) };
    },
    async fetch(ids: string[]) {
      const result = await index.fetch({ ids });
      const vectors: Record<string, PineconeVector> = {};
      for (const [id, record] of Object.entries(result.records)) {
        vectors[id] = { id, values: record.values ?? [], metadata: (record.metadata ?? {}) as Record<string, unknown> };
      }
      return { vectors };
    },
    async deleteOne(id: string) { await index.deleteOne({ id }); },
    async deleteMany(ids: string[]) { await index.deleteMany({ ids }); },
  };
}

async function main() {
  await loadDotEnv();
  const googleDocId = process.argv[2];
  if (!googleDocId) throw new Error('Usage: tsx examples/live-tenant-multi-source-test.ts <googleDocId>');
  const indexName = process.env.PINECONE_INDEX;
  if (!indexName) throw new Error('PINECONE_INDEX not set in .env');
  const baseUrl = process.env.CONFLUENCE_BASE_URL;
  if (!baseUrl) throw new Error('CONFLUENCE_BASE_URL not set in .env');

  const tenantId = toTenantId('weaveai-notes-demo');
  console.log(`Tenant: ${tenantId}  ->  Pinecone namespace: ${tenantNamespace(tenantId)}\n`);

  const pipeline = createTenantPipeline({
    tenantId,
    contentBasePath: './data/content-by-tenant',
    createVectorStore: (namespace) =>
      new PineconeVectorStore({ indexName, namespace, dimensions: 1024 }, makePineconeClient(indexName, namespace)),
    embeddingProvider: new BedrockEmbeddingProvider({ region: 'us-east-1', dimensions: 1024 }),
    llmProvider: new BedrockLLMProvider({ modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0' }),
    textSplitter: new RecursiveTokenSplitter({ maxTokens: 100, overlapTokens: 20, tokenizer: new CharacterTokenizer() }),
    retrieval: { topK: 5, scoreThreshold: 0.3 },
  });

  console.log('Ingesting Confluence space into tenant-scoped Pinecone namespace...');
  const confluenceResult = await pipeline.ingest(
    new ConfluenceLoader({ baseUrl, spaceKey: '~7120205e384ebe52c241e8887d9d69e187268e' })
  );
  console.log(`  chunksStored=${confluenceResult.chunksStored} chunksSkipped=${confluenceResult.chunksSkipped}`);

  console.log('Ingesting Google Doc into the SAME tenant-scoped namespace...');
  const googleResult = await pipeline.ingest(new GoogleDocsLoader({ documentIds: [googleDocId] }));
  console.log(`  chunksStored=${googleResult.chunksStored} chunksSkipped=${googleResult.chunksSkipped}\n`);

  const questions = [
    // Confluence-sourced
    'Who is the engineering lead for Project Longbow?',
    'What is the support SLA first-response time for Severity 1 incidents in Project Longbow?',
    'How many dimensions does the default embedding model use?',
    "What is Project Longbow's pricing model?", // expect refusal-style answer, no citations
    // Google Docs-sourced
    'What are the three main indexing techniques for vector databases described in the notes?',
    'What is the main trade-off of HNSW indexing?',
    'What does IVF stand for and how does it reduce the search space?',
    'What pricing plans does Pinecone offer according to the notes?', // expect refusal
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
  console.error('Live tenant multi-source test failed:', error);
  process.exit(1);
});
