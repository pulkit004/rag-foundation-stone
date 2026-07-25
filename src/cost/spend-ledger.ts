export interface SpendLedgerConfig {
  hourlyLimitUsd: number;
  /** Window length in ms. Default 1 hour; overridable for tests/non-hourly budgets. */
  windowMs?: number;
  /** Injectable clock for deterministic tests. */
  now?: () => number;
}

/**
 * Circuit breaker for outbound LLM spend: once cumulative spend in the
 * current window reaches the limit, isTripped() returns true and callers
 * are expected to block further calls until the window rolls over — not
 * predict-and-block a single expensive call, but stop the bleeding once a
 * budget is actually breached, matching the blueprint's "state machine to
 * instantly block outbound API calls."
 */
export class SpendLedger {
  private readonly hourlyLimitUsd: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private windowStart: number;
  private spent = 0;

  constructor(config: SpendLedgerConfig) {
    this.hourlyLimitUsd = config.hourlyLimitUsd;
    this.windowMs = config.windowMs ?? 3_600_000;
    this.now = config.now ?? Date.now;
    this.windowStart = this.now();
  }

  isTripped(): boolean {
    this.rollWindowIfNeeded();
    return this.spent >= this.hourlyLimitUsd;
  }

  recordSpend(usd: number): void {
    this.rollWindowIfNeeded();
    this.spent += usd;
  }

  currentSpend(): number {
    this.rollWindowIfNeeded();
    return this.spent;
  }

  private rollWindowIfNeeded(): void {
    const now = this.now();
    if (now - this.windowStart >= this.windowMs) {
      this.windowStart = now;
      this.spent = 0;
    }
  }
}
