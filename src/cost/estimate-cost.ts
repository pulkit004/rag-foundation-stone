export interface CostEstimateConfig {
  /** Characters per token, mirroring CharacterTokenizer's default. */
  charsPerToken?: number;
}

/**
 * Rough token estimate from character count. There's no real token usage
 * available here — LLMProvider.complete() returns plain text, not a usage
 * object — so this is a heuristic for routing/budgeting decisions, not
 * billing-accurate accounting. Swap for real provider usage stats if a
 * given LLMProvider implementation exposes them.
 */
export function estimateTokens(text: string, config: CostEstimateConfig = {}): number {
  const charsPerToken = config.charsPerToken ?? 4;
  return Math.ceil(text.length / charsPerToken);
}

export function estimateCostUsd(tokens: number, costPerMillionTokens: number): number {
  return (tokens / 1_000_000) * costPerMillionTokens;
}
