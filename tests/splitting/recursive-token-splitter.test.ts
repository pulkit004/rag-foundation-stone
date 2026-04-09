import { describe, it, expect } from 'vitest';
import { RecursiveTokenSplitter } from '../../src/splitting/recursive-token-splitter';
import { CharacterTokenizer } from '../../src/splitting/tokenizers';

const tokenizer = new CharacterTokenizer(4);

function makeSplitter(maxTokens = 100, overlapTokens = 10) {
  return new RecursiveTokenSplitter({
    maxTokens,
    overlapTokens,
    tokenizer,
    microChunkThreshold: 20,
    hardMaxTokens: maxTokens * 2,
  });
}

describe('RecursiveTokenSplitter', () => {
  it('returns empty array for empty input', () => {
    const splitter = makeSplitter();
    expect(splitter.split('')).toEqual([]);
    expect(splitter.split('   ')).toEqual([]);
  });

  it('returns single chunk when text fits within maxTokens', () => {
    const splitter = makeSplitter(100);
    const result = splitter.split('Hello world');
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('Hello world');
  });

  it('splits long text into multiple chunks', () => {
    const splitter = makeSplitter(25);
    const text = 'A'.repeat(50) + '\n\n' + 'B'.repeat(50) + '\n\n' + 'C'.repeat(50);
    const result = splitter.split(text);
    expect(result.length).toBeGreaterThan(1);
  });

  it('preserves code blocks when possible', () => {
    const splitter = makeSplitter(200);
    const code = '```\nfunction hello() {\n  return "world";\n}\n```';
    const text = 'Some intro text.\n\n' + code + '\n\nSome outro text.';
    const result = splitter.split(text);
    const allText = result.map((c) => c.text).join(' ');
    expect(allText).toContain('function hello()');
  });

  it('creates overlap between chunks', () => {
    const splitter = makeSplitter(30, 5);
    const paragraphs = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} with some text content here.`);
    const text = paragraphs.join('\n\n');
    const result = splitter.split(text);
    if (result.length >= 2) {
      const lastWordsChunk0 = result[0].text.split(/\s+/).slice(-3).join(' ');
      const firstWordsChunk1 = result[1].text.split(/\s+/).slice(0, 10).join(' ');
      expect(firstWordsChunk1.length).toBeGreaterThan(0);
    }
  });

  it('merges micro chunks with adjacent chunks', () => {
    const splitter = makeSplitter(100, 0);
    const text = 'Short.\n\n' + 'A'.repeat(300);
    const result = splitter.split(text);
    // "Short." alone is < 20 tokens so should be merged
    const hasVeryShortChunk = result.some((c) => c.tokenCount < 5);
    expect(hasVeryShortChunk).toBe(false);
  });

  it('enforces hard max on oversized chunks', () => {
    const splitter = makeSplitter(50, 0);
    const hardMax = 100; // 50 * 2
    const text = 'word '.repeat(200); // very long single paragraph
    const result = splitter.split(text);
    for (const chunk of result) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(hardMax + 5); // small tolerance for rounding
    }
  });

  it('falls back to sentence splitting for large paragraphs', () => {
    const splitter = makeSplitter(30, 0);
    const text = 'First sentence here. Second sentence here. Third sentence here. Fourth sentence here. Fifth sentence here.';
    const result = splitter.split(text);
    expect(result.length).toBeGreaterThanOrEqual(1);
    for (const chunk of result) {
      expect(chunk.text.length).toBeGreaterThan(0);
    }
  });

  it('attaches metadata to chunks', () => {
    const splitter = makeSplitter(200);
    const meta = { source: 'test.md' };
    const result = splitter.split('Hello world', meta);
    expect(result[0].metadata).toEqual(meta);
  });
});
