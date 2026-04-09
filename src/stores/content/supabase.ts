import { ContentStore } from '../../core/interfaces';
import { ContentHash, DocumentChunk } from '../../core/types';

export interface SupabaseContentStoreConfig {
  table?: string;
}

export interface SupabaseClient {
  from(table: string): {
    insert(data: Record<string, unknown>): PromiseLike<{ error: { code?: string; message: string } | null }>;
    select(columns: string): {
      eq(column: string, value: unknown): {
        single(): PromiseLike<{ data: Record<string, unknown> | null; error: { code?: string; message: string } | null }>;
      };
      in(column: string, values: unknown[]): PromiseLike<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>;
    };
    delete(): {
      eq(column: string, value: unknown): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

export class SupabaseContentStore implements ContentStore {
  private readonly table: string;

  constructor(
    private readonly client: SupabaseClient,
    config: SupabaseContentStoreConfig = {}
  ) {
    this.table = config.table ?? 'rag_content';
  }

  async store(chunk: DocumentChunk): Promise<void> {
    const result = await this.client.from(this.table).insert({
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
      .eq('content_hash', contentHash);

    if (error) {
      throw new Error(`Failed to delete content: ${error.message}`);
    }
  }
}
