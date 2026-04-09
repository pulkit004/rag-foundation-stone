import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SupabaseVectorStore } from '../../src/stores/vector/supabase';

function createMockClient() {
  const vectors = new Map<string, Record<string, unknown>>();

  return {
    from: vi.fn((table: string) => ({
      insert: vi.fn(async (data: Record<string, unknown>) => {
        if (vectors.has(data.id as string)) {
          return { error: { code: '23505', message: 'Duplicate' } };
        }
        vectors.set(data.id as string, data);
        return { error: null };
      }),
      select: vi.fn((columns: string) => ({
        eq: vi.fn((col: string, value: unknown) => ({
          single: vi.fn(async () => {
            for (const [, record] of vectors) {
              if (record.content_hash === value) {
                return { data: record, error: null };
              }
            }
            return { data: null, error: null };
          }),
        })),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(async (col: string, value: unknown) => {
          vectors.delete(value as string);
          return { error: null };
        }),
        in: vi.fn(async (col: string, values: unknown[]) => {
          for (const id of values as string[]) {
            vectors.delete(id);
          }
          return { error: null };
        }),
      })),
    })),
    rpc: vi.fn(async (fn: string, params: Record<string, unknown>) => {
      return {
        data: [
          {
            id: 'v1',
            content_hash: 'hash1',
            metadata: { documentId: 'doc1' },
            similarity: 0.95,
          },
        ],
        error: null,
      };
    }),
    _vectors: vectors,
  };
}

describe('SupabaseVectorStore', () => {
  let client: ReturnType<typeof createMockClient>;
  let store: SupabaseVectorStore;

  beforeEach(() => {
    client = createMockClient();
    store = new SupabaseVectorStore(client);
  });

  it('upserts a vector record', async () => {
    await store.upsert({
      id: 'v1',
      embedding: [0.1, 0.2],
      contentHash: 'hash1',
      metadata: { documentId: 'doc1' },
    });
    expect(client._vectors.has('v1')).toBe(true);
  });

  it('queries vectors via RPC', async () => {
    const results = await store.query([0.1, 0.2], 5);
    expect(results).toHaveLength(1);
    expect(results[0].score).toBe(0.95);
    expect(results[0].documentId).toBe('doc1');
    expect(client.rpc).toHaveBeenCalledWith('match_vectors', expect.any(Object));
  });

  it('checks existence by content hash', async () => {
    expect(await store.exists('missing')).toBe(false);
    client._vectors.set('v1', { id: 'v1', content_hash: 'found' });
    expect(await store.exists('found')).toBe(true);
  });

  it('deletes a vector', async () => {
    client._vectors.set('v1', { id: 'v1' });
    await store.delete('v1');
    expect(client._vectors.has('v1')).toBe(false);
  });

  it('deletes many vectors', async () => {
    client._vectors.set('v1', { id: 'v1' });
    client._vectors.set('v2', { id: 'v2' });
    await store.deleteMany(['v1', 'v2']);
    expect(client._vectors.size).toBe(0);
  });
});
