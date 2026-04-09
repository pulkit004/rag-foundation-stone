import { ContentStore } from '../../core/interfaces';
import { ContentHash, DocumentChunk } from '../../core/types';

export interface PostgresConfig {
  table: string;
}

export interface PostgresClient {
  query(text: string, params: unknown[]): Promise<{ rows: Array<{ content: string }> }>;
}

const SAFE_TABLE_NAME = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;

export class PostgresContentStore implements ContentStore {
  constructor(
    private readonly config: PostgresConfig,
    private readonly client: PostgresClient
  ) {
    if (!SAFE_TABLE_NAME.test(config.table)) {
      throw new Error(`Invalid table name: ${config.table}`);
    }
  }

  async store(chunk: DocumentChunk): Promise<void> {
    const query = `
      INSERT INTO ${this.config.table} (content_hash, content, created_at)
      VALUES ($1, $2, $3)
      ON CONFLICT (content_hash) DO NOTHING
    `;
    await this.client.query(query, [chunk.contentHash, chunk.content, chunk.createdAt]);
  }

  async retrieve(contentHash: ContentHash): Promise<string> {
    const query = `
      SELECT content FROM ${this.config.table}
      WHERE content_hash = $1
    `;
    const result = await this.client.query(query, [contentHash]);
    if (result.rows.length === 0) {
      throw new Error(`Content not found: ${contentHash}`);
    }
    return result.rows[0].content;
  }

  async retrieveMany(contentHashes: ContentHash[]): Promise<Map<ContentHash, string>> {
    if (contentHashes.length === 0) {
      return new Map();
    }

    const placeholders = contentHashes.map((_, i) => `$${i + 1}`).join(',');
    const query = `
      SELECT content_hash, content FROM ${this.config.table}
      WHERE content_hash IN (${placeholders})
    `;
    const result = await this.client.query(query, contentHashes);

    const results = new Map<ContentHash, string>();
    for (const row of result.rows) {
      results.set((row as unknown as { content_hash: string; content: string }).content_hash, row.content);
    }
    return results;
  }

  async exists(contentHash: ContentHash): Promise<boolean> {
    const query = `
      SELECT 1 FROM ${this.config.table}
      WHERE content_hash = $1
    `;
    const result = await this.client.query(query, [contentHash]);
    return result.rows.length > 0;
  }

  async delete(contentHash: ContentHash): Promise<void> {
    const query = `
      DELETE FROM ${this.config.table}
      WHERE content_hash = $1
    `;
    await this.client.query(query, [contentHash]);
  }
}
