import { ContentStore } from '../../core/interfaces';
import { ContentHash, DocumentChunk, TenantId } from '../../core/types';

export interface SupabaseContentStoreConfig {
  /** Scopes every row/query to this tenant — content_hash alone is not a safe key across tenants (identical boilerplate text would otherwise collide). */
  tenantId: TenantId;
  table?: string;
}

interface SupabaseResult {
  error: { code?: string; message: string } | null;
}

interface SupabaseSingleResult {
  data: Record<string, unknown> | null;
  error: { code?: string; message: string } | null;
}

interface SupabaseManyResult {
  data: Array<Record<string, unknown>> | null;
  error: { code?: string; message: string } | null;
}

/** Mirrors @supabase/supabase-js's PostgrestFilterBuilder shape: .eq() chains (and returns the same builder), and the builder itself is awaitable as well as exposing .single(). */
export interface SupabaseFilterBuilder extends PromiseLike<SupabaseManyResult> {
  eq(column: string, value: unknown): SupabaseFilterBuilder;
  in(column: string, values: unknown[]): SupabaseFilterBuilder;
  single(): PromiseLike<SupabaseSingleResult>;
}

export interface SupabaseClient {
  from(table: string): {
    insert(data: Record<string, unknown>): PromiseLike<SupabaseResult>;
    select(columns: string): SupabaseFilterBuilder;
    delete(): SupabaseFilterBuilder;
  };
}

export class SupabaseContentStore implements ContentStore {
  private readonly table: string;
  private readonly tenantId: TenantId;

  constructor(
    private readonly client: SupabaseClient,
    config: SupabaseContentStoreConfig
  ) {
    this.table = config.table ?? 'rag_content';
    this.tenantId = config.tenantId;
  }

  async store(chunk: DocumentChunk): Promise<void> {
    const result = await this.client.from(this.table).insert({
      tenant_id: this.tenantId,
      content_hash: chunk.contentHash,
      content: chunk.content,
    });

    if (result.error && result.error.code !== '23505') {
      throw new Error(`Failed to store content: ${result.error.message}`);
    }
  }

  async retrieve(contentHash: ContentHash): Promise<string> {
    const { data, error } = await this.client
      .from(this.table)
      .select('content')
      .eq('tenant_id', this.tenantId)
      .eq('content_hash', contentHash)
      .single();

    if (error || !data) {
      throw new Error(`Content not found: ${contentHash}`);
    }

    return data.content as string;
  }

  async retrieveMany(contentHashes: ContentHash[]): Promise<Map<ContentHash, string>> {
    if (contentHashes.length === 0) return new Map();

    const { data, error } = await this.client
      .from(this.table)
      .select('content_hash, content')
      .eq('tenant_id', this.tenantId)
      .in('content_hash', contentHashes);

    if (error) {
      throw new Error(`Failed to retrieve content: ${error.message}`);
    }

    const results = new Map<ContentHash, string>();
    if (data) {
      for (const row of data) {
        results.set(row.content_hash as string, row.content as string);
      }
    }
    return results;
  }

  async exists(contentHash: ContentHash): Promise<boolean> {
    const { data, error } = await this.client
      .from(this.table)
      .select('content_hash')
      .eq('tenant_id', this.tenantId)
      .eq('content_hash', contentHash)
      .single();

    if (error) {
      // PGRST116 = "no rows returned" — not an error, means doesn't exist
      if (error.code === 'PGRST116') return false;
      throw new Error(`Failed to check content existence: ${error.message}`);
    }

    return data !== null;
  }

  async delete(contentHash: ContentHash): Promise<void> {
    const { error } = await this.client
      .from(this.table)
      .delete()
      .eq('tenant_id', this.tenantId)
      .eq('content_hash', contentHash);

    if (error) {
      throw new Error(`Failed to delete content: ${error.message}`);
    }
  }
}
