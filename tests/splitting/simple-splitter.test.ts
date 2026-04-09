import { describe, it, expect } from 'vitest';
import { SimpleSplitter } from '../../src/splitting/simple-splitter';

describe('SimpleSplitter', () => {
  it('returns empty array for empty input', () => {
    const splitter = new SimpleSplitter({ maxTokens: 100 });
    expect(splitter.split('')).toEqual([]);
  });

  it('returns single chunk when text fits', () => {
    const splitter = new SimpleSplitter({ maxTokens: 100 });
    const result = splitter.split('Hello world');
    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('Hello world');
  });

  it('splits text exceeding maxTokens', () => {
    const splitter = new SimpleSplitter({ maxTokens: 10 }); // 10 tokens * 4 chars = 40 chars
    const text = 'A'.repeat(100);
    const result = splitter.split(text);
    expect(result.length).toBeGreaterThan(1);
  });

  it('creates overlap when configured', () => {
    const splitter = new SimpleSplitter({ maxTokens: 10, overlapTokens: 2 });
    const text = 'A'.repeat(100);
    const result = splitter.split(text);
    if (result.length >= 2) {
      const end0 = result[0].endIndex;
      const start1 = result[1].startIndex;
      expect(start1).toBeLessThan(end0);
    }
  });

  it('tracks startIndex and endIndex correctly', () => {
    const splitter = new SimpleSplitter({ maxTokens: 100 });
    const text = 'Hello world';
    const result = splitter.split(text);
    expect(result[0].startIndex).toBe(0);
    expect(result[0].endIndex).toBe(text.length);
  });
});
