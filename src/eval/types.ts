export interface GoldenCase {
  question: string;
  expectedSource?: string | null;
  expectRefusal: boolean;
}

export interface GoldenCaseResult {
  question: string;
  refused: boolean;
  flags: string[];
  retrievedSources: string[];
  /** null when the case doesn't apply (a refusal-expected case has no hit-rate signal, and vice versa). */
  hit: boolean | null;
  clean: boolean | null;
}

export interface GoldenSetSummary {
  results: GoldenCaseResult[];
  retrievalHitRate: { hits: number; total: number };
  cleanAnswerRate: { clean: number; total: number };
  refusalCorrectness: { correct: number; total: number };
}
