import { VectorStore } from '../../core/interfaces';
import { ChunkId, ContentHash, RetrievedChunk, VectorRecord, DocumentMetadata } from '../../core/types';

export interface SupabaseVectorStoreConfig {
  table?: string;
  matchFunction?: string;
}

export interface SupabaseVectorClient {
  from(table: string): {
    insert(data: Record<string, unknown>): PromiseLike<{ error: { code?: string; message: string } | null }>;
    select(columns: string): {
      eq(column: string, value: unknown): {
        single(): PromiseLike<{ data: Record<string, unknown> | null; error: { code?: string; message: string } | null }>;
      };
    };
    delete(): {
      eq(column: string, value: unknown): PromiseLike<{ error: { message: string } | null }>;
      in(column: string, values: unknown[]): PromiseLike<{ error: { message: string } | null }>;
    };
  };
  rpc(
    fn: string,
    params: Record<string, unknown>
  ): PromiseLike<{
    data: Array<Record<string, unknown>> | null;
    error: { message: string } | null;
  }>;
}

export class SupabaseVectorStore implements VectorStore {
  private readonly table: string;
  private readonly matchFunction: string;

  constructor(
    private readonly client: SupabaseVectorClient,
    config: SupabaseVectorStoreConfig = {}
  ) {
    this.table = config.table ?? 'rag_vectors';
    this.matchFunction = config.matchFunction ?? 'match_vectors';
  }

  async upsert(record: VectorRecord): Promise<void> {
    const { error } = await this.client.from(this.table).insert({
      id: record.id,
      content_hash: record.contentHash,
      embedding: record.embedding,
      metadata: record.metadata,
    });

    if (error && error.code !== '23505') {
      throw new Error(`Failed to upsert vector: ${error.message}`);
    }
  }

  async upsertMany(records: VectorRecord[]): Promise<void> {
    for (const record of records) {
      await this.upsert(record);
    }
  }

  async query(
    embedding: number[],
    topK: number,
    filter?: DocumentMetadata
  ): Promise<RetrievedChunk[]> {
    const params: Record<string, unknown> = {
      query_embedding: embedding,
      match_count: topK,
    };

    if (filter) {
      params.filter_metadata = filter;
    }

    const { data, error } = await this.client.rpc(this.matchFunction, params);

    if (error) {
      throw new Error(`Vector query failed: ${error.message}`);
    }

    if (!data) return [];

    return data.map((row) => ({
      id: row.id as string,
      documentId: (row.metadata as Record<string, unknown>)?.documentId as string ?? '',
      contentHash: row.content_hash as string,
      metadata: row.metadata as DocumentMetadata,
      score: row.similarity as number,
    }));
  }

  async exists(contentHash: ContentHash): Promise<boolean> {
    const { data, error } = await this.client
      .from(this.table)
      .select('id')
      .eq('content_hash', contentHash)
      .single();

    if (error) {
      // PGRST116 = "no rows returned" — not an error, means doesn't exist
      if (error.code === 'PGRST116') return false;
      throw new Error(`Failed to check vector existence: ${error.message}`);
    }

    return data !== null;
  }

  async delete(id: ChunkId): Promise<void> {
    const { error } = await this.client
      .from(this.table)
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`Failed to delete vector: ${error.message}`);
    }
  }

  async deleteMany(ids: ChunkId[]): Promise<void> {
    if (ids.length === 0) return;

    const { error } = await this.client
      .from(this.table)
      .delete()
      .in('id', ids);

    if (error) {
      throw new Error(`Failed to delete vectors: ${error.message}`);
    }
  }
}
