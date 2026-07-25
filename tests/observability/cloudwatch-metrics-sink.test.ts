import { describe, it, expect, vi } from 'vitest';
import { PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';
import { CloudWatchMetricsSink } from '../../src/observability/cloudwatch-metrics-sink';
import { CostMetricEvent } from '../../src/core/types';

function event(overrides: Partial<CostMetricEvent> = {}): CostMetricEvent {
  return {
    requestId: 'req-1',
    ts: '2026-07-20T00:00:00.000Z',
    latencyMs: 42,
    refused: false,
    cacheHit: false,
    circuitBreakerTripped: false,
    ...overrides,
  };
}

describe('CloudWatchMetricsSink', () => {
  it('sends a PutMetricData call with the base metrics to the given namespace', async () => {
    const send = vi.fn().mockResolvedValue({});
    const sink = new CloudWatchMetricsSink({ client: { send } as any, namespace: 'RagFoundationStone' });

    await sink.record(event());

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutMetricDataCommand);
    expect(command.input.Namespace).toBe('RagFoundationStone');
    const names = command.input.MetricData.map((d: any) => d.MetricName);
    expect(names).toEqual(['Latency', 'CacheHit', 'CircuitBreakerTripped', 'Refused']);
  });

  it('includes EstimatedCostUsd only when the event carries a cost', async () => {
    const send = vi.fn().mockResolvedValue({});
    const sink = new CloudWatchMetricsSink({ client: { send } as any, namespace: 'ns' });

    await sink.record(event({ estimatedCostUsd: 0.0042 }));

    const command = send.mock.calls[0][0];
    const costDatum = command.input.MetricData.find((d: any) => d.MetricName === 'EstimatedCostUsd');
    expect(costDatum?.Value).toBe(0.0042);
  });

  it('attaches a ModelTier dimension to Latency and EstimatedCostUsd when a tier is present', async () => {
    const send = vi.fn().mockResolvedValue({});
    const sink = new CloudWatchMetricsSink({ client: { send } as any, namespace: 'ns' });

    await sink.record(event({ modelTier: 'complex', estimatedCostUsd: 0.01 }));

    const command = send.mock.calls[0][0];
    const latencyDatum = command.input.MetricData.find((d: any) => d.MetricName === 'Latency');
    const costDatum = command.input.MetricData.find((d: any) => d.MetricName === 'EstimatedCostUsd');
    expect(latencyDatum?.Dimensions).toEqual([{ Name: 'ModelTier', Value: 'complex' }]);
    expect(costDatum?.Dimensions).toEqual([{ Name: 'ModelTier', Value: 'complex' }]);
  });

  it('marks cacheHit/circuitBreakerTripped/refused as 1 or 0 counts', async () => {
    const send = vi.fn().mockResolvedValue({});
    const sink = new CloudWatchMetricsSink({ client: { send } as any, namespace: 'ns' });

    await sink.record(event({ cacheHit: true, circuitBreakerTripped: true, refused: true }));

    const command = send.mock.calls[0][0];
    const byName = Object.fromEntries(command.input.MetricData.map((d: any) => [d.MetricName, d.Value]));
    expect(byName.CacheHit).toBe(1);
    expect(byName.CircuitBreakerTripped).toBe(1);
    expect(byName.Refused).toBe(1);
  });
});
