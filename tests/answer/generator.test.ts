import { describe, it, expect, vi } from 'vitest';
import { AnswerGenerator } from '../../src/answer/generator';
import { ContentStore, LLMProvider, LLMMessage } from '../../src/core/interfaces';
import { ContentHash, QueryResult, RetrievedChunk } from '../../src/core/types';

function chunk(n: number, contentHash: ContentHash): RetrievedChunk {
  return { id: `chunk-${n}`, documentId: 'doc', contentHash, metadata: {}, score: 1 - n * 0.01 };
}

function mockContentStore(hashToContent: Record<string, string>): ContentStore {
  return {
    store: vi.fn(async () => {}),
    retrieve: vi.fn(async (hash: ContentHash) => hashToContent[hash]),
    retrieveMany: vi.fn(async (hashes: ContentHash[]) => {
      const map = new Map<ContentHash, string>();
      for (const h of hashes) {
        if (h in hashToContent) map.set(h, hashToContent[h]);
      }
      return map;
    }),
    exists: vi.fn(async (hash: ContentHash) => hash in hashToContent),
    delete: vi.fn(async () => {}),
  };
}

function mockLLM(response: string): LLMProvider {
  return {
    complete: vi.fn(async (_messages: LLMMessage[], _temperature: number) => response),
  };
}

describe('AnswerGenerator citation integrity', () => {
  it('keeps a clean answer with a valid citation, and scopes sources to what was cited', async () => {
    const contentStore = mockContentStore({ h1: 'Paris is the capital of France.' });
    const llm = mockLLM('The capital of France is Paris. [1]');
    const generator = new AnswerGenerator(contentStore, llm);

    const queryResult: QueryResult = { query: 'capital of France?', chunks: [chunk(1, 'h1')] };
    const result = await generator.generate(queryResult.query, queryResult);

    expect(result.refused).toBe(false);
    expect(result.flags).toEqual([]);
    expect(result.answer).toBe('The capital of France is Paris. [1]');
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].contentHash).toBe('h1');
  });

  it('strips a hallucinated citation and flags it, without dropping valid citations', async () => {
    const contentStore = mockContentStore({ h1: 'Paris is the capital of France.' });
    // Only one chunk was retrieved (valid label: [1]) — [7] is invented by the model.
    const llm = mockLLM('Paris is the capital of France [1], also the largest city [7].');
    const generator = new AnswerGenerator(contentStore, llm);

    const queryResult: QueryResult = { query: 'capital of France?', chunks: [chunk(1, 'h1')] };
    const result = await generator.generate(queryResult.query, queryResult);

    expect(result.refused).toBe(false);
    expect(result.flags).toEqual(['stripped_invalid_citations:[7]']);
    expect(result.answer).toBe('Paris is the capital of France [1], also the largest city .');
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].contentHash).toBe('h1');
  });

  it('flags an answer that cites nothing at all, and returns no sources', async () => {
    const contentStore = mockContentStore({ h1: 'Paris is the capital of France.' });
    const llm = mockLLM('Paris is the capital of France.');
    const generator = new AnswerGenerator(contentStore, llm);

    const queryResult: QueryResult = { query: 'capital of France?', chunks: [chunk(1, 'h1')] };
    const result = await generator.generate(queryResult.query, queryResult);

    expect(result.refused).toBe(false);
    expect(result.flags).toEqual(['answer_has_no_citations']);
    expect(result.sources).toEqual([]);
  });

  it('refuses on empty retrieval without calling the LLM, and always includes flags', async () => {
    const contentStore = mockContentStore({});
    const llm = mockLLM('should never be called');
    const generator = new AnswerGenerator(contentStore, llm);

    const queryResult: QueryResult = { query: 'anything?', chunks: [] };
    const result = await generator.generate(queryResult.query, queryResult);

    expect(result.refused).toBe(true);
    expect(result.refusalReason).toBe('No relevant chunks found');
    expect(result.flags).toEqual([]);
    expect(llm.complete).not.toHaveBeenCalled();
  });

  it('refuses when content is missing for a retrieved chunk, without calling the LLM', async () => {
    const contentStore = mockContentStore({}); // h1 retrieved by vector search, but content store has nothing
    const llm = mockLLM('should never be called');
    const generator = new AnswerGenerator(contentStore, llm);

    const queryResult: QueryResult = { query: 'anything?', chunks: [chunk(1, 'h1')] };
    const result = await generator.generate(queryResult.query, queryResult);

    expect(result.refused).toBe(true);
    expect(result.refusalReason).toContain('Content missing');
    expect(result.flags).toEqual([]);
    expect(llm.complete).not.toHaveBeenCalled();
  });
});
