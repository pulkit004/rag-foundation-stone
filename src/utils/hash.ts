import { createHash } from 'crypto';
import { ContentHash } from '../core/types';

export function computeContentHash(content: string): ContentHash {
  return createHash('sha256').update(content, 'utf-8').digest('hex');
}
