import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SupabaseContentStore } from '../../src/stores/content/supabase';
import { DocumentChunk } from '../../src/core/types';

function rowKey(tenantId: string, contentHash: string): string {
  return `${tenantId}::${contentHash}`;
}

function createMockClient() {
  const store = new Map<string, Record<string, unknown>>();

  function makeBuilder(rows: Record<string, unknown>[], filters: Record<string, unknown> = {}): any {
    const apply = (col: string, value: unknown) => makeBuilder(rows, { ...filters, [col]: value });
    const filtered = () => rows.filter((row) => Object.entries(filters).every(([k, v]) => row[k] === v));

    const builder: any = {
      eq: (col: string, value: unknown) => apply(col, value),
      in: (col: string, values: unknown[]) =>
        makeBuilder(
          rows.filter((row) => (values as unknown[]).includes(row[col])),
          filters
        ),
      single: async () => {
        const matches = filtered();
        return { data: matches[0] ?? null, error: matches[0] ? null : { code: 'PGRST116', message: 'no rows' } };
      },
      then: (resolve: (v: unknown) => unknown) => resolve({ data: filtered(), error: null }),
    };
    return builder;
  }

  return {
    from: vi.fn((_table: string) => ({
      insert: vi.fn(async (data: Record<string, unknown>) => {
        const key = rowKey(data.tenant_id as string, data.content_hash as string);
        if (store.has(key)) {
          return { error: { code: '23505', message: 'Duplicate' } };
        }
        store.set(key, data);
        return { error: null };
      }),
      select: vi.fn(() => makeBuilder([...store.values()])),
      delete: vi.fn(() => ({
        eq: (col: string, value: unknown) => ({
          eq: (col2: string, value2: unknown) => ({
            then: (resolve: (v: unknown) => unknown) => {
              for (const [key, row] of store.entries()) {
                if (row[col] === value && row[col2] === value2) store.delete(key);
              }
              return resolve({ error: null });
            },
          }),
        }),
      })),
    })),
    _store: store,
    _rowKey: rowKey,
  };
}

describe('SupabaseContentStore', () => {
  let client: ReturnType<typeof createMockClient>;
  let contentStore: SupabaseContentStore;

  beforeEach(() => {
    client = createMockClient();
    contentStore = new SupabaseContentStore(client, { tenantId: 'acme-corp' });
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
    client._store.set(client._rowKey('acme-corp', 'found'), { tenant_id: 'acme-corp', content_hash: 'found', content: 'test' });
    expect(await contentStore.exists('found')).toBe(true);
  });

  it('retrieves many', async () => {
    client._store.set(client._rowKey('acme-corp', 'h1'), { tenant_id: 'acme-corp', content_hash: 'h1', content: 'A' });
    client._store.set(client._rowKey('acme-corp', 'h2'), { tenant_id: 'acme-corp', content_hash: 'h2', content: 'B' });
    const result = await contentStore.retrieveMany(['h1', 'h2', 'h3']);
    expect(result.size).toBe(2);
  });

  it('deletes content', async () => {
    client._store.set(client._rowKey('acme-corp', 'del'), { tenant_id: 'acme-corp', content_hash: 'del', content: 'Delete me' });
    await contentStore.delete('del');
    expect(client._store.has(client._rowKey('acme-corp', 'del'))).toBe(false);
  });

  it('does not let two tenants with identical content collide, and keeps retrieval scoped per tenant', async () => {
    const acme = new SupabaseContentStore(client, { tenantId: 'acme-corp' });
    const globex = new SupabaseContentStore(client, { tenantId: 'globex-inc' });

    const chunk: DocumentChunk = {
      id: 'c1',
      documentId: 'd1',
      content: 'Acme-specific content',
      contentHash: 'shared-hash',
      metadata: {},
      createdAt: new Date(),
    };
    const otherChunk = { ...chunk, content: 'Globex-specific content' };

    await acme.store(chunk);
    await globex.store(otherChunk);

    expect(await acme.retrieve('shared-hash')).toBe('Acme-specific content');
    expect(await globex.retrieve('shared-hash')).toBe('Globex-specific content');
  });

  it('does not retrieve another tenant\'s row even if the content hash matches', async () => {
    const acme = new SupabaseContentStore(client, { tenantId: 'acme-corp' });
    const globex = new SupabaseContentStore(client, { tenantId: 'globex-inc' });

    await acme.store({
      id: 'c1',
      documentId: 'd1',
      content: 'Acme only',
      contentHash: 'hash-x',
      metadata: {},
      createdAt: new Date(),
    });

    expect(await globex.exists('hash-x')).toBe(false);
    await expect(globex.retrieve('hash-x')).rejects.toThrow(/not found/);
  });
});
