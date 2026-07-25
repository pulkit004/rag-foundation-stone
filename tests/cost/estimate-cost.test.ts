import { describe, it, expect } from 'vitest';
import { estimateTokens, estimateCostUsd } from '../../src/cost/estimate-cost';

describe('estimateTokens', () => {
  it('estimates roughly 1 token per 4 characters by default', () => {
    expect(estimateTokens('a'.repeat(400))).toBe(100);
  });

  it('respects a custom charsPerToken', () => {
    expect(estimateTokens('a'.repeat(400), { charsPerToken: 2 })).toBe(200);
  });

  it('returns 0 for empty text', () => {
    expect(estimateTokens('')).toBe(0);
  });
});

describe('estimateCostUsd', () => {
  it('computes cost proportionally to tokens and price per million', () => {
    expect(estimateCostUsd(1_000_000, 5)).toBeCloseTo(5, 10);
    expect(estimateCostUsd(500_000, 5)).toBeCloseTo(2.5, 10);
  });

  it('is zero for zero tokens', () => {
    expect(estimateCostUsd(0, 15)).toBe(0);
  });
});
