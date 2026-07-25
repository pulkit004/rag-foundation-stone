/**
 * Real entrypoint: wires the API server to actual Bedrock + Pinecone +
 * Supabase. Run with: npx tsx server/index.ts
 *
 * Requires in .env (or the real environment): AWS credentials for Bedrock,
 * PINECONE_API_KEY / PINECONE_INDEX, SUPABASE_URL / SUPABASE_SERVICE_KEY,
 * SUPABASE_ANON_KEY (browser-safe, powers the Google sign-in flow),
 * ALLOWED_EMAIL_DOMAINS (comma-separated, default "weaveai.dev") — every
 * /v1/* route requires a signed-in Google account on one of these domains.
 * Google itself is configured entirely in the Supabase dashboard (Auth ->
 * Providers -> Google) — this server never talks to Google directly.
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import { Pinecone } from '@pinecone-database/pinecone';
import { createClient } from '@supabase/supabase-js';
import {
  BedrockEmbeddingProvider,
  BedrockLLMProvider,
  PineconeVectorStore,
  PineconeClient,
  PineconeVector,
  SupabaseContentStore,
  RecursiveTokenSplitter,
  CharacterTokenizer,
} from '../src';
import { TenantId } from '../src/core/types';
import { createApp } from './app';
import { TenantRegistry } from './tenant-registry';

async function loadDotEnv(): Promise<void> {
  try {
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
  } catch {
    // no .env file — fine when real env vars are set some other way (container/host env)
  }
}

/** Adapts the real Pinecone SDK's namespaced Index to this library's minimal PineconeClient interface. */
function makePineconeClient(indexName: string, namespace: string): PineconeClient {
  const pc = new Pinecone({ apiKey: requireEnv('PINECONE_API_KEY') });
  const index = pc.index(indexName).namespace(namespace);

  return {
    async upsert(vectors: PineconeVector[]): Promise<void> {
      // Real Pinecone SDK types metadata values narrowly (string | number | boolean | string[] | number[]),
      // stricter than this library's generic PineconeVector.metadata (Record<string, unknown>) — the values
      // that actually flow through here always come from DocumentMetadata, which already satisfies that.
      await index.upsert({
        records: vectors.map((v) => ({ id: v.id, values: v.values, metadata: v.metadata as Record<string, string | number | boolean | string[]> })),
      });
    },
    async query(params) {
      const result = await index.query({ vector: params.vector, topK: params.topK, filter: params.filter, includeMetadata: true });
      return {
        matches: result.matches.map((m) => ({ id: m.id, score: m.score ?? 0, metadata: (m.metadata ?? {}) as Record<string, unknown> })),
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

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function main(): Promise<void> {
  await loadDotEnv();

  const port = Number(process.env.PORT ?? 3000);
  const indexName = requireEnv('PINECONE_INDEX');
  const dimensions = 1024;
  const allowedEmailDomains = (process.env.ALLOWED_EMAIL_DOMAINS ?? 'weaveai.dev').split(',').map((d) => d.trim());
  // Comma-separated machine credentials for trusted backends (e.g. app.weaveai.dev). Optional — unset means Google sign-in only.
  const serviceKeys = (process.env.SERVICE_API_KEYS ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length > 0);

  const embeddingProvider = new BedrockEmbeddingProvider({ region: process.env.AWS_REGION ?? 'us-east-1', dimensions });
  const llmProvider = new BedrockLLMProvider({ modelId: process.env.BEDROCK_MODEL_ID ?? 'us.anthropic.claude-haiku-4-5-20251001-v1:0' });

  const supabase = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_KEY'));

  const tenantRegistry = new TenantRegistry({
    createVectorStore: (namespace) =>
      new PineconeVectorStore({ indexName, namespace, dimensions }, makePineconeClient(indexName, namespace)),
    createContentStore: (tenantId: TenantId) =>
      // The real supabase-js client satisfies this library's minimal SupabaseClient shape structurally (chainable .eq()/.in()/.single(), thenable builders) without an adapter.
      new SupabaseContentStore(supabase as any, { tenantId }),
    embeddingProvider,
    llmProvider,
    textSplitter: new RecursiveTokenSplitter({ maxTokens: 100, overlapTokens: 20, tokenizer: new CharacterTokenizer() }),
    retrieval: { topK: 5, scoreThreshold: 0.3 },
    // costRouter / spendLedger / semanticCache / metricsSink intentionally omitted here —
    // add them when actually needed (see project memory: CloudWatch + Redis-backed
    // cache/ledger were deliberately deferred, not forgotten).
  });

  const app = createApp({
    pipelineProvider: tenantRegistry,
    googleAuth: { supabase, allowedEmailDomains },
    serviceKeys,
    publicConfig: { supabaseUrl: requireEnv('SUPABASE_URL'), supabaseAnonKey: requireEnv('SUPABASE_ANON_KEY') },
  });

  app.listen(port, () => {
    console.log(`rag-foundation-stone API listening on :${port}`);
  });
}

main().catch((error) => {
  console.error('Server failed to start:', error);
  process.exit(1);
});
