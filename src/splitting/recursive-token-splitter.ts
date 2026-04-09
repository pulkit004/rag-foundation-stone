import { TextSplitter, TextSplitterConfig, TextChunk, Tokenizer } from './text-splitter';
import { CharacterTokenizer } from './character-tokenizer';

export interface RecursiveTokenSplitterConfig extends TextSplitterConfig {
  tokenizer?: Tokenizer;
  hardMaxTokens?: number;
  microChunkThreshold?: number;
}

const CODE_BLOCK_REGEX = /```[\s\S]*?```/g;

interface TextSegment {
  text: string;
  isCodeBlock: boolean;
  originalIndex: number;
}

export class RecursiveTokenSplitter implements TextSplitter {
  private readonly tokenizer: Tokenizer;
  private readonly maxTokens: number;
  private readonly overlapTokens: number;
  private readonly minChunkTokens: number;
  private readonly hardMaxTokens: number;
  private readonly microChunkThreshold: number;

  constructor(config: RecursiveTokenSplitterConfig) {
    this.tokenizer = config.tokenizer ?? new CharacterTokenizer();
    this.maxTokens = config.maxTokens;
    this.overlapTokens = config.overlapTokens ?? 50;
    this.minChunkTokens = config.minChunkTokens ?? 20;
    this.hardMaxTokens = config.hardMaxTokens ?? Math.ceil(config.maxTokens * 1.5);
    this.microChunkThreshold = config.microChunkThreshold ?? 80;
  }

  split(text: string, metadata?: Record<string, unknown>): TextChunk[] {
    if (!text || text.trim().length === 0) return [];

    const tokenCount = this.countTokens(text);
    if (tokenCount <= this.maxTokens) {
      return [{
        text,
        startIndex: 0,
        endIndex: text.length,
        tokenCount,
        metadata,
      }];
    }

    const segments = this.extractSegments(text);
    const rawChunks = this.splitSegments(segments);
    const merged = this.mergeMicroChunks(rawChunks);
    const enforced = this.enforceHardMax(merged);

    return this.buildChunks(enforced, text, metadata);
  }

  private extractSegments(text: string): TextSegment[] {
    const segments: TextSegment[] = [];
    let lastIndex = 0;

    const matches = text.matchAll(CODE_BLOCK_REGEX);
    for (const match of matches) {
      const matchStart = match.index!;
      if (matchStart > lastIndex) {
        segments.push({
          text: text.slice(lastIndex, matchStart),
          isCodeBlock: false,
          originalIndex: lastIndex,
        });
      }
      segments.push({
        text: match[0],
        isCodeBlock: true,
        originalIndex: matchStart,
      });
      lastIndex = matchStart + match[0].length;
    }

    if (lastIndex < text.length) {
      segments.push({
        text: text.slice(lastIndex),
        isCodeBlock: false,
        originalIndex: lastIndex,
      });
    }

    return segments;
  }

  private splitSegments(segments: TextSegment[]): string[] {
    const chunks: string[] = [];
    let currentChunk = '';
    let currentTokens = 0;

    for (const segment of segments) {
      const segTokens = this.countTokens(segment.text);

      if (segment.isCodeBlock) {
        if (segTokens <= this.maxTokens) {
          if (currentTokens + segTokens > this.maxTokens && currentChunk.length > 0) {
            chunks.push(currentChunk);
            currentChunk = this.getOverlapText(currentChunk);
            currentTokens = this.countTokens(currentChunk);
          }
          currentChunk += segment.text;
          currentTokens += segTokens;
        } else {
          if (currentChunk.length > 0) {
            chunks.push(currentChunk);
            currentChunk = '';
            currentTokens = 0;
          }
          chunks.push(segment.text);
        }
        continue;
      }

      const paragraphs = segment.text.split(/\n\n+/);
      for (const paragraph of paragraphs) {
        const paraTokens = this.countTokens(paragraph);

        if (currentTokens + paraTokens <= this.maxTokens) {
          currentChunk += (currentChunk.length > 0 ? '\n\n' : '') + paragraph;
          currentTokens += paraTokens;
        } else if (paraTokens > this.maxTokens) {
          if (currentChunk.length > 0) {
            chunks.push(currentChunk);
            currentChunk = this.getOverlapText(currentChunk);
            currentTokens = this.countTokens(currentChunk);
          }
          const sentenceChunks = this.splitBySentences(paragraph);
          for (const sc of sentenceChunks) {
            const scTokens = this.countTokens(sc);
            if (currentTokens + scTokens <= this.maxTokens) {
              currentChunk += (currentChunk.length > 0 ? ' ' : '') + sc;
              currentTokens += scTokens;
            } else {
              if (currentChunk.length > 0) {
                chunks.push(currentChunk);
                currentChunk = this.getOverlapText(currentChunk);
                currentTokens = this.countTokens(currentChunk);
              }
              currentChunk += (currentChunk.length > 0 ? ' ' : '') + sc;
              currentTokens += scTokens;
            }
          }
        } else {
          if (currentChunk.length > 0) {
            chunks.push(currentChunk);
            currentChunk = this.getOverlapText(currentChunk);
            currentTokens = this.countTokens(currentChunk);
          }
          currentChunk += (currentChunk.length > 0 ? '\n\n' : '') + paragraph;
          currentTokens += paraTokens;
        }
      }
    }

    if (currentChunk.trim().length > 0) {
      chunks.push(currentChunk);
    }

    return chunks;
  }

  private splitBySentences(text: string): string[] {
    // Protect code blocks from being split
    const codeBlocks: string[] = [];
    const protectedText = text.replace(/```[\s\S]*?```/g, (match) => {
      const idx = codeBlocks.length;
      codeBlocks.push(match);
      return `__CODE_BLOCK_${idx}__`;
    });

    // Try sentence-ending punctuation first
    let sentences = protectedText.split(/(?<=[.!?])\s+/).filter(s => s.trim());

    // Fallback to colon/semicolon boundaries
    if (sentences.length <= 1) {
      sentences = protectedText.split(/(?<=[;:])\s+/).filter(s => s.trim());
    }

    // Fallback to comma boundaries
    if (sentences.length <= 1) {
      sentences = protectedText.split(/(?<=,)\s+/).filter(s => s.trim());
    }

    // Restore code blocks
    sentences = sentences.map(s =>
      s.replace(/__CODE_BLOCK_(\d+)__/g, (_, idx) => codeBlocks[parseInt(idx)])
    );

    // Last resort: split by words
    if (sentences.length <= 1) {
      return this.splitByWords(text);
    }

    return sentences;
  }

  private splitByWords(text: string): string[] {
    const words = text.split(/\s+/);
    const chunks: string[] = [];
    let current = '';
    let currentTokens = 0;

    for (const word of words) {
      const wordTokens = this.countTokens(word);
      if (currentTokens + wordTokens > this.maxTokens && current.length > 0) {
        chunks.push(current);
        current = '';
        currentTokens = 0;
      }
      current += (current.length > 0 ? ' ' : '') + word;
      currentTokens += wordTokens;
    }

    if (current.length > 0) {
      chunks.push(current);
    }

    return chunks;
  }

  private getOverlapText(chunk: string): string {
    if (this.overlapTokens <= 0) return '';

    const words = chunk.split(/\s+/);
    const overlap: string[] = [];
    let tokens = 0;

    for (let i = words.length - 1; i >= 0 && tokens < this.overlapTokens; i--) {
      overlap.unshift(words[i]);
      tokens += this.countTokens(words[i]);
    }

    return overlap.join(' ');
  }

  private mergeMicroChunks(chunks: string[]): string[] {
    if (chunks.length <= 1) return chunks;

    const merged: string[] = [];
    let i = 0;

    while (i < chunks.length) {
      const tokens = this.countTokens(chunks[i]);
      if (tokens < this.microChunkThreshold && i + 1 < chunks.length) {
        const nextTokens = this.countTokens(chunks[i + 1]);
        if (tokens + nextTokens <= this.maxTokens) {
          merged.push(chunks[i] + '\n\n' + chunks[i + 1]);
          i += 2;
          continue;
        }
      }
      if (tokens < this.microChunkThreshold && merged.length > 0) {
        const prevTokens = this.countTokens(merged[merged.length - 1]);
        if (prevTokens + tokens <= this.maxTokens) {
          merged[merged.length - 1] += '\n\n' + chunks[i];
          i++;
          continue;
        }
      }
      merged.push(chunks[i]);
      i++;
    }

    return merged;
  }

  private enforceHardMax(chunks: string[]): string[] {
    const result: string[] = [];

    for (const chunk of chunks) {
      const tokens = this.countTokens(chunk);
      if (tokens <= this.hardMaxTokens) {
        result.push(chunk);
      } else {
        const words = chunk.split(/\s+/);
        let current = '';
        let currentTokens = 0;

        for (const word of words) {
          const wordTokens = this.countTokens(word);
          if (currentTokens + wordTokens > this.hardMaxTokens && current.length > 0) {
            result.push(current);
            current = '';
            currentTokens = 0;
          }
          current += (current.length > 0 ? ' ' : '') + word;
          currentTokens += wordTokens;
        }

        if (current.length > 0) {
          result.push(current);
        }
      }
    }

    return result;
  }

  private buildChunks(texts: string[], originalText: string, metadata?: Record<string, unknown>): TextChunk[] {
    const chunks: TextChunk[] = [];
    let searchFrom = 0;

    for (const text of texts) {
      const trimmed = text.trim();
      if (trimmed.length === 0) continue;

      let startIndex = originalText.indexOf(trimmed, searchFrom);
      if (startIndex === -1) startIndex = searchFrom;

      chunks.push({
        text: trimmed,
        startIndex,
        endIndex: startIndex + trimmed.length,
        tokenCount: this.countTokens(trimmed),
        metadata,
      });

      searchFrom = startIndex + 1;
    }

    return chunks;
  }

  private countTokens(text: string): number {
    return this.tokenizer.encode(text).length;
  }
}
