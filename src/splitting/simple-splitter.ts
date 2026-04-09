import { TextSplitter, TextSplitterConfig, TextChunk, Tokenizer } from './text-splitter';
import { CharacterTokenizer } from './character-tokenizer';

export class SimpleSplitter implements TextSplitter {
  private readonly tokenizer: Tokenizer;
  private readonly maxTokens: number;
  private readonly overlapTokens: number;
  private readonly charsPerToken: number;

  constructor(config: TextSplitterConfig) {
    this.tokenizer = new CharacterTokenizer();
    this.maxTokens = config.maxTokens;
    this.overlapTokens = config.overlapTokens ?? 0;
    this.charsPerToken = 4;
  }

  split(text: string, metadata?: Record<string, unknown>): TextChunk[] {
    if (!text || text.trim().length === 0) return [];

    const maxChars = this.maxTokens * this.charsPerToken;
    const overlapChars = this.overlapTokens * this.charsPerToken;

    if (text.length <= maxChars) {
      return [{
        text,
        startIndex: 0,
        endIndex: text.length,
        tokenCount: this.tokenizer.encode(text).length,
        metadata,
      }];
    }

    const chunks: TextChunk[] = [];
    let start = 0;

    while (start < text.length) {
      const end = Math.min(start + maxChars, text.length);
      const chunkText = text.slice(start, end);

      chunks.push({
        text: chunkText,
        startIndex: start,
        endIndex: end,
        tokenCount: this.tokenizer.encode(chunkText).length,
        metadata,
      });

      if (end >= text.length) break;
      start = end - overlapChars;
    }

    return chunks;
  }
}
