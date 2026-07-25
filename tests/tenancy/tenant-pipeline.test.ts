import { describe, it, expect } from 'vitest';
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import { createTenantPipeline } from '../../src/tenancy/tenant-pipeline';
import { toTenantId } from '../../src/tenancy/tenant-id';
import { MemoryVectorStore } from '../../src/stores/vector/memory';
import { EmbeddingProvider, LLMProvider, LLMMessage, ContentStore } from '../../src/core/interfaces';
import { SimpleSplitter } from '../../src/splitting/simple-splitter';
import { DocumentChunk } from '../../src/core/types';

class MemoryContentStore implements ContentStore {
  private data = new Map<string, string>();
  async store(chunk: DocumentChunk): Promise<void> {
    this.data.set(chunk.contentHash, chunk.content);
  }
  async retrieve(contentHash: string): Promise<string> {
    const value = this.data.get(contentHash);
    if (value === undefined) throw new Error(`Content not found: ${contentHash}`);
    return value;
  }
  async retrieveMany(contentHashes: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const hash of contentHashes) {
      const value = this.data.get(hash);
      if (value !== undefined) result.set(hash, value);
    }
    return result;
  }
  async exists(contentHash: string): Promise<boolean> {
    return this.data.has(contentHash);
  }
  async delete(contentHash: string): Promise<void> {
    this.data.delete(contentHash);
  }
}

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
    return userMsg?.content.includes('Context:') ? 'Found it. [1]' : 'No context provided.';
  }
}

describe('createTenantPipeline', () => {
  async function buildFor(tenantId: string, vectorStores: Map<string, MemoryVectorStore>, contentBasePath: string) {
    return createTenantPipeline({
      tenantId: toTenantId(tenantId),
      contentBasePath,
      createVectorStore: (namespace) => {
        if (!vectorStores.has(namespace)) vectorStores.set(namespace, new MemoryVectorStore());
        return vectorStores.get(namespace)!;
      },
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: new MockLLMProvider(),
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
    });
  }

  it('routes each tenant to its own namespace, invisible to other tenants', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tenant-pipeline-'));
    const vectorStores = new Map<string, MemoryVectorStore>();

    const acme = await buildFor('acme-corp', vectorStores, tmpDir);
    const globex = await buildFor('globex-inc', vectorStores, tmpDir);

    await acme.ingestText('Acme Corp headquarters are in Springfield.', 'acme-doc');
    await globex.ingestText('Globex Inc headquarters are in Cypress Creek.', 'globex-doc');

    expect(vectorStores.size).toBe(2);
    expect(vectorStores.has('acme-corp')).toBe(true);
    expect(vectorStores.has('globex-inc')).toBe(true);

    const acmeChunks = await acme.retrieve('Where are the headquarters?');
    expect(acmeChunks.chunks.some((c) => c.documentId === 'globex-doc')).toBe(false);

    const globexChunks = await globex.retrieve('Where are the headquarters?');
    expect(globexChunks.chunks.some((c) => c.documentId === 'acme-doc')).toBe(false);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('scopes each tenant to its own content-store path on disk', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tenant-pipeline-content-'));
    const vectorStores = new Map<string, MemoryVectorStore>();

    const acme = await buildFor('acme-corp', vectorStores, tmpDir);
    await acme.ingestText('Acme content.', 'acme-doc');

    const entries = await fs.readdir(tmpDir);
    expect(entries).toEqual(['acme-corp']);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('rejects an invalid tenant id before any store is touched', () => {
    expect(() => toTenantId('../../etc')).toThrow(/Invalid tenant id/);
  });

  it('uses createContentStore when given, instead of the filesystem fallback, and never touches disk', async () => {
    const contentStores = new Map<string, MemoryContentStore>();
    const vectorStores = new Map<string, MemoryVectorStore>();

    const pipeline = createTenantPipeline({
      tenantId: toTenantId('acme-corp'),
      createVectorStore: (namespace) => {
        if (!vectorStores.has(namespace)) vectorStores.set(namespace, new MemoryVectorStore());
        return vectorStores.get(namespace)!;
      },
      createContentStore: (tenantId) => {
        if (!contentStores.has(tenantId)) contentStores.set(tenantId, new MemoryContentStore());
        return contentStores.get(tenantId)!;
      },
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: new MockLLMProvider(),
      textSplitter: new SimpleSplitter({ maxTokens: 200 }),
      retrieval: { topK: 3, scoreThreshold: -1 },
    });

    await pipeline.ingestText('Acme content via Supabase-style store.', 'acme-doc');

    expect(contentStores.has('acme-corp')).toBe(true);
    const answer = await pipeline.query('What is this about?');
    expect(answer.refused).toBe(false);
  });

  it('throws a clear error when neither createContentStore nor contentBasePath is given', () => {
    expect(() =>
      createTenantPipeline({
        tenantId: toTenantId('acme-corp'),
        createVectorStore: () => new MemoryVectorStore(),
        embeddingProvider: new MockEmbeddingProvider(),
        llmProvider: new MockLLMProvider(),
      })
    ).toThrow(/requires either createContentStore or contentBasePath/);
  });
});
