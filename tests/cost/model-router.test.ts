import { describe, it, expect } from 'vitest';
import { ModelRouter } from '../../src/cost/model-router';
import { LLMProvider, LLMMessage } from '../../src/core/interfaces';

function stubProvider(name: string): LLMProvider {
  return { complete: async (_messages: LLMMessage[]) => name };
}

describe('ModelRouter', () => {
  const cheap = stubProvider('cheap');
  const standard = stubProvider('standard');
  const premium = stubProvider('premium');

  const router = new ModelRouter({
    tiers: [
      { label: 'simple', maxScore: 0.25, provider: cheap, costPerMillionTokens: 0.165 },
      { label: 'standard', maxScore: 0.65, provider: standard, costPerMillionTokens: 5 },
      { label: 'complex', maxScore: Infinity, provider: premium, costPerMillionTokens: 15 },
    ],
  });

  it('routes a simple query to the cheap tier', () => {
    const decision = router.route('What is 2+2?');
    expect(decision.tier.label).toBe('simple');
  });

  it('routes a complex, multi-entity comparison query to the premium tier', () => {
    const decision = router.route(
      'Can you explain and compare the differences between Amazon Bedrock, Google Vertex AI, and Microsoft Azure OpenAI Service, and analyze the trade-offs of each for a 500-employee enterprise?'
    );
    expect(decision.tier.label).toBe('complex');
  });

  it('accepts tiers out of order and sorts them internally', () => {
    const unordered = new ModelRouter({
      tiers: [
        { label: 'complex', maxScore: Infinity, provider: premium },
        { label: 'simple', maxScore: 0.25, provider: cheap },
        { label: 'standard', maxScore: 0.65, provider: standard },
      ],
    });
    expect(unordered.route('What is 2+2?').tier.label).toBe('simple');
  });

  it('falls back to the last tier when no tier matches (defensive, should not normally happen)', () => {
    const singleTier = new ModelRouter({ tiers: [{ label: 'only', maxScore: 0, provider: cheap }] });
    const decision = singleTier.route('a very very very very long query with lots of Entities and reasoning why');
    expect(decision.tier.label).toBe('only');
  });

  it('throws when constructed with no tiers', () => {
    expect(() => new ModelRouter({ tiers: [] })).toThrow(/at least one tier/);
  });
});
