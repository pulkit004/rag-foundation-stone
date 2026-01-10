import { promises as fs } from 'fs';
import * as path from 'path';
import { ContentStore } from '../../core/interfaces';
import { ContentHash, DocumentChunk } from '../../core/types';

export class FilesystemContentStore implements ContentStore {
  constructor(private readonly basePath: string) {}

  async store(chunk: DocumentChunk): Promise<void> {
    const filePath = this.getPath(chunk.contentHash);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, chunk.content, 'utf-8');
  }

  async retrieve(contentHash: ContentHash): Promise<string> {
    const filePath = this.getPath(contentHash);
    return await fs.readFile(filePath, 'utf-8');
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
      await fs.access(this.getPath(contentHash));
      return true;
    } catch {
      return false;
    }
  }

  async delete(contentHash: ContentHash): Promise<void> {
    const filePath = this.getPath(contentHash);
    await fs.unlink(filePath);
  }

  private getPath(contentHash: ContentHash): string {
    const prefix = contentHash.substring(0, 2);
    const suffix = contentHash.substring(2);
    return path.join(this.basePath, prefix, suffix);
  }
}
