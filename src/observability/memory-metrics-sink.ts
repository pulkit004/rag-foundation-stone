import { MetricsSink } from '../core/interfaces';
import { CostMetricEvent } from '../core/types';

/** Reference implementation — collects events in-process for tests/demos. Swap for CloudWatchMetricsSink (or Datadog/Prometheus) in production. */
export class MemoryMetricsSink implements MetricsSink {
  private events: CostMetricEvent[] = [];

  async record(event: CostMetricEvent): Promise<void> {
    this.events.push(event);
  }

  getEvents(): CostMetricEvent[] {
    return [...this.events];
  }

  clear(): void {
    this.events = [];
  }
}
