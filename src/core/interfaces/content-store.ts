import { ContentHash, DocumentChunk } from '../types';

export interface ContentStore {
  store(chunk: DocumentChunk): Promise<void>;

  retrieve(contentHash: ContentHash): Promise<string>;

  retrieveMany(contentHashes: ContentHash[]): Promise<Map<ContentHash, string>>;

  exists(contentHash: ContentHash): Promise<boolean>;

  delete(contentHash: ContentHash): Promise<void>;
}
