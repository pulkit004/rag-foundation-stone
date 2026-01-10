import { ContentStore } from '../../core/interfaces';
import { ContentHash, DocumentChunk } from '../../core/types';

export interface S3Config {
  bucket: string;
  region: string;
  prefix?: string;
}

export interface S3Client {
  putObject(params: { Bucket: string; Key: string; Body: string }): Promise<void>;
  getObject(params: { Bucket: string; Key: string }): Promise<{ Body: string }>;
  headObject(params: { Bucket: string; Key: string }): Promise<void>;
  deleteObject(params: { Bucket: string; Key: string }): Promise<void>;
}

export class S3ContentStore implements ContentStore {
  constructor(
    private readonly config: S3Config,
    private readonly client: S3Client
  ) {}

  async store(chunk: DocumentChunk): Promise<void> {
    const key = this.getKey(chunk.contentHash);
    await this.client.putObject({
      Bucket: this.config.bucket,
      Key: key,
      Body: chunk.content,
    });
  }

  async retrieve(contentHash: ContentHash): Promise<string> {
    const key = this.getKey(contentHash);
    const result = await this.client.getObject({
      Bucket: this.config.bucket,
      Key: key,
    });
    return result.Body;
  }

  async retrieveMany(contentHashes: ContentHash[]): Promise<Map<ContentHash, string>> {
    const results = new Map<ContentHash, string>();
    await Promise.all(
      contentHashes.map(async (hash) => {
        try {
          const content = await this.retrieve(hash);
          results.set(hash, content);
        } catch (error) {
          // Skip missing content
        }
      })
    );
    return results;
  }

  async exists(contentHash: ContentHash): Promise<boolean> {
    try {
      const key = this.getKey(contentHash);
      await this.client.headObject({
        Bucket: this.config.bucket,
        Key: key,
      });
      return true;
    } catch {
      return false;
    }
  }

  async delete(contentHash: ContentHash): Promise<void> {
    const key = this.getKey(contentHash);
    await this.client.deleteObject({
      Bucket: this.config.bucket,
      Key: key,
    });
  }

  private getKey(contentHash: ContentHash): string {
    const prefix = this.config.prefix || 'content';
    const hashPrefix = contentHash.substring(0, 2);
    const hashSuffix = contentHash.substring(2);
    return `${prefix}/${hashPrefix}/${hashSuffix}`;
  }
}
