import { describe, it, expect } from 'vitest';
import { parseGoldenSet, runGoldenSet } from '../../src/eval/golden-set';
import { RAGPipeline } from '../../src/pipeline/rag-pipeline';
import { QueryResult, AnswerResult, RetrievedChunk } from '../../src/core/types';

describe('parseGoldenSet', () => {
  it('parses valid lines and skips REPLACE templates and blank lines', () => {
    const raw = [
      '{"question": "REPLACE with a real question", "expectedSource": "REPLACE", "expectRefusal": false}',
      '',
      '  ',
      '{"question": "What is the capital of France?", "expectedSource": "geo.md", "expectRefusal": false}',
      '{"question": "What is the capital of Mars?", "expectedSource": null, "expectRefusal": true}',
    ].join('\n');

    const cases = parseGoldenSet(raw);
    expect(cases).toHaveLength(2);
    expect(cases[0].question).toBe('What is the capital of France?');
    expect(cases[1].expectRefusal).toBe(true);
  });
});

function chunk(source: string, score: number): RetrievedChunk {
  return { id: `c-${source}`, documentId: 'doc', contentHash: 'h', metadata: { source }, score };
}

describe('runGoldenSet', () => {
  it('scores retrieval hit rate, clean-answer rate, and refusal correctness', async () => {
    const responses = new Map<string, { queryResult: QueryResult; answer: AnswerResult }>([
      [
        'capital?',
        {
          queryResult: { query: 'capital?', chunks: [chunk('geo.md', 0.9)] },
          answer: { answer: 'Paris. [1]', sources: [chunk('geo.md', 0.9)], refused: false, flags: [] },
        },
      ],
      [
        'wrong source hit?',
        {
          queryResult: { query: 'wrong source hit?', chunks: [chunk('other.md', 0.9)] },
          answer: {
            answer: 'Something [1], invented [7].',
            sources: [chunk('other.md', 0.9)],
            refused: false,
            flags: ['stripped_invalid_citations:[7]'],
          },
        },
      ],
      [
        'unanswerable?',
        {
          queryResult: { query: 'unanswerable?', chunks: [] },
          answer: { answer: '', sources: [], refused: true, refusalReason: 'No relevant chunks found', flags: [] },
        },
      ],
      [
        'should have refused but did not?',
        {
          queryResult: { query: 'should have refused but did not?', chunks: [chunk('geo.md', 0.9)] },
          answer: { answer: 'A guess.', sources: [], refused: false, flags: ['answer_has_no_citations'] },
        },
      ],
    ]);

    const fakePipeline = {
      retrieve: async (question: string) => responses.get(question)!.queryResult,
      answer: async (queryResult: QueryResult) => responses.get(queryResult.query)!.answer,
    } as unknown as RAGPipeline;

    const cases = [
      { question: 'capital?', expectedSource: 'geo.md', expectRefusal: false },
      { question: 'wrong source hit?', expectedSource: 'geo.md', expectRefusal: false },
      { question: 'unanswerable?', expectedSource: null, expectRefusal: true },
      { question: 'should have refused but did not?', expectedSource: null, expectRefusal: true },
    ];

    const summary = await runGoldenSet(fakePipeline, cases);

    // Answerable cases: 2 total. Only "capital?" retrieved the expected source.
    expect(summary.retrievalHitRate).toEqual({ hits: 1, total: 2 });
    // Clean answers: only "capital?" is unrefused with zero flags.
    expect(summary.cleanAnswerRate).toEqual({ clean: 1, total: 2 });
    // Refusal-expected cases: 2 total, only "unanswerable?" actually refused.
    expect(summary.refusalCorrectness).toEqual({ correct: 1, total: 2 });

    expect(summary.results).toHaveLength(4);
    const capitalResult = summary.results.find((r) => r.question === 'capital?')!;
    expect(capitalResult.hit).toBe(true);
    expect(capitalResult.clean).toBe(true);

    const refusalMiss = summary.results.find((r) => r.question === 'should have refused but did not?')!;
    expect(refusalMiss.hit).toBeNull();
    expect(refusalMiss.clean).toBeNull();
    expect(refusalMiss.refused).toBe(false);
  });
});
