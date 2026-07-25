export interface ComplexityWeights {
  length?: number;
  entity?: number;
  reasoning?: number;
}

export interface ComplexityScore {
  /** Combined 0-1 score: w1*length + w2*entity + w3*reasoning. */
  score: number;
  length: number;
  entity: number;
  reasoning: number;
}

const ENTITY_TOKEN_PATTERN = /\b[A-Z][a-zA-Z0-9-]*\b|\b\d[\d,.]*\b/g;
const REASONING_INDICATORS = [
  'why', 'how', 'compare', 'comparison', 'explain', 'analyze', 'analyse',
  'difference', 'differ', 'evaluate', 'trade-off', 'tradeoff', 'versus', ' vs ',
  'pros and cons', 'relationship between', 'impact of',
];

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function countEntityLikeTokens(query: string): number {
  return (query.match(ENTITY_TOKEN_PATTERN) ?? []).length;
}

function countReasoningSignals(query: string): number {
  const lower = query.toLowerCase();
  const indicatorHits = REASONING_INDICATORS.filter((phrase) => lower.includes(phrase)).length;
  const clauseConnectors = (lower.match(/\b(and|or)\b/g) ?? []).length;
  return indicatorHits + Math.max(0, clauseConnectors - 1);
}

/**
 * Query-complexity heuristic matching the blueprint's routing formula
 * (Complexity = w1*S_length + w2*S_entity + w3*S_reasoning). Pure and
 * dependency-free by design — meant to run in well under a millisecond per
 * query, not to be a precise classifier. Each sub-signal is a documented
 * heuristic, not a trained model:
 *  - length: raw character count, saturating at 400 chars.
 *  - entity: count of capitalized words / numbers, saturating at 6 — a
 *    proxy for named-entity density without an NER dependency.
 *  - reasoning: count of comparison/explanation indicator phrases plus
 *    extra clause connectors, saturating at 2.
 */
export function scoreComplexity(query: string, weights: ComplexityWeights = {}): ComplexityScore {
  const w1 = weights.length ?? 0.3;
  const w2 = weights.entity ?? 0.3;
  const w3 = weights.reasoning ?? 0.4;

  const length = clamp01(query.length / 400);
  const entity = clamp01(countEntityLikeTokens(query) / 6);
  const reasoning = clamp01(countReasoningSignals(query) / 2);

  return { score: clamp01(w1 * length + w2 * entity + w3 * reasoning), length, entity, reasoning };
}
