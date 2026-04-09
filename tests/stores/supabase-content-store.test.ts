import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SupabaseContentStore } from '../../src/stores/content/supabase';
import { DocumentChunk } from '../../src/core/types';

function createMockClient() {
  const store = new Map<string, Record<string, unknown>>();

  return {
    from: vi.fn((table: string) => ({
      insert: vi.fn(async (data: Record<string, unknown>) => {
        if (store.has(data.content_hash as string)) {
          return { error: { code: '23505', message: 'Duplicate' } };
        }
        store.set(data.content_hash as string, data);
        return { error: null };
      }),
      select: vi.fn((columns: string) => ({
        eq: vi.fn((col: string, value: unknown) => ({
          single: vi.fn(async () => {
            const row = store.get(value as string);
            return { data: row ?? null, error: null };
          }),
        })),
        in: vi.fn(async (col: string, values: unknown[]) => {
          const rows = (values as string[])
            .filter((v) => store.has(v))
            .map((v) => store.get(v)!);
          return { data: rows, error: null };
        }),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(async (col: string, value: unknown) => {
          store.delete(value as string);
          return { error: null };
        }),
      })),
    })),
    _store: store,
  };
}

describe('SupabaseContentStore', () => {
  let client: ReturnType<typeof createMockClient>;
  let contentStore: SupabaseContentStore;

  beforeEach(() => {
    client = createMockClient();
    contentStore = new SupabaseContentStore(client);
  });

  it('stores and retrieves content', async () => {
    const chunk: DocumentChunk = {
      id: 'c1',
      documentId: 'd1',
      content: 'Hello world',
      contentHash: 'hash123',
      metadata: {},
      createdAt: new Date(),
    };
    await contentStore.store(chunk);
    const result = await contentStore.retrieve('hash123');
    expect(result).toBe('Hello world');
  });

  it('handles duplicate inserts gracefully', async () => {
    const chunk: DocumentChunk = {
      id: 'c1',
      documentId: 'd1',
      content: 'Hello',
      contentHash: 'hash123',
      metadata: {},
      createdAt: new Date(),
    };
    await contentStore.store(chunk);
    await expect(contentStore.store(chunk)).resolves.not.toThrow();
  });

  it('checks existence', async () => {
    expect(await contentStore.exists('missing')).toBe(false);
    client._store.set('found', { content_hash: 'found', content: 'test' });
    expect(await contentStore.exists('found')).toBe(true);
  });

  it('retrieves many', async () => {
    client._store.set('h1', { content_hash: 'h1', content: 'A' });
    client._store.set('h2', { content_hash: 'h2', content: 'B' });
    const result = await contentStore.retrieveMany(['h1', 'h2', 'h3']);
    expect(result.size).toBe(2);
  });

  it('deletes content', async () => {
    client._store.set('del', { content_hash: 'del', content: 'Delete me' });
    await contentStore.delete('del');
    expect(client._store.has('del')).toBe(false);
  });
});
