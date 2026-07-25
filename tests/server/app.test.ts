import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { Express } from 'express';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { createApp } from '../../server/app';
import { PipelineProvider } from '../../server/types';
import { RAGPipeline } from '../../src/pipeline/rag-pipeline';
import { MemoryVectorStore } from '../../src/stores/vector/memory';
import { FilesystemContentStore } from '../../src/stores/content/filesystem';
import { EmbeddingProvider, LLMProvider, LLMMessage } from '../../src/core/interfaces';
import { SimpleSplitter } from '../../src/splitting/simple-splitter';

class MockEmbeddingProvider implements EmbeddingProvider {
  dimensions(): number {
    return 3;
  }
  async embed(text: string): Promise<number[]> {
    const sum = text.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return [Math.sin(sum), Math.cos(sum), Math.sin(sum * 2)];
  }
  async embedMany(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map((t) => this.embed(t)));
  }
}

class MockLLMProvider implements LLMProvider {
  async complete(messages: LLMMessage[]): Promise<string> {
    const userMsg = messages.find((m) => m.role === 'user');
    return userMsg?.content.includes('Context:') ? 'Based on the context, Paris is the capital of France. [1]' : 'No context provided.';
  }
}

/** Fake Supabase auth client — no real network/Google involved, just enough shape for requireGoogleAuth to call .auth.getUser(token). */
function fakeSupabaseAuth() {
  const usersByToken: Record<string, { id: string; email: string }> = {
    'valid-allowed-token': { id: 'u1', email: 'virendra@weaveai.dev' },
    'valid-other-domain-token': { id: 'u2', email: 'someone@gmail.com' },
  };
  return {
    auth: {
      async getUser(token: string) {
        const user = usersByToken[token];
        if (!user) return { data: { user: null }, error: { message: 'invalid token' } };
        return { data: { user }, error: null };
      },
    },
  } as any;
}

describe('server app', () => {
  let tmpDir: string;
  let app: Express;
  const AUTH_HEADER = { Authorization: 'Bearer valid-allowed-token' };

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'server-app-'));
    const pipeline = new RAGPipeline({
      contentStore: new FilesystemContentStore(tmpDir),
      vectorStore: new MemoryVectorStore(),
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: new MockLLMProvider(),
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
    });
    await pipeline.ingestText('The capital of France is Paris. Paris is known for the Eiffel Tower.', 'geo-doc');

    const provider: PipelineProvider = {
      async getPipeline() {
        return pipeline;
      },
    };

    app = createApp({
      pipelineProvider: provider,
      googleAuth: { supabase: fakeSupabaseAuth(), allowedEmailDomains: ['weaveai.dev'] },
      serviceKeys: ['platform-service-key'],
      publicConfig: { supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'anon-key' },
    });
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('GET /health returns ok, unauthenticated', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /config returns the public Supabase config, unauthenticated', async () => {
    const res = await request(app).get('/config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'anon-key' });
  });

  it('GET / serves the static query UI, unauthenticated', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.type).toBe('text/html');
    expect(res.text).toContain('rag-foundation-stone');
  });

  it('answers a query authenticated by service key alone (server-to-server path)', async () => {
    const res = await request(app)
      .post('/v1/tenants/acme-corp/query')
      .set('x-service-key', 'platform-service-key')
      .send({ question: 'What is the capital of France?' });

    expect(res.status).toBe(200);
    expect(res.body.answer).toContain('Paris');
  });

  it('rejects a wrong service key with 401 even alongside a valid user token', async () => {
    const res = await request(app)
      .post('/v1/tenants/acme-corp/query')
      .set('x-service-key', 'wrong-key')
      .set('Authorization', 'Bearer valid-allowed-token')
      .send({ question: 'What is the capital of France?' });

    expect(res.status).toBe(401);
  });

  it('rejects a query with no bearer token with 401', async () => {
    const res = await request(app).post('/v1/tenants/acme-corp/query').send({ question: 'What is the capital of France?' });
    expect(res.status).toBe(401);
  });

  it('rejects a query with an invalid token with 401', async () => {
    const res = await request(app)
      .post('/v1/tenants/acme-corp/query')
      .set('Authorization', 'Bearer garbage-token')
      .send({ question: 'What is the capital of France?' });
    expect(res.status).toBe(401);
  });

  it('rejects a valid session whose email is on a disallowed domain with 403', async () => {
    const res = await request(app)
      .post('/v1/tenants/acme-corp/query')
      .set('Authorization', 'Bearer valid-other-domain-token')
      .send({ question: 'What is the capital of France?' });
    expect(res.status).toBe(403);
  });

  it('answers a query for a valid tenant when signed in with an allowed domain', async () => {
    const res = await request(app)
      .post('/v1/tenants/acme-corp/query')
      .set(AUTH_HEADER)
      .send({ question: 'What is the capital of France?' });

    expect(res.status).toBe(200);
    expect(res.body.answer).toContain('Paris');
    expect(res.body.refused).toBe(false);
  });

  it('rejects an invalid tenant id with 400', async () => {
    const res = await request(app)
      .post('/v1/tenants/Invalid_Tenant/query')
      .set(AUTH_HEADER)
      .send({ question: 'What is the capital of France?' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid tenant id/);
  });

  it('rejects a missing question with 400', async () => {
    const res = await request(app).post('/v1/tenants/acme-corp/query').set(AUTH_HEADER).send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/question/);
  });

  it('rejects ingest with no bearer token with 401', async () => {
    const res = await request(app)
      .post('/v1/admin/tenants/acme-corp/ingest')
      .send({ source: { type: 'text', documentId: 'd1', content: 'hello' } });

    expect(res.status).toBe(401);
  });

  it('ingests a text source when signed in with an allowed domain', async () => {
    const res = await request(app)
      .post('/v1/admin/tenants/acme-corp/ingest')
      .set(AUTH_HEADER)
      .send({ source: { type: 'text', documentId: 'extra-doc', content: 'Extra ingested content for this test.' } });

    expect(res.status).toBe(200);
    expect(res.body.chunksStored).toBeGreaterThan(0);
  });

  it('rejects an unsupported source type with 400', async () => {
    const res = await request(app)
      .post('/v1/admin/tenants/acme-corp/ingest')
      .set(AUTH_HEADER)
      .send({ source: { type: 'carrier-pigeon' } });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Unsupported source type/);
  });

  it('rejects a missing source with 400', async () => {
    const res = await request(app).post('/v1/admin/tenants/acme-corp/ingest').set(AUTH_HEADER).send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/source/);
  });
});
