import { describe, it, expect } from 'vitest';
import { MemoryMetricsSink } from '../../src/observability/memory-metrics-sink';
import { CostMetricEvent } from '../../src/core/types';

function event(overrides: Partial<CostMetricEvent> = {}): CostMetricEvent {
  return {
    requestId: 'req-1',
    ts: new Date().toISOString(),
    latencyMs: 42,
    refused: false,
    cacheHit: false,
    circuitBreakerTripped: false,
    ...overrides,
  };
}

describe('MemoryMetricsSink', () => {
  it('starts empty', () => {
    const sink = new MemoryMetricsSink();
    expect(sink.getEvents()).toEqual([]);
  });

  it('collects recorded events in order', async () => {
    const sink = new MemoryMetricsSink();
    await sink.record(event({ requestId: 'a' }));
    await sink.record(event({ requestId: 'b', cacheHit: true }));

    const events = sink.getEvents();
    expect(events).toHaveLength(2);
    expect(events[0].requestId).toBe('a');
    expect(events[1].requestId).toBe('b');
    expect(events[1].cacheHit).toBe(true);
  });

  it('returns a copy, not a live reference', async () => {
    const sink = new MemoryMetricsSink();
    await sink.record(event());
    const events = sink.getEvents();
    events.push(event({ requestId: 'tampered' }));

    expect(sink.getEvents()).toHaveLength(1);
  });

  it('clears all events', async () => {
    const sink = new MemoryMetricsSink();
    await sink.record(event());
    sink.clear();
    expect(sink.getEvents()).toEqual([]);
  });
});
