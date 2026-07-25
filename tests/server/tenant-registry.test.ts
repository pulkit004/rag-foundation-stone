import { describe, it, expect } from 'vitest';
import { TenantRegistry } from '../../server/tenant-registry';
import { MemoryVectorStore } from '../../src/stores/vector/memory';
import { EmbeddingProvider, LLMProvider, LLMMessage, ContentStore } from '../../src/core/interfaces';
import { DocumentChunk } from '../../src/core/types';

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
  async complete(_messages: LLMMessage[]): Promise<string> {
    return 'ok';
  }
}

class MemoryContentStore implements ContentStore {
  private data = new Map<string, string>();
  async store(chunk: DocumentChunk): Promise<void> {
    this.data.set(chunk.contentHash, chunk.content);
  }
  async retrieve(contentHash: string): Promise<string> {
    const value = this.data.get(contentHash);
    if (value === undefined) throw new Error('not found');
    return value;
  }
  async retrieveMany(hashes: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const h of hashes) {
      const v = this.data.get(h);
      if (v !== undefined) result.set(h, v);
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

describe('TenantRegistry', () => {
  it('builds one pipeline per tenant and reuses it on subsequent calls', async () => {
    const vectorStoreCalls: string[] = [];
    const contentStoreCalls: string[] = [];

    const registry = new TenantRegistry({
      createVectorStore: (namespace) => {
        vectorStoreCalls.push(namespace);
        return new MemoryVectorStore();
      },
      createContentStore: (tenantId) => {
        contentStoreCalls.push(tenantId);
        return new MemoryContentStore();
      },
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: new MockLLMProvider(),
    });

    const first = await registry.getPipeline('acme-corp');
    const second = await registry.getPipeline('acme-corp');

    expect(second).toBe(first);
    expect(vectorStoreCalls).toEqual(['acme-corp']);
    expect(contentStoreCalls).toEqual(['acme-corp']);
  });

  it('builds separate pipelines for separate tenants', async () => {
    const registry = new TenantRegistry({
      createVectorStore: () => new MemoryVectorStore(),
      createContentStore: () => new MemoryContentStore(),
      embeddingProvider: new MockEmbeddingProvider(),
      llmProvider: new MockLLMProvider(),
    });

    const acme = await registry.getPipeline('acme-corp');
    const globex = await registry.getPipeline('globex-inc');

    expect(acme).not.toBe(globex);
  });
});
