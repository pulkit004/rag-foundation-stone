import { RAGPipeline } from '../pipeline/rag-pipeline';
import { GoldenCase, GoldenCaseResult, GoldenSetSummary } from './types';

/**
 * Golden-set lines still containing "REPLACE" are templates, not real
 * cases — matches rag-prototype/evals/golden.jsonl's convention of shipping
 * with placeholders until someone fills in real Q&A pairs from their corpus.
 */
export function parseGoldenSet(raw: string): GoldenCase[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.includes('REPLACE'))
    .map((line) => JSON.parse(line) as GoldenCase);
}

export async function runGoldenSet(pipeline: RAGPipeline, cases: GoldenCase[]): Promise<GoldenSetSummary> {
  const results: GoldenCaseResult[] = [];
  let hits = 0;
  let clean = 0;
  let refusalCorrect = 0;

  const answerableTotal = cases.filter((c) => !c.expectRefusal).length;
  const refusalTotal = cases.filter((c) => c.expectRefusal).length;

  for (const goldenCase of cases) {
    const queryResult = await pipeline.retrieve(goldenCase.question);
    const answer = await pipeline.answer(queryResult);
    const retrievedSources = queryResult.chunks
      .map((chunk) => chunk.metadata.source)
      .filter((source): source is string => typeof source === 'string');

    let hit: boolean | null = null;
    let isClean: boolean | null = null;

    if (goldenCase.expectRefusal) {
      if (answer.refused) refusalCorrect++;
    } else {
      hit = goldenCase.expectedSource != null && retrievedSources.includes(goldenCase.expectedSource);
      if (hit) hits++;
      isClean = !answer.refused && answer.flags.length === 0;
      if (isClean) clean++;
    }

    results.push({
      question: goldenCase.question,
      refused: answer.refused,
      flags: answer.flags,
      retrievedSources,
      hit,
      clean: isClean,
    });
  }

  return {
    results,
    retrievalHitRate: { hits, total: answerableTotal },
    cleanAnswerRate: { clean, total: answerableTotal },
    refusalCorrectness: { correct: refusalCorrect, total: refusalTotal },
  };
}
