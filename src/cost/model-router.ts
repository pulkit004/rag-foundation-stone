import { LLMProvider } from '../core/interfaces';
import { ComplexityWeights, ComplexityScore, scoreComplexity } from './complexity';

export interface ModelTier {
  /** Short identifier for this tier, surfaced in AnswerResult flags as `model_tier:<label>`. */
  label: string;
  /** This tier applies when complexity.score <= maxScore. Tiers are checked in ascending maxScore order. */
  maxScore: number;
  provider: LLMProvider;
  /** Used by RAGPipeline's spend ledger to price this tier's calls. */
  costPerMillionTokens?: number;
}

export interface ModelRouterConfig {
  /** Must be non-empty; sorted ascending by maxScore internally regardless of input order. The last tier is the fallback for any score above all others. */
  tiers: ModelTier[];
  weights?: ComplexityWeights;
}

export interface RoutingDecision {
  tier: ModelTier;
  complexity: ComplexityScore;
}

/**
 * Complexity-scored traffic routing: cheap query, cheap model. Matches the
 * blueprint's tiered routing (score<0.25 -> simple, 0.25-0.65 -> standard,
 * >0.65 -> complex) but with caller-supplied tiers/thresholds/providers
 * rather than hardcoded OpenAI model names, consistent with this library
 * treating LLMProvider as BYO everywhere else.
 */
export class ModelRouter {
  private readonly tiers: ModelTier[];
  private readonly weights?: ComplexityWeights;

  constructor(config: ModelRouterConfig) {
    if (config.tiers.length === 0) {
      throw new Error('ModelRouter requires at least one tier.');
    }
    this.tiers = [...config.tiers].sort((a, b) => a.maxScore - b.maxScore);
    this.weights = config.weights;
  }

  route(query: string): RoutingDecision {
    const complexity = scoreComplexity(query, this.weights);
    const tier = this.tiers.find((t) => complexity.score <= t.maxScore) ?? this.tiers[this.tiers.length - 1];
    return { tier, complexity };
  }
}
