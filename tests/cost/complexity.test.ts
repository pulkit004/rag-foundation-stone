import { describe, it, expect } from 'vitest';
import { scoreComplexity } from '../../src/cost/complexity';

describe('scoreComplexity', () => {
  it('scores a short, simple query low', () => {
    const result = scoreComplexity('What is 2+2?');
    expect(result.score).toBeLessThan(0.25);
  });

  it('scores a long, multi-entity, comparison query high', () => {
    const query =
      'Can you explain and compare the differences between Amazon Bedrock, Google Vertex AI, and Microsoft Azure OpenAI Service in terms of pricing, latency, and available models, and analyze the trade-offs of each for a 500-employee enterprise?';
    const result = scoreComplexity(query);
    expect(result.score).toBeGreaterThan(0.65);
  });

  it('is monotonic in query length holding other signals constant', () => {
    const short = scoreComplexity('a'.repeat(20));
    const long = scoreComplexity('a'.repeat(300));
    expect(long.length).toBeGreaterThan(short.length);
  });

  it('respects custom weights', () => {
    const query = 'Why does Amazon Bedrock cost more than OpenAI for GPT-4?';
    const lengthHeavy = scoreComplexity(query, { length: 1, entity: 0, reasoning: 0 });
    const reasoningHeavy = scoreComplexity(query, { length: 0, entity: 0, reasoning: 1 });
    expect(lengthHeavy.score).not.toBeCloseTo(reasoningHeavy.score, 5);
  });

  it('always returns a score clamped to [0, 1]', () => {
    const result = scoreComplexity('X'.repeat(10000), { length: 5, entity: 5, reasoning: 5 });
    expect(result.score).toBeLessThanOrEqual(1);
    expect(result.score).toBeGreaterThanOrEqual(0);
  });
});
