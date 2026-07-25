import { describe, it, expect } from 'vitest';
import { SpendLedger } from '../../src/cost/spend-ledger';

describe('SpendLedger', () => {
  it('is not tripped below the limit and trips once spend reaches it', () => {
    let now = 0;
    const ledger = new SpendLedger({ hourlyLimitUsd: 10, now: () => now });

    ledger.recordSpend(4);
    expect(ledger.isTripped()).toBe(false);

    ledger.recordSpend(6);
    expect(ledger.isTripped()).toBe(true);
  });

  it('resets spend once the window rolls over', () => {
    let now = 0;
    const ledger = new SpendLedger({ hourlyLimitUsd: 10, windowMs: 1000, now: () => now });

    ledger.recordSpend(10);
    expect(ledger.isTripped()).toBe(true);

    now = 1500;
    expect(ledger.isTripped()).toBe(false);
    expect(ledger.currentSpend()).toBe(0);
  });

  it('accumulates spend across multiple calls within the same window', () => {
    let now = 0;
    const ledger = new SpendLedger({ hourlyLimitUsd: 100, now: () => now });

    ledger.recordSpend(1);
    ledger.recordSpend(2);
    ledger.recordSpend(3);

    expect(ledger.currentSpend()).toBeCloseTo(6, 10);
  });

  it('defaults to a 1-hour window', () => {
    let now = 0;
    const ledger = new SpendLedger({ hourlyLimitUsd: 10, now: () => now });
    ledger.recordSpend(10);

    now = 3_600_000 - 1;
    expect(ledger.isTripped()).toBe(true);

    now = 3_600_000;
    expect(ledger.isTripped()).toBe(false);
  });
});
